---
title: "How OVN works: northbound and southbound"
linkTitle: "How OVN works"
---

What is behind `incus network create`: the two databases of OVN, who translates from one to the other, and how the cluster continues without a node. Read it to find a problem, or before you change the configuration of the three nodes.

{{< modules "From the request to the node" >}}
columns: 3
nodes:
  - {id: i, title: Incus, detail: [Or ovn-nbctl], at: [1, 1]}
  - {id: nb, title: Northbound, detail: ["What you want:", "switches, routers, ACLs"], at: [2, 1], main: true}
  - {id: nd, title: ovn-northd, detail: [Translates, one active of three], at: [3, 1]}
  - {id: sb, title: Southbound, detail: ["What to do:", "logical flows, positions"], at: [3, 2], main: true}
  - {id: c, title: ovn-controller, detail: [On each node], at: [2, 2]}
  - {id: o, title: Open vSwitch, detail: ["On each node, br-int:", the packets pass here], at: [1, 2]}
edges:
  - {from: i, to: nb, text: "6641"}
  - {from: nb, to: nd}
  - {from: nd, to: sb}
  - {from: sb, to: c, text: "6642", both: true}
  - {from: c, to: o}
{{< /modules >}}

The packets never pass from the databases. If all the databases stop, the containers continue to communicate with the last configuration: only the changes wait.

## Who does what

| Part | Where | What it contains or does |
| --- | --- | --- |
| **Northbound** | Each node, `/var/lib/ovn/ovnnb_db.db` | The networks as you think of them: logical switches, routers, ACLs, load balancers, DHCP options. Incus writes here. |
| **Southbound** | Each node, `/var/lib/ovn/ovnsb_db.db` | The same networks as rules for the nodes, and the real state: the nodes, and where each port is. Don't write here. |
| **`ovn-northd`** | Each node, one active | Reads the northbound and writes the rules in the southbound |
| **`ovn-controller`** | Each node, all active | Registers its node, reads the southbound, and writes the flows in the local Open vSwitch |
| **Open vSwitch** | Each node | Forwards the packets, also in the tunnels to the other nodes |

Two of these are clusters, the others aren't:

- each **database** is a cluster of three members with the protocol RAFT. The northbound and the southbound are independent: each one has its own leader;
- **`ovn-northd`** isn't a cluster: the active one holds a lock in the southbound, and the others wait for it;
- **`ovn-controller`** and Open vSwitch are local. Each one knows only its node.

## The three nodes at a glance

The cluster of these pages when it's complete. The nodes are equal: only the addresses change, and which `ovn-northd` is active.

