---
title: "Connect two VLANs with a router of OVN"
linkTitle: "C. Router between VLANs"
---

Let the containers on VLAN 200 reach those on VLAN 300 through a router of OVN, and permit only the port that they need.

You need [the two VLANs in OVN](vlans.md) and [the profiles `vlan200` and `vlan300`](vlan-containers.md).

{{< modules "From one VLAN to the other" >}}
columns: 5
nodes:
  - {id: a, title: st1, detail: [VLAN 200, 10.20.200.51], at: [1, 1]}
  - {id: s, title: storage, detail: [Logical switch, tag 200], at: [2, 1]}
  - {id: r, title: vlans, detail: [Router of OVN, active on one node], at: [3, 1], main: true}
  - {id: b, title: backup, detail: [Logical switch, tag 300], at: [4, 1]}
  - {id: c, title: bk1, detail: [VLAN 300, 10.20.30.60], at: [5, 1]}
edges:
  - {from: a, to: s, both: true}
  - {from: s, to: r, both: true}
  - {from: r, to: b, both: true}
  - {from: b, to: c, both: true}
{{< /modules >}}

Incus and LXD create a router for each of their networks, but have no command for a router between VLANs. The script [`vlan-router.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/nodes/vlan-router.sh) writes it in OVN, separate from theirs.

## 1. Create the router

From one node, with the gateway of each VLAN:

```console
$> run 1 ./vlan-router.sh router storage 10.20.200.1 backup 10.20.30.1
```

If the VLANs already have a router, don't use its address.

The script does this for each VLAN:

```console
$> ovn-nbctl lr-add vlans
$> ovn-nbctl lrp-add vlans vlans-storage 0a:01:0a:14:c8:01 10.20.200.1/24
$> ovn-nbctl lsp-add storage storage-router \
     -- lsp-set-type storage-router router \
     -- lsp-set-addresses storage-router router \
     -- lsp-set-options storage-router router-port=vlans-storage
```

The port has also an `ha_chassis_group`, the list of the nodes that can execute the router, with a priority. One is active; if it stops, the next one takes its place.

## 2. Create the containers

```console
$> incus init alpine st1 -p vlan200 --target incus-1
$> incus init alpine bk1 -p vlan300 --target incus-3
```

`init` doesn't start them: OVN must know their addresses first. If `st1` is already there with a static address, set its `eth0` to `inet dhcp` in `/etc/network/interfaces`.

## 3. Give the addresses with DHCP

OVN also answers the DHCP requests on the VLAN, with the address, the gateway and the lease:

```console
$> run 1 ./vlan-router.sh dhcp storage 10.20.200.1 st1 10.20.200.51
$> run 1 ./vlan-router.sh dhcp backup 10.20.30.1 bk1 10.20.30.60
$> incus start st1 bk1
```

The script reads the MAC of the container from Incus or LXD, and creates a port of type `external`: an instance that OVN reaches through the VLAN. Only the containers that you add in this way receive an answer, so another DHCP server on the VLAN can continue to work for the others.

## 4. Check

The first hop is the router:

```console
$> incus exec st1 -- traceroute -n 10.20.30.60
 1  10.20.200.1  1.754 ms
 2  10.20.30.60  5.745 ms
```

The node that executes the router is the one with the ports `cr-`:

```console
$> ovn-sbctl show | grep -E 'hostname|cr-vlans'
    hostname: incus-2
    Port_Binding cr-vlans-storage
    Port_Binding cr-vlans-backup
    hostname: incus-1
    hostname: incus-3
```

The nodes don't use this router by themselves: for them add a route, for example `ip route add 10.20.30.0/24 via 10.20.200.1`, only if they don't have a card on both the VLANs.

## 5. Permit only one port

Without rules the router permits everything. The rules are on the router, and the highest number wins:

```console
$> net="ip4.src==10.20.200.0/24 && ip4.dst==10.20.30.0/24"
$> ovn-nbctl lr-policy-add vlans 200 "$net && tcp.dst==873" allow
$> ovn-nbctl lr-policy-add vlans 100 "$net" drop
$> ovn-nbctl lr-policy-list vlans
Routing Policies
       200 ip4.src==10.20.200.0/24 && ip4.dst==10.20.30.0/24 && tcp.dst==873           allow
       100  ip4.src==10.20.200.0/24 && ip4.dst==10.20.30.0/24            drop
```

Now `st1` opens the port 873 of `bk1`, and no other port; also `ping` stops. These rules don't follow the connections: they look at each packet. If you also limit the other direction, permit the answers with `tcp.src==873`.

## When the active node stops

We turned off `incus-2` suddenly, while `st1` sent a `ping` to `bk1` about five times a second. The router moved to `incus-3`, and `st1` lost three packets, about 4 seconds. When `incus-2` returned it took the router again, because it has the highest priority.

The containers of the stopped node don't move by themselves.

## Remove it

```console
$> ovn-nbctl lr-del vlans
$> ovn-nbctl lsp-del storage-router
$> ovn-nbctl lsp-del backup-router
```

When you delete a container remove also its port: `ovn-nbctl lsp-del storage-st1`.
