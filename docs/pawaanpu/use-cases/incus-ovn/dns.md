---
title: "DNS zones for the containers"
linkTitle: "L. DNS zones"
---

Publish the names of the containers in your DNS. When a container starts its name is available for everybody, and disappears when you delete it, without touching the DNS server.

You need the [cluster](cluster.md) with the network `web`. The DNS server here is [BIND](https://www.isc.org/bind/), in the same namespace of the router.

{{< modules "From the container to its name" >}}
columns: 3
nodes:
  - {id: c, title: web-1, detail: [Container on the network web], at: [1, 1]}
  - {id: i, title: Incus, detail: ["Zone lab.example,", port 5353 of each node], at: [2, 1]}
  - {id: b, title: BIND, detail: ["10.78.0.53 for the nodes,", 192.0.2.53 for who asks], at: [3, 1], main: true}
  - {id: u, title: Client, detail: [web-1.lab.example?], at: [3, 2]}
edges:
  - {from: c, to: i, text: created}
  - {from: i, to: b, text: "NOTIFY, then AXFR", both: true}
  - {from: u, to: b}
{{< /modules >}}

Incus doesn't answer to the normal questions. Its DNS server only gives the complete zone to another server: first it tells that something changed, with NOTIFY, then the other one takes the zone, with AXFR. For this reason BIND is necessary, and the clients ask BIND. Your DNS continues to work also if the cluster is turned off.

## 1. Create the zones

One for the names, one for the reverse resolution of `10.20.10.0/24`:

```console
$> incus network zone create lab.example
$> incus network zone create 10.20.10.in-addr.arpa
$> for z in lab.example 10.20.10.in-addr.arpa; do
     incus network zone set $z dns.nameservers=ns1.lab.example; done
$> incus network set web dns.zone.forward=lab.example dns.zone.reverse.ipv4=10.20.10.in-addr.arpa
```

`dns.nameservers` is necessary for both: BIND refuses a zone without its server.

Then start the DNS server on each node:

```console
$> for n in 1 2 3; do incus config set core.dns_address=10.78.0.1$n:5353 --target incus-$n; done
```

Each node has all the zones, so BIND can take them from any of the three.

## 2. Configure BIND

The namespace has two addresses for the DNS: `10.78.0.53` towards the nodes and `192.0.2.53` for who asks. `incus-net` creates them, and its firewall accepts on the first one only the three nodes.

Each zone has a key. [`keys.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/dns/keys.sh) writes them for BIND, and shows the commands for Incus:

```console
$> cd integrations/examples/incus-ovn/dns
$> sudo anise install net-dns/bind net-dns/bind-tools
$> sudo install -m 0644 named.conf /etc/bind/named.conf
$> (umask 077; ./keys.sh lab.example 10.20.10.in-addr.arpa > keys.conf)
incus network zone set lab.example peers.ns.address=10.78.0.53 peers.ns.key=…
incus network zone set 10.20.10.in-addr.arpa peers.ns.address=10.78.0.53 peers.ns.key=…
$> sudo install -m 0640 -g named keys.conf /etc/bind/keys.conf
```

Execute the two commands on a node. In [`named.conf`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/dns/named.conf) replace `10.20.0.53` with the address of your DNS server. For each zone it contains:

```text
options {
	listen-on { 10.78.0.53; 192.0.2.53; };
	transfer-source 10.78.0.53;
	allow-query { any; };
	allow-recursion { cluster; };
	…
};

primaries nodes-lab {
	10.78.0.11 port 5353 key "lab.example_ns.";
	10.78.0.12 port 5353 key "lab.example_ns.";
	10.78.0.13 port 5353 key "lab.example_ns.";
};

zone "lab.example" {
	type secondary;
	file "sec/lab.example";
	primaries { nodes-lab; };
	allow-notify { 10.78.0.11; 10.78.0.12; 10.78.0.13; };
};
```

- **The name of the key** is always `<zone>_<peer>.`, with the final point. The peer here is `ns`, from `peers.ns.key`.
- **`transfer-source`** must be the address in `peers.ns.address`. For any other one Incus answers that the zone doesn't exist.
- **`allow-recursion`** permits only to the cluster to ask the other names. Without it the server answers for everybody.

Start it in the namespace:

```console
$> sudo install -d -o named -g named /run/named /var/bind/sec
$> sudo nsenter --net=/run/netns/incus named -u named -c /etc/bind/named.conf
```

On a real DNS server use its service, and add only the parts about the zones.

## 3. Try it

From the host:

```console
$> dig @192.0.2.53 +noall +answer web-1.lab.example
web-1.lab.example.	300	IN	A	10.20.10.2
$> dig @192.0.2.53 +short -x 10.20.10.2
web-1.lab.example.
```

Create and delete a container, without other commands:

```console
$> incus launch alpine web-5 --network web
$> sleep 5; dig @192.0.2.53 +short web-5.lab.example
10.20.10.4
```

| Event | In the DNS after |
| --- | --- |
| A container is created or deleted | About 4 seconds |
| Other changes in the same minute | Up to one minute: Incus sends one NOTIFY for each zone and minute |
| The NOTIFY doesn't arrive | 15 minutes, the refresh of the zone |

## 4. Add your names

The zone also contains records that you write, for example for a [load balancer](load-balancer.md) and for the DNS server itself:

```console
$> incus network zone record create lab.example www
$> incus network zone record entry add lab.example www A 192.0.2.80 --ttl 300
$> incus network zone record create lab.example ns1
$> incus network zone record entry add lab.example ns1 A 192.0.2.53
```

Who asks `www.lab.example` from outside receives the public address. The containers have a private address: their names are useful to who reaches `10.20.10.0/24`, as the other containers, or with [BGP and a network without NAT](bgp.md#3-use-addresses-without-a-vlan).

## 5. Use it from the containers

Without changes a container already resolves the names of its own network: OVN answers by itself to `web-2` and `web-2.incus`. To resolve also the zones, and those of the other networks:

```console
$> incus network set web dns.nameservers=192.0.2.53 dns.search=lab.example
```

The containers receive it from the DHCP, at the next start:

```console
$> incus exec web-4 -- cat /etc/resolv.conf
domain incus
search lab.example
nameserver 192.0.2.53
```

OVN answers before BIND to the questions about its own containers: in a container the reverse resolution of `10.20.10.3` is `web-2.incus`, and from outside `web-2.lab.example`.

## One zone for each network

A zone can have more networks. A network can have one zone for the names and one for the reverse resolution. Two instances with the same name, in two projects, need two zones.

| Problem | Solution |
| --- | --- |
| `bad zone` in the log of BIND | `dns.nameservers` is missing in the zone. |
| `NXDOMAIN` in the transfer | The address or the key isn't that of the peer. From the router: `dig @10.78.0.11 -p 5353 axfr lab.example -b 10.78.0.53 -y hmac-sha256:lab.example_ns.:<key>` |
| The new names arrive only after 15 minutes | The port 53 of `10.78.0.53` is closed for the nodes, or `allow-notify` doesn't have them. |
| The name doesn't exist, but the container does | The container has no address yet, or its network has no `dns.zone.forward`. |

LXD has the same commands and the same settings: zones, reverse zones and keys work in the same way. There is one difference: in our test LXD 6.10 sent no notification when a container was created. BIND then sees it when it asks for the zone again, every two minutes, and not after a few seconds.
