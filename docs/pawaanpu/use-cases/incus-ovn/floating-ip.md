---
title: "Floating address for a container"
linkTitle: "D. Floating address"
---

Expose a container with a public address, that OVN moves between the nodes when one stops. Everything is done with the API of Incus or LXD.

You need the [cluster](cluster.md) with the container `web1`, and [a web server in it](load-balancer.md#1-start-the-service).

A forward gives a public address to an instance. The address isn't on a node: it belongs to the router of the network in OVN.

```console
$> incus network forward create web 192.0.2.70 target_address=10.20.10.2
$> incus network forward list web
+----------------+-------------+------------------------+-------+----------+
| LISTEN ADDRESS | DESCRIPTION | DEFAULT TARGET ADDRESS | PORTS | LOCATION |
+----------------+-------------+------------------------+-------+----------+
| 192.0.2.70     |             | 10.20.10.2             | 0     |          |
+----------------+-------------+------------------------+-------+----------+
```

It must be inside `ipv4.routes` of `UPLINK`. With `target_address` all the ports go to the container. To permit only some of them, create the forward without it and add the ports:

```console
$> incus network forward create web 192.0.2.71
$> incus network forward port add web 192.0.2.71 tcp 80 10.20.10.2
```

From the host, through the router:

```console
$> curl http://192.0.2.70/cgi-bin/who
web1 client [::ffff:10.78.1.1]
```

The container sees the real address of the client, because OVN translates only the destination.

{{< sequence "The first request" >}}
actors:
  - {id: c, title: Client, detail: Host}
  - {id: r, title: Router, detail: Namespace incus}
  - {id: o, title: Router of OVN, detail: Active on incus-3}
  - {id: w, title: web1, detail: On incus-1}
steps:
  - {from: c, to: r, text: "To 192.0.2.70"}
  - {from: r, to: o, text: "ARP: who has 192.0.2.70?"}
  - {from: o, to: r, text: "MAC of the router of OVN", reply: true}
  - {from: r, to: o, text: "On VLAN 100"}
  - {from: o, to: w, text: "To 10.20.10.2, in the tunnel"}
  - {from: w, to: c, text: "Answer from 192.0.2.70", reply: true}
{{< /sequence >}}

The router learns only one MAC address for the router of OVN and for all its floating addresses:

```console
$> sudo nsenter --net=/run/netns/incus ip neigh show dev ext100
192.0.2.10 lladdr 00:16:3e:d7:fb:eb REACHABLE 
192.0.2.70 lladdr 00:16:3e:d7:fb:eb REACHABLE
```

## When the node with the address stops

`incus network info web` shows the active node. We stopped it, sending a request each 200 ms to the container on another node:

| Event | Interruption |
| --- | --- |
| The active node is turned off, in order | About 5 seconds |
| A node that isn't active crashes | None |

```console
$> incus network info web | tail -1
  Chassis: incus-2
```

Another node took the router of OVN and announced its addresses. The containers of the stopped node don't move by themselves: for the service use a [load balancer](load-balancer.md), and for the work on a node [empty it first](operations.md#empty-a-node).
