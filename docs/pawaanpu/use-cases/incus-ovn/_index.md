---
title: "Incus and LXD with OVN on three nodes"
linkTitle: "Incus and LXD with OVN"
---

Start on one computer a cluster of three virtual machines with Macaroni OS Terragon and Incus, or LXD. The network of the containers is OVN, on Open vSwitch: a container has the same network on all the nodes, and a public address remains available when a node stops.

The machines are created by `pawaanpu-hostd`. Inside each one there's `mottainai-pawaanpu`, that you use for the maintenance, the monitoring and the workspaces that launch containers.

{{< modules "The cluster and its simulated router" >}}
columns: 4
zones:
  - {title: "Host, with pawaanpu-hostd", at: [1, 1, 4, 3]}
nodes:
  - {id: n1, title: incus-1, detail: ["Incus, OVN", 10.78.0.11], at: [1, 1]}
  - {id: n2, title: incus-2, detail: ["Incus, OVN", 10.78.0.12], at: [2, 1]}
  - {id: n3, title: incus-3, detail: ["Incus, OVN", 10.78.0.13], at: [3, 1]}
  - {id: lan, title: incus-br, detail: ["Administration, 10.78.0.0/24"], at: [1, 2]}
  - {id: trunk, title: incus-trunk, detail: ["Trunk: VLAN 100, 200 and 300"], at: [2, 2], span: 2}
  - {id: ns, title: Network namespace incus, detail: ["Router: 10.78.0.1,", "192.0.2.1 on VLAN 100,", "firewall, NAT and BIRD"], at: [2, 3], span: 2, main: true}
  - {id: host, title: Routes of the host, detail: ["192.0.2.0/24", "via 10.78.1.2"], at: [4, 3]}
edges:
  - {from: n1, to: lan, both: true}
  - {from: n2, to: trunk, both: true}
  - {from: n3, to: trunk, both: true}
  - {from: lan, to: ns, both: true}
  - {from: trunk, to: ns, both: true}
  - {from: ns, to: host, both: true}
{{< /modules >}}

Each machine has two network cards: `eth0` on `incus-br` and `eth1` on `incus-trunk`. The diagram shows only some of the connections.

**The router is a network namespace**, not a real device. It has the role of the router of your provider or of your data center: it knows the VLAN of the public addresses, and nothing about the containers. A third interface connects it to the host, so you try a service from outside with a normal `curl`, as a client on another network. You can use the same schema for your tests, and then replace the namespace with the real router: the nodes don't change.

## The scenarios

[Create the cluster](cluster.md) first, by hand or [with one command](compose.md): it's the same for all. To know what happens behind the commands read [how OVN works](ovn.md). Then each scenario is independent, and needs only what is in the last column.

| Scenario | You will | Configured with | Needs |
| --- | --- | --- | --- |
| [**Start: the cluster**](cluster.md) | Activate Open vSwitch, OVN and Incus or LXD step by step, and restart the nodes | Scripts, API | |
| [A. VLANs between the nodes](vlans.md) | Connect the nodes on VLANs defined in OVN, and control them | OVN | Cluster |
| [B. Containers on a VLAN](vlan-containers.md) | Put containers directly on a VLAN | API | Cluster; A for the DHCP |
| [C. Router between VLANs](vlan-router.md) | Connect two VLANs with a router of OVN, and decide what passes | OVN | A, B |
| [D. Floating address](floating-ip.md) | Expose a container with a public address | API | Cluster |
| [E. Load balancer](load-balancer.md) | Expose one service on three containers, one for each node | API | Cluster |
| [F. Isolation of the networks](acl.md) | Permit to the web servers only the port of the database | API | Cluster |
| [G. BGP](bgp.md) | Announce the public addresses to a router with BIRD | API | E |
| [H. Intrusion detection](ids.md) | Copy the traffic to monitoring ports, and read it with Suricata | Open vSwitch, OVN | E, F |
| [I. Maintenance](operations.md) | Check, empty and restart a node with Pawaanpu | Pawaanpu, API | Cluster |
| [J. Workspaces](workspaces.md) | Launch containers from a workspace without the rights of the administrator | Pawaanpu, API | Cluster |
| [K. k3s with nested VLANs](k3s.md) | Start Kubernetes in three containers, with other VLANs inside their network card | OVN, API | Cluster, A |
| [L. DNS zones](dns.md) | Publish the names of the containers in your DNS | API | Cluster |
| [M. Web interface](web-ui.md) | Manage the cluster of Incus from the browser | Services | Cluster |

