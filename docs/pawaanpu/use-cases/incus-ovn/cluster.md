---
title: "Cluster with Open vSwitch and OVN"
linkTitle: "Start: the cluster"
---

Create the network of the host, three machines, the distributed databases of OVN and the cluster of Incus or LXD. At the end a container on a node reaches the external network through OVN.

You need the host of [Virtual machines on request](../../getting-started/vm-flavors.md) with Macaroni OS or with `anise`, root access, `nftables` and `iproute2`. The pages about Kubernetes explain in detail [how the machines are created](../kubernetes/machines.md).

## The activation, step by step

[ssh-compose](compose.md) executes the steps from 4 to 7 with one command. To do them by hand follow this order. Don't start a step if the check of the previous one isn't valid.

| Step | Where | Services, in the runlevel `default` | Check |
| --- | --- | --- | --- |
| [1. Network](#1-create-the-network-of-the-host) | Host | | `ping 192.0.2.1` |
| [2. Image](#2-build-the-image) and [3. machines](#3-create-the-machines) | Host | | `pawaanpuctl guest list` |
| [4. Open vSwitch](#4-start-open-vswitch-and-ovn) | Each node | `ovsdb-server`, `ovs-vswitchd` | `ovs-vsctl show` |
| [4. Databases of OVN](#4-start-open-vswitch-and-ovn) | `incus-1`, **then** the others | `ovn-central` | `3 servers` in `ovn-node check` |
| [4. Controller](#4-start-open-vswitch-and-ovn) | Each node | `ovn-controller` | `ovn-sbctl show`: three nodes |
| [5. Trunk](#5-connect-the-trunk) | Each node | `netif.eth1` | `ovs-vsctl list-ports br-vlan` |
| [5. Incus or LXD](#5-connect-the-trunk) | Each node | `lxcfs`, then `incus` or `lxd` | `incusd waitready` |
| [6. Cluster](#6-create-the-cluster-of-incus) | `incus-1`, then the others one at a time | | `incus cluster list` |
| [7. Networks](#7-give-ovn-to-incus) | One node | | `incus network list` |
| [8. Containers](#8-check-the-cluster) and [9. restart](#9-restart-the-nodes) | One node, then all | | `ovn-node check` |

### Who configures what

| | With | Why |
| --- | --- | --- |
| Networks of the containers, floating addresses, load balancers, peering, ACLs, BGP | The API of Incus or LXD: `incus network …` | They write in OVN and keep it aligned. Don't modify their objects with `ovn-nbctl`. |
| Services, databases, bridges of each node | The scripts of `nodes`, once for each node | Incus needs them, but doesn't create them. |
| VLANs of the nodes, router between VLANs, copies for the intrusion detection | `ovn-nbctl`, in the scripts | Incus has no API for them. |

### One OVN for three nodes

The three nodes share one OVN, they aren't three independent ones:

- **The northbound and the southbound databases** are two clusters, with a member on each node. Each one has a leader, also on different nodes, and continues with two members of three.
- **`ovn-northd`** runs on all the nodes: one is active, the others wait.
- **`ovn-controller` and Open vSwitch** are local, and apply on their node the common configuration.

Incus and LXD have another cluster, for their own database. The details, with the commands to read each level, are in [How OVN works](ovn.md).

## 1. Create the network of the host

```console
$> cd integrations/examples/incus-ovn
$> sudo install -m 0755 incus-net /usr/local/sbin/
$> sudo install -m 0644 incus-net.nft /etc/
```

In `/etc/incus-net.nft`, replace `dns` with the address of your DNS server. Then:

```console
$> sudo incus-net
$> ip route | grep incus-up
10.78.1.0/30 dev incus-up proto kernel scope link src 10.78.1.1 
192.0.2.0/24 via 10.78.1.2 dev incus-up 
198.51.100.0/24 via 10.78.1.2 dev incus-up 
$> ping -c1 192.0.2.1
```

| Device | Where | Use |
| --- | --- | --- |
| `incus-br`, `incus-tap1`, `2`, `3` | Host | The administration network, and the first card of each machine |
| `incus-trunk`, `incus-trk1`, `2`, `3` | Host | The trunk with the VLANs, and the second card |
| `lan0` | Namespace `incus` | The gateway of the administration, `10.78.0.1`, and `10.78.0.53` for the [DNS server](dns.md) |
| `ext100` | Namespace `incus` | The router of the external network, `192.0.2.1`, on VLAN 100, and `192.0.2.53` for the DNS server |
| `wan0`, `incus-up` | Namespace and host | The connection between the router and the host |

The devices of the machines belong to the user `mottainai-pawaanpu`. For another one set `INCUS_NET_USER`. `incus-net stop` removes everything.

The firewall of the namespace permits to the machines Internet and your DNS server, never your private networks. From the host it permits only the public addresses.

## 2. Build the image

`build.sh` installs the packages in a directory and writes it in a disk. The first argument is a directory with the programs `mottainai-pawaanpu` and `pawaanpuctl`, and the service `mottainai-pawaanpu.initd` of `contrib/openrc`.

```console
$> sudo ./build.sh files out
$> sudo install -d -o mottainai-pawaanpu /var/lib/pawaanpu-hostd/images
$> sudo install -m 0644 out/terragon-incus.qcow2 out/kernel out/initramfs /var/lib/pawaanpu-hostd/images/
```

Besides Incus or LXD, the image contains `net-misc/openvswitch`, `net-misc/ovn` and `tcpdump`. On nodes that are already installed you need only these packages:

```console
$> sudo anise install app-emulation/incus net-misc/openvswitch net-misc/ovn
```

The image for Incus also has the [web interface](web-ui.md), `www-apps/incus-ui`, already active.

### With LXD

`PLATFORM=lxd ./build.sh files out` writes `terragon-lxd.qcow2`, and the nodes have the names `lxd-1`, `lxd-2` and `lxd-3`. The machines are the same, with another name:

```console
$> sed 's/incus-\([1-3]\)/lxd-\1/; s/terragon-incus/terragon-lxd/' flavors.yml
```

The network cards `incus-tap1` and `incus-trk1` keep their name.

## 3. Create the machines

Add to the configuration of `pawaanpu-hostd` the sections of [`flavors.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/flavors.yml), and permit to `alice` the flavors `incus-1`, `incus-2` and `incus-3` as `persistent`. Restart the service, then:

```console
$> for n in 1 2 3; do pawaanpuctl guest create incus-$n --persistent > vm$n & done; wait
```

From here everything enters in the machines through vsock, with the scripts of the directory `nodes`. Define two functions, that the other pages also use:

```console
$> run() { n=$1; shift; pawaanpuctl --guest $(cat vm$n) run --workspace-from nodes -- "$@"; }
$> each() { for n in 1 2 3; do run $n "$@" & done; wait; }
```

`run 1 <command>` executes on `incus-1`, and `each` on the three nodes together.

## 4. Start Open vSwitch and OVN

The first node creates the databases, then the other two join:

```console
$> run 1 ./ovn.sh
$> run 2 ./ovn.sh & run 3 ./ovn.sh & wait
```

[`ovn.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/nodes/ovn.sh) does this on each node.

**Open vSwitch first.** The services `ovsdb-server` and `ovs-vswitchd` start the switch of the node:

```console
$> rc-update add ovsdb-server default
$> rc-update add ovs-vswitchd default
$> rc-service ovs-vswitchd start      # It starts also ovsdb-server
```

**The databases.** The northbound describes the networks that Incus wants, and the southbound what each node must do. With three members the cluster continues when one is missing. This is `/etc/conf.d/ovn-central` on the node 2:

```bash
OVN_CTL_OPTS="
	--db-nb-addr=10.78.0.12 --db-nb-create-insecure-remote=yes --db-nb-cluster-local-addr=10.78.0.12
	--db-sb-addr=10.78.0.12 --db-sb-create-insecure-remote=yes --db-sb-cluster-local-addr=10.78.0.12
	--db-nb-cluster-remote-addr=10.78.0.11 --db-sb-cluster-remote-addr=10.78.0.11
	--ovn-northd-nb-db=tcp:10.78.0.11:6641,tcp:10.78.0.12:6641,tcp:10.78.0.13:6641
	--ovn-northd-sb-db=tcp:10.78.0.11:6642,tcp:10.78.0.12:6642,tcp:10.78.0.13:6642"
```

| Option | Meaning |
| --- | --- |
| `--db-nb-cluster-local-addr` | The address of this member, for the other two |
| `--db-nb-cluster-remote-addr` | The member to join. **The first node doesn't have it**: it creates the cluster. |
| `--db-nb-create-insecure-remote` | Listens also for the clients, without TLS. Use it only on a network for the administration, as `eth0` here. |
| `--ovn-northd-nb-db`, `--ovn-northd-sb-db` | `ovn-northd` translates from one database to the other. It runs on the three nodes, and only one is active. |

Start it on the first node, and then on the other two:

```console
$> rc-update add ovn-central default
$> rc-service ovn-central start
```

With systemd write the value on one line, and use `systemctl enable --now` in place of the two commands.

**The node.** `ovn-controller` reads from Open vSwitch where the databases are, and how the others reach this node:

```console
$> ovs-vsctl set open_vswitch . \
     external_ids:ovn-remote=tcp:10.78.0.11:6642,tcp:10.78.0.12:6642,tcp:10.78.0.13:6642 \
     external_ids:ovn-encap-type=geneve \
     external_ids:ovn-encap-ip=10.78.0.12
$> rc-update add ovn-controller default
$> rc-service ovn-controller start
```

Each node must be in the list, with its own address:

```console
$> run 1 ovn-sbctl --db=tcp:10.78.0.11:6642,tcp:10.78.0.12:6642,tcp:10.78.0.13:6642 show
Chassis "e5cb4fb0-6c98-4faa-8ba3-742e6b96270b"
    hostname: incus-3
    Encap geneve
        ip: "10.78.0.13"
        options: {csum="true"}
…
```

## 5. Connect the trunk

```console
$> each ./bridges.sh
```

{{< modules "The bridges of a node" >}}
columns: 4
zones:
  - {title: Node, at: [1, 1, 4, 2]}
nodes:
  - {id: eth1, title: eth1, detail: [Trunk, all the VLANs], at: [1, 1]}
  - {id: vlan, title: br-vlan, detail: [Separates the VLANs], at: [2, 1]}
  - {id: ext, title: br-ext, detail: [VLAN 100 without tag, "for Incus: UPLINK"], at: [3, 1]}
  - {id: int, title: br-int, detail: [Managed by OVN], at: [3, 2], main: true}
  - {id: c, title: Containers, detail: [And cards of the node], at: [4, 2]}
  - {id: eth0, title: eth0, detail: [Tunnels to the other nodes], at: [1, 2]}
edges:
  - {from: eth1, to: vlan, both: true}
  - {from: vlan, to: ext, both: true, text: tag 100}
  - {from: ext, to: int, both: true}
  - {from: int, to: c, both: true}
  - {from: int, to: eth0, both: true}
{{< /modules >}}

`br-vlan` contains the physical card. `br-ext` is the external network for Incus: two patch ports connect it to `br-vlan` with the tag 100. In this way Incus doesn't need to know the VLAN, and the same trunk is available for [other VLANs](vlans.md).

```console
$> ovs-vsctl add-br br-vlan -- add-port br-vlan eth1
$> ovs-vsctl add-br br-ext \
     -- add-port br-vlan vlan100-ext tag=100 \
     -- set interface vlan100-ext type=patch options:peer=ext-vlan100 \
     -- add-port br-ext ext-vlan100 \
     -- set interface ext-vlan100 type=patch options:peer=vlan100-ext
$> ovs-vsctl set open_vswitch . external_ids:ovn-bridge-mappings=vlan:br-vlan
```

`eth1` has no address. Open vSwitch remembers the bridges after a reboot, but the card must be active:

```console
$> echo 'template="interface-noip"' > /etc/conf.d/netif.eth1
$> ln -s netif.tmpl /etc/init.d/netif.eth1
$> rc-update add netif.eth1 default
$> rc-service netif.eth1 start
```

At the end `bridges.sh` starts Incus or LXD, that finds the switch ready:

```console
$> rc-update add lxcfs default
$> rc-update add incus default        # or lxd
$> rc-service incus start
$> incusd waitready --timeout 30         # or lxd waitready
```

If a node has only the external network, without other VLANs, Incus can use the card directly: `parent=eth1 vlan=100` in the step 7.

## 6. Create the cluster of Incus

Open a shell on the first node with `pawaanpuctl --guest $(cat vm1) shell`, and create the cluster:

```console
$> cat <<EOF | incus admin init --preseed
config:
  core.https_address: 10.78.0.11:8443
storage_pools:
  - {name: local, driver: dir}
profiles:
  - name: default
    devices:
      root: {type: disk, path: /, pool: local}
cluster:
  server_name: incus-1
  enabled: true
EOF
$> incus cluster add incus-2
```

The profile `default` is the one that an instance uses when you don't choose another. It contains only the disk, because each scenario has its own network:

```yaml
name: default
devices:
  root: {type: disk, path: /, pool: local}
```

The storage pool `local` is a directory of each node. With Ceph or Linstor the disks are common, and an instance moves without a copy.

`cluster add` shows a token that is valid for one node, for three hours. On `incus-2`:

```console
$> cat <<EOF | incus admin init --preseed
cluster:
  enabled: true
  server_address: 10.78.0.12:8443
  cluster_token: <token>
EOF
```

Do the same for `incus-3`, one node at a time.

```console
$> incus cluster list
+---------+-------------------------+-----------------+--------------+----------------+-------------+--------+-------------------+
|  NAME   |           URL           |      ROLES      | ARCHITECTURE | FAILURE DOMAIN | DESCRIPTION | STATE  |      MESSAGE      |
+---------+-------------------------+-----------------+--------------+----------------+-------------+--------+-------------------+
| incus-1 | https://10.78.0.11:8443 | database-leader | x86_64       | default        |             | ONLINE | Fully operational |
+---------+-------------------------+-----------------+--------------+----------------+-------------+--------+-------------------+
| incus-2 | https://10.78.0.12:8443 | database-voter  | x86_64       | default        |             | ONLINE | Fully operational |
+---------+-------------------------+-----------------+--------------+----------------+-------------+--------+-------------------+
| incus-3 | https://10.78.0.13:8443 | database-voter  | x86_64       | default        |             | ONLINE | Fully operational |
+---------+-------------------------+-----------------+--------------+----------------+-------------+--------+-------------------+
```

## 7. Give OVN to Incus

From any node. First the databases, then the external network and the first network of the containers:

```console
$> incus config set network.ovn.northbound_connection tcp:10.78.0.11:6641,tcp:10.78.0.12:6641,tcp:10.78.0.13:6641
$> for n in 1 2 3; do incus network create UPLINK --type=physical parent=br-ext --target=incus-$n; done
$> incus network create UPLINK --type=physical \
     ipv4.gateway=192.0.2.1/24 \
     ipv4.ovn.ranges=192.0.2.10-192.0.2.19 \
     ipv4.routes=192.0.2.64/26,198.51.100.0/24 \
     dns.nameservers=192.0.2.1
$> incus network create web --type=ovn network=UPLINK \
     ipv4.address=10.20.10.1/24 ipv4.nat=true ipv6.address=none
```

| Setting of `UPLINK` | Meaning |
| --- | --- |
| `parent` | The bridge of each node. It can be different on each one, so the first command is repeated. |
| `ipv4.gateway` | The router of the external network, here the namespace |
| `ipv4.ovn.ranges` | For the router of each network of OVN: one address for each network |
| `ipv4.routes` | The public addresses that the networks can use for forwards, load balancers and subnets |

`web` exists on the three nodes. It's a managed network: the containers receive the address and the DNS server from the DHCP of OVN, and no `dnsmasq` runs on the nodes. Its router is in OVN, active on one node and ready on the others:

```console
$> incus network info web | tail -2
OVN:
  Chassis: incus-3
```

## 8. Check the cluster

Copy the image first, then launch a container on each node. If you launch them together without the local copy, each node downloads the image and some launches fail.

```console
$> incus image copy images:alpine/3.22 local: --alias alpine
$> for n in 1 2 3; do incus launch alpine web$n --network web --target incus-$n; done
$> incus list -c nst4L
+------+---------+-----------+-------------------+----------+
| NAME |  STATE  |   TYPE    |       IPV4        | LOCATION |
+------+---------+-----------+-------------------+----------+
| web1 | RUNNING | CONTAINER | 10.20.10.2 (eth0) | incus-1  |
+------+---------+-----------+-------------------+----------+
| web2 | RUNNING | CONTAINER | 10.20.10.3 (eth0) | incus-2  |
+------+---------+-----------+-------------------+----------+
| web3 | RUNNING | CONTAINER | 10.20.10.4 (eth0) | incus-3  |
+------+---------+-----------+-------------------+----------+
```

`ovn-node check` controls the services, the databases and the members of a node in one command:

```console
$> run 2 ovn-node check
ok    ovsdb-server     started
ok    ovs-vswitchd     started
ok    ovn-central      started
ok    ovn-controller   started
ok    lxcfs            started
ok    incus            started
ok    ovn northbound   follower, leader cb01, 3 servers
ok    ovn southbound   follower, leader f0fe, 3 servers
ok    ovn connection   connected
ok    incus members    3 online of 3
```

## 9. Restart the nodes

Do it before you put a service in the cluster. First check that all the services are enabled:

```console
$> run 1 rc-update show default
                lxcfs | default
                incus | default
   mottainai-pawaanpu | default
           netif.eth0 | default
           netif.eth1 | default
          ovn-central | default
       ovn-controller | default
         ovs-vswitchd | default
         ovsdb-server | default
…
```

Then turn off the three nodes together, the most difficult case, because no database finds its majority until the second node returns:

```console
$> for n in 1 2 3; do pawaanpuctl guest stop $(cat vm$n) & done; wait
$> for n in 1 2 3; do pawaanpuctl guest start $(cat vm$n) & done; wait
$> for n in 1 2 3; do run $n ovn-node check; done
```

In our tests, with Incus and with LXD, the three nodes were valid about 30 seconds after the start, without any command. The containers that were running started again, with the same addresses. For one node at a time see [the maintenance](operations.md).

| Problem | Solution |
| --- | --- |
| `ovn connection` isn't `connected` | `ovn-remote` is missing or wrong: `ovs-vsctl get open_vswitch . external_ids`. |
| The second node creates another cluster of OVN | `/etc/conf.d/ovn-central` had no `cluster-remote-addr` at the first start. Stop `ovn-central`, remove `/var/lib/ovn/*.db` on that node only, and start it again. |
| The container has no address | Look at `incus network info web`. Without a chassis no node has `br-ext`, or `ovn-controller` is stopped. |
| The container doesn't reach `192.0.2.1` | The VLAN 100 doesn't arrive: on the node with the active router run `tcpdump -nne -i eth1 vlan 100`. |

Now choose [a scenario](_index.md#the-scenarios).

## Remove everything

```console
$> for n in 1 2 3; do pawaanpuctl guest destroy $(cat vm$n); done
$> sudo incus-net stop
```
