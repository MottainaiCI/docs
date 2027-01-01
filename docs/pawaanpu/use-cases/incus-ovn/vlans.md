---
title: "VLANs between the nodes"
linkTitle: "A. VLANs between the nodes"
---

Connect the nodes on two VLANs that are defined in OVN, and check them from each level.

You need the [cluster](cluster.md), with the functions `run` and `each`.

The nodes often need other networks: one for the storage, one for the backup. Define them in OVN, and not with the files of each node: the list of who can use them, and with which address, is then in one place.

{{< modules "VLAN 200 on two nodes" >}}
columns: 5
zones:
  - {title: incus-1, at: [1, 1, 2, 2]}
  - {title: incus-2, at: [4, 1, 5, 2]}
nodes:
  - {id: s1, title: storage, detail: [Card of the node, 10.20.200.11], at: [1, 1]}
  - {id: i1, title: br-int, detail: [Port storage-incus-1], at: [1, 2]}
  - {id: v1, title: br-vlan, detail: [Adds tag 200], at: [2, 2]}
  - {id: t, title: Trunk, detail: ["Frames with", VLAN 200], at: [3, 2], main: true}
  - {id: v2, title: br-vlan, detail: [Removes tag 200], at: [4, 2]}
  - {id: i2, title: br-int, detail: [Port storage-incus-2], at: [5, 2]}
  - {id: s2, title: storage, detail: [Card of the node, 10.20.200.12], at: [5, 1]}
edges:
  - {from: s1, to: i1, both: true}
  - {from: i1, to: v1, both: true}
  - {from: v1, to: t, both: true}
  - {from: t, to: v2, both: true}
  - {from: v2, to: i2, both: true}
  - {from: i2, to: s2, both: true}
{{< /modules >}}

**Why not with the API of Incus?** The API gives VLANs to the instances, not to the node: it doesn't create network cards with an address on the host. For this reason the script writes directly in OVN. For containers use [the API](vlan-containers.md).

A VLAN is a **logical switch**. Its port of type `localnet` is the exit to the trunk, with the tag. This traffic doesn't use the tunnels between the nodes: it's on the real VLAN, so also a device outside the cluster can take part.

Incus doesn't see these switches and doesn't modify them: its names begin with `incus-net`, and those of LXD with `lxd-net`. Don't use these prefixes.

Create the two switches from one node, then the card on each one:

```console
$> run 1 ./vlan.sh create storage 200 10.20.200
$> run 1 ./vlan.sh create backup 300 10.20.30
$> each ./vlan.sh port storage 200 10.20.200
$> each ./vlan.sh port backup 300 10.20.30
```

## What the script does

For the switch, on one node. `OVN_NB_DB` contains the three addresses of the northbound database:

```console
$> export OVN_NB_DB=tcp:10.78.0.11:6641,tcp:10.78.0.12:6641,tcp:10.78.0.13:6641
$> ovn-nbctl ls-add storage \
     -- lsp-add storage storage-trunk \
     -- lsp-set-type storage-trunk localnet \
     -- lsp-set-addresses storage-trunk unknown \
     -- lsp-set-options storage-trunk network_name=vlan \
     -- set logical_switch_port storage-trunk tag_request=200 tag=200
$> ovn-nbctl lsp-add storage storage-incus-1 \
     -- lsp-set-addresses storage-incus-1 "0a:00:00:00:c8:01 10.20.200.11" \
     -- lsp-set-port-security storage-incus-1 "0a:00:00:00:c8:01 10.20.200.11"
```

`network_name=vlan` is the name in `ovn-bridge-mappings`, that corresponds to `br-vlan`. With `port-security` the node can use only that MAC and that address.

For the card, on each node. `iface-id` connects it to its port of the switch:

```console
$> ovs-vsctl add-port br-int storage \
     -- set interface storage type=internal mac='"0a:00:00:00:c8:01"' external_ids:iface-id=storage-incus-1
```

The address is in `/etc/conf.d/netif.storage`, so the card returns after a reboot:

```bash
template="interface"
ipaddr="10.20.200.11/24"
rc_need="ovs-vswitchd"
```

## Control commands

Check from the top to the bottom. The first level that isn't as expected is where the problem is.

| Question | Command |
| --- | --- |
| Which VLANs are defined? | `ovn-nbctl show storage` |
| Is the port active on a node? | `ovn-sbctl show`, under the name of the node |
| Would OVN let this packet pass? | `ovn-trace`, without sending it |
| Is the trunk connected to OVN? | `ovs-vsctl get open_vswitch . external_ids:ovn-bridge-mappings` |
| Which MAC was seen, and on which VLAN? | `ovs-appctl fdb/show br-vlan` |
| Does the frame leave with the tag? | `tcpdump -nne -i eth1 vlan 200` |

**The definition.** The tag is on the port to the trunk:

```console
$> ovn-nbctl show storage
switch 3af934c1-dee8-4f0f-8703-8d8c569a8299 (storage)
    port storage-incus-3
        addresses: ["0a:00:00:00:c8:03 10.20.200.13"]
    port storage-incus-1
        addresses: ["0a:00:00:00:c8:01 10.20.200.11"]
    port storage-incus-2
        addresses: ["0a:00:00:00:c8:02 10.20.200.12"]
    port storage-trunk
        type: localnet
        tag: 200
        addresses: ["unknown"]
```

**The bindings.** `Port_Binding` tells that the node has connected the card to its port. Without this line `iface-id` is wrong, or the card doesn't exist:

```console
$> ovn-sbctl --db=$OVN_SB_DB show
Chassis "321f285b-09f0-4110-a6e8-611d01e9a25d"
    hostname: incus-2
    …
    Port_Binding storage-incus-2
    Port_Binding backup-incus-2
```

**A simulated packet.** `output` is the port where it would arrive:

```console
$> ovn-trace --db=$OVN_SB_DB --minimal storage 'inport=="storage-incus-1" &&
     eth.src==0a:00:00:00:c8:01 && eth.dst==0a:00:00:00:c8:02 &&
     ip4.src==10.20.200.11 && ip4.dst==10.20.200.12 && icmp4 && ip.ttl==64'
…
output("storage-incus-2");
```

**The trunk.** On `incus-1`, port 1 is `eth1`: the MAC addresses of the other nodes arrive from there, each one on its VLAN.

```console
$> ovs-appctl fdb/show br-vlan
 Port  VLAN  MAC                Age
    1   100  00:16:3e:d7:fb:eb    4
    3   200  0a:00:00:00:c8:01    2
    1   200  0a:00:00:00:c8:02    2
    1   200  0a:00:00:00:c8:03    2
    4   300  0a:00:00:01:2c:01    2
    1   300  0a:00:00:01:2c:02    1
    1   300  0a:00:00:01:2c:03    1
```

**The isolation.** A node reaches the others on each VLAN, but from one VLAN to the other nothing passes:

```console
$> run 1 ping -c1 10.20.200.12
64 bytes from 10.20.200.12: icmp_seq=1 ttl=64 time=3.27 ms
$> run 1 ping -c1 -I storage 10.20.30.12
1 packets transmitted, 0 received, 100% packet loss, time 0ms
```

To put containers on the same VLANs see [the next scenario](vlan-containers.md). To connect one VLAN to the other, [use a router of OVN](vlan-router.md).