| | `incus-1` | `incus-2` | `incus-3` |
| --- | --- | --- | --- |
| **Addresses** |  |  |  |
| `eth0`, administration and tunnels | `10.78.0.11/24` | `10.78.0.12/24` | `10.78.0.13/24` |
| `eth1`, trunk | No address, port of `br-vlan` | No address, port of `br-vlan` | No address, port of `br-vlan` |
| **OpenRC services** |  |  |  |
| Network | `netif.eth0`, `netif.eth1` | `netif.eth0`, `netif.eth1` | `netif.eth0`, `netif.eth1` |
| Open vSwitch | `ovsdb-server`, `ovs-vswitchd` | `ovsdb-server`, `ovs-vswitchd` | `ovsdb-server`, `ovs-vswitchd` |
| OVN, databases | `ovn-central` | `ovn-central` | `ovn-central` |
| `ovn-northd`, in `ovn-central` | active | standby | standby |
| OVN, node | `ovn-controller` | `ovn-controller` | `ovn-controller` |
| Containers | `lxcfs`, `incus` | `lxcfs`, `incus` | `lxcfs`, `incus` |
| Pawaanpu | `mottainai-pawaanpu` | `mottainai-pawaanpu` | `mottainai-pawaanpu` |
| **Ports** |  |  |  |
| OVN northbound, clients | `10.78.0.11:6641` | `10.78.0.12:6641` | `10.78.0.13:6641` |
| OVN southbound, clients | `10.78.0.11:6642` | `10.78.0.12:6642` | `10.78.0.13:6642` |
| OVN northbound, RAFT | `10.78.0.11:6643` | `10.78.0.12:6643` | `10.78.0.13:6643` |
| OVN southbound, RAFT | `10.78.0.11:6644` | `10.78.0.12:6644` | `10.78.0.13:6644` |
| Geneve | `6081/udp`, all the addresses | `6081/udp`, all the addresses | `6081/udp`, all the addresses |
| API of Incus | `10.78.0.11:8443` | `10.78.0.12:8443` | `10.78.0.13:8443` |
| Pawaanpu, installed [with ssh-compose](compose.md#pawaanpu-on-the-nodes-with-ssh-compose) | `9443`, `9444`, `9445` | `9443`, `9444`, `9445` | `9443`, `9444`, `9445` |
| SSH, if installed | `22` | `22` | `22` |
| **Bridges** |  |  |  |
| `br-vlan`, the trunk | `eth1`, `vlan100-ext` | `eth1`, `vlan100-ext` | `eth1`, `vlan100-ext` |
| `br-ext`, external network | `ext-vlan100`, a patch to `br-int` for each OVN network | `ext-vlan100`, a patch to `br-int` for each OVN network | `ext-vlan100`, a patch to `br-int` for each OVN network |
| `br-int`, of OVN | Tunnels to `incus-2` and `incus-3` | Tunnels to `incus-1` and `incus-3` | Tunnels to `incus-1` and `incus-2` |
|  | The other end of the patches, and the cards of the local containers | The other end of the patches, and the cards of the local containers | The other end of the patches, and the cards of the local containers |

The services are in the runlevel `default`, so they start with the node. `br-vlan` and `br-ext` are created by `bridges.sh`, `br-int` by `ovn-controller`. `vlan100-ext` and `ext-vlan100` are the two ends of a patch, that brings the VLAN 100 of the trunk, the external network, to `br-ext`.

Some scenarios add something: BIRD listens on the port 179, and the DNS zones on `5353` of each node.

To read the same values on a node:

```console
$> ip -br -4 address
$> rc-status default
$> ss -lntup
$> ovs-vsctl show
```

With LXD the service is `lxd`, and the ports are the same.

## The setup on Terragon

One OpenRC service, `ovn-central`, starts the two databases and `ovn-northd`. Another one, `ovn-controller`, is for the node. In this cluster each node has both.

| Service | Programs | Configuration | Log |
| --- | --- | --- | --- |
| `ovn-central` | `ovsdb-server` two times, `ovn-northd` | `/etc/conf.d/ovn-central` | `/var/log/ovn/ovsdb-server-nb.log`, `ovsdb-server-sb.log`, `ovn-northd.log` |
| `ovn-controller` | `ovn-controller` | In Open vSwitch: `external_ids` | `/var/log/ovn/ovn-controller.log` |
| `ovsdb-server`, `ovs-vswitchd` | Open vSwitch | `/etc/conf.d` | `/var/log/openvswitch` |

Open vSwitch has its own `ovsdb-server`, with the local bridges: it isn't one of the two databases of OVN.

| Port | Who listens | Who connects |
| --- | --- | --- |
| 6641, TCP | Northbound | Incus and `ovn-northd`, from the three nodes |
| 6642, TCP | Southbound | `ovn-controller` and `ovn-northd`, from the three nodes |
| 6643, TCP | Northbound | The other two members |
| 6644, TCP | Southbound | The other two members |
| 6081, UDP | Open vSwitch | The tunnels Geneve between the nodes |

All are on the administration network, `eth0`. Without TLS who reaches 6641 commands the network of the cluster: don't make these ports reachable from the containers or from the trunk.

### The first node

It creates the two databases. `/etc/conf.d/ovn-central` has only local addresses:

```bash
OVN_CTL_OPTS="
	--db-nb-addr=10.78.0.11 --db-nb-create-insecure-remote=yes --db-nb-cluster-local-addr=10.78.0.11
	--db-sb-addr=10.78.0.11 --db-sb-create-insecure-remote=yes --db-sb-cluster-local-addr=10.78.0.11
	--ovn-northd-nb-db=tcp:10.78.0.11:6641,tcp:10.78.0.12:6641,tcp:10.78.0.13:6641
	--ovn-northd-sb-db=tcp:10.78.0.11:6642,tcp:10.78.0.12:6642,tcp:10.78.0.13:6642"
```

### The other nodes

They have one line more, with a member that is already active:

```bash
	--db-nb-cluster-remote-addr=10.78.0.11 --db-sb-cluster-remote-addr=10.78.0.11
```

These addresses are read **only when the file of the database doesn't exist**. After the first start the members are in the database: a node returns in the cluster also if `10.78.0.11` is turned off. For the same reason, changing the file later has no effect.

The clients, that are Incus, `ovn-northd` and `ovn-controller`, have the list of the three addresses, and find the leader by themselves. A virtual address isn't necessary.

## Read the state of the cluster

`ovn-node check` shows a summary. This is where it reads:

```console
$> ovn-appctl -t /var/run/ovn/ovnnb_db.ctl cluster/status OVN_Northbound
ded2
Name: OVN_Northbound
Cluster ID: e10f (e10fdecb-4806-4db0-bcc7-dad1f7db7c8b)
Server ID: ded2 (ded29e98-484c-4e6c-b6d9-8d55d3d90d7f)
Address: tcp:10.78.0.11:6643
Status: cluster member
Role: leader
Term: 1
Leader: self
Vote: self

Last Election won: 748320 ms ago
Election timer: 1000
Log: [2, 272]
Entries not yet committed: 0
Entries not yet applied: 0
Connections: <-6fca ->6fca <-1a19 ->1a19
Disconnections: 0
Servers:
    ded2 (ded2 at tcp:10.78.0.11:6643) (self) next_index=2 match_index=271
    6fca (6fca at tcp:10.78.0.12:6643) next_index=272 match_index=271 last msg 138 ms ago
    1a19 (1a19 at tcp:10.78.0.13:6643) next_index=272 match_index=271 last msg 138 ms ago
```

| Line | What to look at |
| --- | --- |
| `Cluster ID` | The same on the three nodes. If it's different, a node has created another cluster. |
| `Status` | `cluster member`. With `joining` the node doesn't reach the address in `cluster-remote-addr`. |
| `Role`, `Leader` | One leader. `unknown` for more than a few seconds means that there's no majority. |
| `Term` | It increases with each election. If it increases often, the network or the disk is slow. |
| `Entries not yet committed` | `0`. Otherwise the other members don't confirm what the leader writes. |
| `Servers` | Three lines, and a recent `last msg` on the leader |

For the southbound use `/var/run/ovn/ovnsb_db.ctl` and `OVN_Southbound`. For the other two:

```console
$> ovn-appctl -t ovn-northd status
Status: active
$> ovn-appctl -t ovn-controller connection-status
connected
```

## Follow a container through the levels

`web-1` is a container on the network `web`. Incus gives to each object a name that begins with `incus-net` and the number of the network:

| Object in the northbound | What it is |
| --- | --- |
| `incus-net2-ls-int` | The switch of the containers of `web` |
| `incus-net2-lr` | Its router, with the NAT, the forwards and the load balancers |
| `incus-net2-ls-ext` | The switch between that router and the external network `UPLINK` |
| `incus-net2-instance-<UUID>-eth0` | The port of a container: `incus config get web-1 volatile.uuid` |

**In the northbound** there's the wish: a port with this MAC address, whose IP address comes from the DHCP.

```console
$> . ./env      # From the directory nodes: it defines OVN_NB_DB and OVN_SB_DB
$> port=$(ovn-nbctl --bare --columns=name find logical_switch_port | grep $(incus config get web-1 volatile.uuid))
$> ovn-nbctl --columns=addresses,up,dhcpv4_options list logical_switch_port $port
addresses           : ["10:66:6a:21:ac:8f dynamic"]
up                  : true
dhcpv4_options      : cf58ec71-54fe-4089-80b4-ebb4ecf30bd2
```

**In the southbound** there's the position, that `ovn-controller` wrote when the card appeared on its node:

```console
$> ovn-sbctl --columns=logical_port,chassis,tunnel_key,up find port_binding logical_port=$port
logical_port        : incus-net2-instance-a3e8e1bb-da62-4512-9924-ed38b18e3935-eth0
chassis             : a4da4ca8-0b63-4945-89a4-628ecbd2c690
tunnel_key          : 2
up                  : true
$> ovn-sbctl --columns=_uuid,hostname list chassis
_uuid               : a4da4ca8-0b63-4945-89a4-628ecbd2c690
hostname            : incus-1
…
```

And the rules, equal for all the nodes. For this port there's also the answer of the DHCP, that no program sends: it's a flow.

```console
$> ovn-sbctl lflow-list | grep $port
  table=27(ls_in_arp_rsp      ), priority=100  , match=(arp.tpa == 10.20.10.2 && arp.op == 1 && …
  table=28(ls_in_dhcp_options ), priority=100  , match=(inport == "incus-net2-instance-…-eth0" && …
```

**On the node** the card has the name of the port in `iface-id`. This is the connection between Open vSwitch and OVN:

```console
$> ovs-vsctl --columns=name,external_ids find interface external_ids:iface-id=$port
name                : veth2cce5be6
external_ids        : {iface-id=incus-net2-instance-…-eth0, ovn-installed="true", ovn-installed-ts="1798801723474"}
$> ovs-ofctl dump-flows br-int | wc -l
2083
```

To know if all the nodes have applied a change, wait for them:

```console
$> time ovn-nbctl --wait=hv sync
real	0m0.320s
```

If it doesn't end, one `ovn-controller` is stopped or disconnected.

| The problem is between | If |
| --- | --- |
| Incus and the northbound | The port isn't in the northbound. Look at `network.ovn.northbound_connection`. |
| Northbound and southbound | The port is in the northbound and not in the southbound: no `ovn-northd` is active |
| Southbound and the node | `chassis` is empty: `ovn-controller` doesn't see a card with that `iface-id` |
| The node and the packet | `ovn-installed` is there, but the traffic doesn't pass: use `ovn-trace` and [the control commands](vlans.md#control-commands) |

## When a node is missing

A database accepts a change when two members of three have written it. We interrupted suddenly `incus-1`, when it was the leader of both the databases and had the active `ovn-northd`:

| Time | What happened |
| --- | --- |
| 0 s | `incus-1` disappears |
| 0.6 s | `incus-2` is the leader of the northbound and of the southbound |
| 7.5 s | `ovn-northd` of `incus-3` is active |
| After the restart | `incus-1` is a follower. The leader doesn't change again. |

A change made in the first seconds is accepted from the northbound, and arrives on the nodes when `ovn-northd` is active.

| Missing nodes | Containers | Changes |
| --- | --- | --- |
| One | Those of the other nodes continue | Possible |
| Two | Those of the last node continue | **Not possible**, in OVN and in Incus, until one returns |
| All, then restarted | They start again with their addresses | Possible from the second node |

With four nodes the majority is three: the fourth permits no failure more. For other nodes start only `ovn-controller`, without `ovn-central`, and leave the databases on three.

## Change the cluster

**Replace a node that is lost.** On another node remove its member from both databases, with the identifier that is in `Servers`:

```console
$> ovn-appctl -t /var/run/ovn/ovnnb_db.ctl cluster/kick OVN_Northbound 1a19
$> ovn-appctl -t /var/run/ovn/ovnsb_db.ctl cluster/kick OVN_Southbound <identifier>
```

Then install the new node as the second one, with `cluster-remote-addr`.

**Slow networks.** The election begins after one second without the leader. If `Term` increases without a reason, double the time on the leader, more than once if necessary:

```console
$> ovn-appctl -t /var/run/ovn/ovnnb_db.ctl cluster/change-election-timer OVN_Northbound 2000
```

**Copy.** Only the northbound is important: `ovn-northd` and the nodes write the southbound again. Keep it with the copy of the database of Incus, because the two must correspond:

```console
$> ovsdb-client backup tcp:10.78.0.11:6641 OVN_Northbound > northbound.backup
```
