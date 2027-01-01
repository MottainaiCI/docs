---
title: "Announce the addresses with BGP"
linkTitle: "G. BGP"
---

Until now the public addresses were on VLAN 100, and the router found them with ARP. With BGP the nodes tell the router where each address is. You can use addresses that aren't on any VLAN, and give public addresses directly to the containers.

Incus and LXD contain the BGP server: the nodes need no other program. On the router there's [BIRD](https://bird.nic.cz), in the network namespace `incus`. A real router is configured in the same way.

{{< modules "Who announces what" >}}
columns: 3
nodes:
  - {id: n, title: "incus-1, incus-2, incus-3", detail: [AS 65010, on the administration network], at: [1, 1]}
  - {id: r, title: BIRD, detail: [AS 65000, "10.78.0.1, port 179"], at: [2, 1], main: true}
  - {id: k, title: Routes of the router, detail: ["198.51.100.10 via 192.0.2.10", "198.51.100.128/26 via 192.0.2.12"], at: [3, 1]}
  - {id: o, title: Routers of OVN, detail: [On VLAN 100], at: [2, 2], span: 2}
edges:
  - {from: n, to: r, text: BGP}
  - {from: r, to: k}
  - {from: k, to: o, text: packets}
{{< /modules >}}

The next hop is the router of OVN, and not a node. If that router moves to another node, its address moves with it: BGP has nothing to change.

## 1. Start BIRD on the router

```console
$> sudo anise install net-misc/bird
$> sudo install -m 0640 -g bird bird.conf /etc/bird.conf
$> sudo bird -p -c /etc/bird.conf
$> sudo install -d -o bird -g bird /run/bird
$> sudo nsenter --net=/run/netns/incus bird -c /etc/bird.conf -u bird -g bird
```

On a real machine, that isn't a namespace, use the service `bird`. The important parts of [`bird.conf`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/bird.conf):

```text
filter from_cluster {
	if net ~ [ 192.0.2.64/26{32,32}, 198.51.100.0/24{24,32} ] then accept;
	reject;
}

template bgp cluster {
	local 10.78.0.1 as 65000;
	passive on;
	multihop;
	ipv4 { import filter from_cluster; export none; };
}
protocol bgp incus1 from cluster { neighbor 10.78.0.11 as 65010; }
```

- **The filter** accepts only your public addresses. A mistake on a node can't take the traffic of another network.
- **`multihop`** is necessary because the next hop isn't the node that announces it.
- **The firewall** of the namespace accepts the port 179 only from the three nodes.

## 2. Configure the nodes

The number of the AS is for the cluster, the address is for each node:

```console
$> incus config set core.bgp_asn=65010
$> for n in 1 2 3; do
     incus config set core.bgp_address=10.78.0.1$n:179 core.bgp_routerid=10.78.0.1$n --target incus-$n; done
$> incus network set UPLINK bgp.peers.router.address=10.78.0.1 bgp.peers.router.asn=65000
```

For a password add `bgp.peers.router.password`, and `password` in BIRD.

```console
$> sudo birdc show protocols
Name       Proto      Table      State  Since         Info
…
incus1       BGP        ---        up     03:41:17.809  Established   
incus2       BGP        ---        up     03:41:17.656  Established   
incus3       BGP        ---        up     03:41:17.662  Established   
```

## 3. Use addresses without a VLAN

A load balancer on an address that is only announced. `198.51.100.0/24` is already in `ipv4.routes` of `UPLINK`:

```console
$> incus network load-balancer create web 198.51.100.10
$> incus network load-balancer backend add web 198.51.100.10 web1 10.20.10.2 80
$> incus network load-balancer port add web 198.51.100.10 tcp 80 web1
```

With LXD use the pool: `port add web 198.51.100.10 tcp 80 target_pool=http`.

And a network without NAT, where each container has a public address:

```console
$> incus network create apps --type=ovn network=UPLINK \
     ipv4.address=198.51.100.129/26 ipv4.nat=false ipv6.address=none
$> incus launch alpine app1 --network apps --target incus-3
```

Nobody configured the router, but it has the routes:

```console
$> sudo nsenter --net=/run/netns/incus ip route show proto bird
192.0.2.70 via 192.0.2.10 dev ext100 metric 32 
192.0.2.80 via 192.0.2.10 dev ext100 metric 32 
198.51.100.10 via 192.0.2.10 dev ext100 metric 32 
198.51.100.128/26 via 192.0.2.12 dev ext100 metric 32 
$> curl http://198.51.100.10/cgi-bin/who
web1 client [::ffff:10.78.1.1]
$> ping -c1 198.51.100.130
```

The forwards, the load balancers and the networks without NAT are announced automatically, and withdrawn when you delete them. A network with NAT isn't announced. The three nodes announce the same routes: one that stops changes nothing.

`app1` is reachable from outside on all its ports: protect it with [an ACL](acl.md).

| Problem | Solution |
| --- | --- |
| The protocol remains `Passive` | The node doesn't reach `10.78.0.1`, or `core.bgp_address` is missing for that node. |
| Established, but without routes | The filter refuses them: `birdc show route filtered` needs `import keep filtered on`. |
| What does Incus announce? | `incus query /internal/testing/bgp` |