"API" are the commands `incus` or `lxc`. Where there's "OVN", Incus and LXD have no command for that function: the scripts write in the database of OVN, without modifying their objects.

## The networks

| Network | Addresses | Use |
| --- | --- | --- |
| `eth0` | `10.78.0.0/24` | Administration: API of Incus, databases of OVN, tunnels between the nodes, BGP |
| VLAN 100 | `192.0.2.0/24` | External network. OVN takes its routers from `.10` to `.19` and the floating addresses from `.64` to `.127`. |
| Announced | `198.51.100.0/24` | Public addresses without a VLAN: only [BGP](bgp.md) tells where they are. |
| VLAN 200, `storage` | `10.20.200.0/24` | Nodes and containers on the VLAN |
| VLAN 300, `backup` | `10.20.30.0/24` | Nodes and containers on the VLAN |
| `web` | `10.20.10.0/24` | Containers, network of OVN |
| `db` | `10.20.20.0/24` | Containers, network of OVN |
| `k3s` | `10.20.40.0/24` | Nodes of Kubernetes, network of OVN |
| `pods` | `10.20.41.0/24` | Traffic between the pods, only in OVN: nested VLAN 10 |

`192.0.2.0/24` and `198.51.100.0/24` are reserved for the documentation. Replace them with yours.

## Incus or LXD

The pages use Incus 7.8.0. The cluster and the scenarios from A to I were also executed with LXD 6.10.1: Open vSwitch, OVN, the VLANs and the router are identical. In the commands write `lxc` in place of `incus`, except for these differences:

| | Incus | LXD |
| --- | --- | --- |
| Image and names of the machines | `build.sh`, `incus-1` … `incus-3` | [`PLATFORM=lxd build.sh`](cluster.md#with-lxd), `lxd-1` … `lxd-3` |
| First configuration | `incus admin init --preseed` | `lxd init --preseed` |
| Ready | `incusd waitready` | `lxd waitready` |
| Load balancer with health checks | [Backends, and `healthcheck=true`](load-balancer.md#with-incus) | [A pool of instances](load-balancer.md#with-lxd) |
| Empty a node | `incus cluster evacuate <node> --force` | `lxc cluster evacuate <node>`, then answer `yes` |
| Ports in OVN | `incus-net2-instance-<UUID>-eth0` | `lxd-net2-instance-<UUID>-eth0` |

Don't install both on the same node.

## Resources

Each machine has 2 processors and 1280 MiB, and a disk that grows up to 8 GB. With Incus, OVN, Suricata with four rules and one container, a node uses about 400 MiB. The host needs 4 GB of free memory and 10 GB of disk. For [k3s](k3s.md) give 1792 MiB to each machine.

The services for a real cluster must be on three physical hosts: here the three nodes stop together with your computer.

## Other functions of Incus and LXD with OVN

We didn't use these in our tests. They're available on the same cluster:

| Function | Use | Command |
| --- | --- | --- |
| Virtual machines | They use the same networks, ACLs and load balancers | `incus launch --vm` |
| IPv6 | Automatic addresses, also without NAT with BGP | `ipv6.address` of the network |
| Internal load balancer | An address inside the network of the containers | `load-balancer create web 10.20.10.100` |
| Networks for each project | The same names and addresses in different projects | `features.networks=true` |
| DNS and DHCP of OVN | Static addresses for an instance | `ipv4.address` on its network card |
| Isolated network, only Incus | Without an external network | `incus network create private --type=ovn network=none` |
| Address sets, only Incus | A list of addresses to use in the ACLs | `incus network address-set create` |
| Connection between clusters, only Incus | Networks on two clusters, with `ovn-ic` | `incus network integration create` |
