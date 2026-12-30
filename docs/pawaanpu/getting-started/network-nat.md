---
title: "Give the workspaces a network with NAT"
linkTitle: "Networks and NAT"
---

Prepare a network for each group of workspaces and decide what it can reach. The traffic leaves through the node with NAT, and the firewall of the node filters it.

Use this guide when the [proxy](../proxy.md) isn't enough: programs that don't support a proxy, protocols other than HTTP, or services that workspaces offer. You need the [node](first-node.md) of the first guide, root access to it and `nftables`.

{{< modules "Two groups, two networks" >}}
columns: 3
zones:
  - {title: Node, at: [1, 1, 2, 3]}
nodes:
  - {id: ai, title: Network ai, detail: [10.90.0.2, Its workspaces], at: [1, 1]}
  - {id: build, title: Network build, detail: [10.91.0.2, Its workspaces], at: [1, 3]}
  - {id: fw, title: Firewall and NAT, detail: [nftables, "eth0, 10.20.0.10"], at: [2, 2], main: true}
  - {id: www, title: Internet, detail: [www.example.org], at: [3, 1]}
  - {id: reg, title: Internal registry, detail: ["10.20.0.15:5000"], at: [3, 3]}
edges:
  - {from: ai, to: fw}
  - {from: build, to: fw}
  - {from: fw, to: www}
  - {from: fw, to: reg}
{{< /modules >}}

| Scenario | Network | Can reach | Address seen by the others |
| --- | --- | --- | --- |
| [AI clients that browse](#scenario-1-internet-but-not-the-internal-network) | `ai` | The Internet, not the internal network | 10.20.0.10, that of the node |
| [Builds that publish](#scenario-2-only-an-internal-service) | `build` | Only the internal registry | 10.20.0.11, reserved for them |
| [Workspaces that work together](#scenario-3-workspaces-that-talk-to-each-other) | `ai` | Each other, on `127.0.0.1` | |
| [A service for the others](#scenario-4-publish-a-service) | `ai` | | Port 8080 of the node |
| [A remote office](#scenario-5-use-a-wireguard-vpn) | `office` | What the VPN permits | That of the VPN |
| [Customers with the same addresses](#scenario-6-two-customers-with-the-same-addresses) | `red`, `blue` | Each one its own network | That of the node on the VLAN |

A **network namespace** is a separate copy of the network of Linux, with its own interfaces, addresses, routes and ports. You create it. Pawaanpu only runs the commands inside it.

### Choose how to start

- **Follow the steps from 1 to 4** to understand each part. They prepare the networks `ai` and `build` together, used by the scenarios from 1 to 4.
- **Copy the complete files** of one scenario to start immediately. At the end of each scenario you find the configuration of `mottainai-pawaanpu`, the script that creates the networks and the rules of the firewall. They're also in the sources, in [`integrations/examples/network`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/develop/integrations/examples/network).

To install the files of a scenario, for example the first, replace the addresses with yours and run:

```console
$> cd integrations/examples/network/1-internet
$> sudo install -m 0755 pawaanpu-net /usr/local/sbin/
$> sudo install -m 0644 pawaanpu-net.nft /etc/
$> sudo install -m 0600 config.yml /etc/mottainai-pawaanpu/
$> sudo mkdir -p /etc/netns/ai
$> echo "nameserver 10.20.0.53" | sudo tee /etc/netns/ai/resolv.conf
$> sudo mottainai-pawaanpu print
$> sudo systemctl restart mottainai-pawaanpu
```

`config.yml` replaces your configuration: if you already have one, copy only the sections `isolation_profiles` and `hooks`, and `isolation_allowed` in your transports. The daemon runs the script by itself at each start, with the [hooks](#5-create-the-networks-at-boot).

For the other scenarios, change the directory and the name of the network. The fifth has no `pawaanpu-net.nft`: copy `pawaanpu-office.conf` to `/etc/wireguard/` with your keys, and the other two files to the VPN server.

Use the files of one scenario at a time, because their names are the same. To combine more scenarios, start from those of the third and add the parts described in the others.

In the examples the node is `10.20.0.10`, its interface is `eth0` and the DNS server is `10.20.0.53`. Replace them with yours.

## 1. Create the networks

Save this script, also [on GitHub](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/pawaanpu-net), as `/usr/local/sbin/pawaanpu-net`. For each network it creates the namespace and a virtual cable, a **veth** pair, between it and the node:

```sh
#!/bin/sh
# Networks of the Pawaanpu workspaces: pawaanpu-net [start|stop]
set -e
networks="ai build"
# IDs of the workspaces, that can use ping: see execution.isolation_uid_start.
ping="1900000000 1967174399"

if [ "${1:-start}" = stop ]; then
	for n in $networks; do
		[ ! -e "/run/netns/$n" ] || ip netns del "$n"
	done
	nft 'table inet pawaanpu; delete table inet pawaanpu'
	exit 0
fi

# ready <name>: the route is the last step, so without it the creation was
# interrupted and the network is created again.
ready() {
	[ -e "/run/netns/$1" ] || return 1
	[ -z "$(nsenter --net="/run/netns/$1" ip route show default)" ] || return 0
	ip netns del "$1"
	return 1
}

# network <name> <prefix>: <prefix>.1 is the node, <prefix>.2 the workspaces.
network() {
	if ready "$1"; then return 0; fi
	ip link del "$1-host" 2>/dev/null || true
	ip netns add "$1"
	ip link add "$1-host" type veth peer name "$1-guest" netns "$1"
	ip addr add "$2.1/24" dev "$1-host"
	ip link set "$1-host" up
	inside="nsenter --net=/run/netns/$1"
	$inside ip addr add "$2.2/24" dev "$1-guest"
	$inside ip link set lo up
	$inside ip link set "$1-guest" up
	$inside ip route add default via "$2.1"
}

# The rules before the networks: without them nothing is created.
nft -f /etc/pawaanpu-net.nft

network ai 10.90.0
network build 10.91.0

sysctl -q -w net.ipv4.ip_forward=1
for n in $networks; do
	nsenter --net="/run/netns/$n" sysctl -q -w "net.ipv4.ping_group_range=$ping" ||
		echo "network $n: ping isn't available" >&2
done

# With the hooks of mottainai-pawaanpu: all the networks of its profiles.
for n in ${PAWAANPU_NETWORKS:-}; do
	[ -e "/run/netns/$n" ] || { echo "network $n of $PAWAANPU_CONFIG isn't defined in $0" >&2; exit 1; }
done
```

You can run it again at any time: it creates only the missing networks and reloads the rules. A network left incomplete by an interruption is created again. With the argument `stop` it removes everything. The names can have at most 9 characters. `ip_forward` lets the node forward the traffic of others, so check that its firewall is ready for it if it has more than one interface.

The order matters: if the rules contain a mistake, the script stops before it creates networks without a filter.

`nsenter` does the same as `ip netns exec`, which fails in a container that can't mount `/sys`.

## 2. Write the rules

Save this file, also [on GitHub](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/pawaanpu-net.nft), as `/etc/pawaanpu-net.nft`. It uses its own table and doesn't change the other rules of the node:

```text
define uplink   = "eth0"
define dns      = 10.20.0.53
define registry = 10.20.0.15
define internal = { 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16 }

table inet pawaanpu
delete table inet pawaanpu

table inet pawaanpu {
	# From the workspaces to the node itself: nothing.
	chain input {
		type filter hook input priority filter; policy accept;
		iifname { "ai-host", "build-host" } ct state established,related accept
		iifname { "ai-host", "build-host" } counter reject
	}

	# From the workspaces to the other machines.
	chain forward {
		type filter hook forward priority filter; policy accept;
		iifname { "ai-host", "build-host" } ct state established,related accept
		oifname { "ai-host", "build-host" } ct state established,related accept

		iifname { "ai-host", "build-host" } ip daddr $dns meta l4proto { tcp, udp } th dport 53 accept
		iifname "ai-host" oifname $uplink ip daddr != $internal counter accept
		iifname "build-host" oifname $uplink ip daddr $registry tcp dport 5000 counter accept

		iifname { "ai-host", "build-host" } counter reject
		oifname { "ai-host", "build-host" } counter drop
	}

	# The other machines see an address of the node.
	chain postrouting {
		type nat hook postrouting priority srcnat; policy accept;
		oifname $uplink ip saddr 10.90.0.0/24 counter masquerade
		oifname $uplink ip saddr 10.91.0.0/24 counter snat ip to 10.20.0.11
	}
}
```

- **The first two chains are filters.** What isn't permitted is refused, also towards the services of the node and the other network.
- **The last one is the NAT.** `masquerade` uses the address of the interface, `snat` the one that you choose.
- **`internal`** contains the private networks and the metadata services of the clouds, such as `169.254.169.254`. Add your public networks if the workspaces must not reach them.
- **IPv6** isn't forwarded, because the networks have no IPv6 address or route.

The second address of this example must exist on the node. Add it, and make it permanent with the network configuration of your system:

```console
$> sudo ip addr add 10.20.0.11/24 dev eth0
```

## 3. Set the DNS and run the script

Each network has its own `resolv.conf`. Without it the commands use that of the node, which often points to `127.0.0.53`: inside the network nobody answers there.

```console
$> sudo mkdir -p /etc/netns/ai /etc/netns/build
$> echo "nameserver 10.20.0.53" | sudo tee /etc/netns/ai/resolv.conf /etc/netns/build/resolv.conf
$> sudo chmod 0755 /usr/local/sbin/pawaanpu-net
$> sudo pawaanpu-net
$> sudo nsenter --net=/run/netns/ai ip -br addr
lo               UNKNOWN        127.0.0.1/8 ::1/128 
ai-guest@if3     UP             10.90.0.2/24 fe80::649c:b8ff:fe60:fe75/64 
```

## 4. Connect the profiles

In `/etc/mottainai-pawaanpu/config.yml`, define one profile for each network and restart the daemon:

```yaml
isolation_profiles:
  ai:
    network: "netns:ai"
  build:
    network: "netns:build"
transports:
  unix:
    enabled: true
    access:
      isolation_allowed: [ai, build]
```

Here the client chooses. To decide for it, [assign the profile](../isolation.md#assign-a-profile) to its identity.

```console
$> ai=$(sudo pawaanpuctl workspace create --isolation ai)
$> build=$(sudo pawaanpuctl workspace create --isolation build)
$> sudo pawaanpuctl workspace list
ID                       NAME  OWNER  ISOLATION                    CREATED
ws-7883c72710cb95982498        uid:0  build (network netns:build)  2026-12-30 13:29:32
ws-83481a4af30aaa2c12a9        uid:0  ai (network netns:ai)        2026-12-30 13:29:32
```

## Scenario 1: Internet but not the internal network

An AI client needs documentation and packages from any site, but must not explore your network. Its workspaces leave with the address of the node, through the **masquerade** of the firewall.

{{< modules "Scenario 1: the path of a ping" >}}
columns: 3
zones:
  - {title: Workspace, at: [1, 1, 1, 2]}
  - {title: Node, at: [2, 1, 2, 2]}
nodes:
  - {id: ws, title: ping, detail: [www.example.org, From 10.90.0.2], at: [1, 1]}
  - {id: g, title: ai-guest, detail: [10.90.0.2, "Route: 10.90.0.1"], at: [1, 2]}
  - {id: h, title: ai-host, detail: [10.90.0.1, "Filter: only public"], at: [2, 2]}
  - {id: nat, title: "eth0, masquerade", detail: [10.90.0.2 becomes, 10.20.0.10], at: [2, 1], main: true}
  - {id: www, title: www.example.org, detail: [203.0.113.80, Sees 10.20.0.10], at: [3, 1]}
edges:
  - {from: ws, to: g}
  - {from: g, to: h}
  - {from: h, to: nat}
  - {from: nat, to: www}
{{< /modules >}}

The address 10.90.0.2 exists only inside the node. No router outside knows how to answer it, so the firewall replaces it with that of `eth0` when a packet leaves, and does the opposite with the answer.

### What the setup contains

`pawaanpu-net` already did everything. For this network alone, these are the equivalent commands:

```console
$> sudo ip netns add ai
$> sudo ip link add ai-host type veth peer name ai-guest netns ai
$> sudo ip addr add 10.90.0.1/24 dev ai-host
$> sudo ip link set ai-host up
$> sudo nsenter --net=/run/netns/ai ip addr add 10.90.0.2/24 dev ai-guest
$> sudo nsenter --net=/run/netns/ai ip link set lo up
$> sudo nsenter --net=/run/netns/ai ip link set ai-guest up
$> sudo nsenter --net=/run/netns/ai ip route add default via 10.90.0.1
$> sudo sysctl -w net.ipv4.ip_forward=1
```

And these are the rules of `/etc/pawaanpu-net.nft` that it uses, with the values in place of the names:

| Chain | Rule | Effect |
| --- | --- | --- |
| `forward` | `iifname "ai-host" ip daddr 10.20.0.53 … dport 53 accept` | The DNS server, also if it's internal |
| `forward` | `iifname "ai-host" oifname "eth0" ip daddr != { 10.0.0.0/8, … } accept` | All the public addresses |
| `forward` | `oifname "ai-host" ct state established,related accept` | The answers |
| `forward`, `input` | `iifname "ai-host" reject` | Everything else is refused |
| `postrouting` | `oifname "eth0" ip saddr 10.90.0.0/24 masquerade` | The address of the node on what leaves |

### Check the workspace

The workspace has one interface, and its default route is the node:

```console
$> sudo pawaanpuctl run $ai -- ip -br addr
lo               UNKNOWN        127.0.0.1/8 ::1/128 
ai-guest@if3     UP             10.90.0.2/24 fe80::40e:f2ff:fe5c:d262/64 
$> sudo pawaanpuctl run $ai -- ip route
default via 10.90.0.1 dev ai-guest 
10.90.0.0/24 dev ai-guest proto kernel scope link src 10.90.0.2 
$> sudo pawaanpuctl run $ai -- cat /etc/resolv.conf
nameserver 10.20.0.53
```

### Check the node

The node has the other end of the cable, forwards the packets and sends them out from `eth0`:

```console
$> ip -br addr show ai-host
ai-host@if2      UP             10.90.0.1/24 fe80::2862:41ff:fed5:31dc/64 
$> sysctl net.ipv4.ip_forward
net.ipv4.ip_forward = 1
$> ip route get 203.0.113.80 from 10.90.0.2 iif ai-host
203.0.113.80 from 10.90.0.2 via 10.20.0.1 dev eth0 
    cache iif ai-host 
```

If the last command shows another interface, write that one in `uplink`.

### Ping the Internet

The outputs come from a test network, where `www.example.org` is `203.0.113.80`. Use a site that answers to ping:

```console
$> sudo pawaanpuctl run $ai -- ping -c 3 www.example.org
PING www.example.org (203.0.113.80) 56(84) bytes of data.
64 bytes from 203.0.113.80: icmp_seq=1 ttl=63 time=0.072 ms
64 bytes from 203.0.113.80: icmp_seq=2 ttl=63 time=0.072 ms
64 bytes from 203.0.113.80: icmp_seq=3 ttl=63 time=0.144 ms

--- www.example.org ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2054ms
rtt min/avg/max/mdev = 0.072/0.096/0.144/0.033 ms
```

This one test checks the DNS, the route, the filter and the NAT.

The commands of a workspace have no privileges, so the kernel lets them use `ping` only if their group is in `net.ipv4.ping_group_range` of the network. The script sets it with the variable `ping`. If you changed `isolation_uid_start` in the configuration, write your range there: it goes from that number to the number plus 67,174,399, with the default limits.

### See the masquerade

The kernel remembers each translation. Look at it within 30 seconds from the ping:

```console
$> sudo grep icmp /proc/net/nf_conntrack
ipv4     2 icmp     1 29 src=10.90.0.2 dst=203.0.113.80 type=8 code=0 id=5 src=203.0.113.80 dst=10.20.0.10 type=0 code=0 id=5 mark=0 zone=0 use=2
```

The line has two halves:

| Part | Meaning |
| --- | --- |
| `src=10.90.0.2 dst=203.0.113.80 type=8` | The request, as it left the workspace |
| `src=203.0.113.80 dst=10.20.0.10 type=0` | The answer, as it arrives: addressed to **the node**, not to the workspace |

If the file doesn't exist on your system, install `conntrack-tools` and use `sudo conntrack -L -p icmp`.

The counters of the firewall grow too:

```console
$> sudo nft list chain inet pawaanpu postrouting
table inet pawaanpu {
	chain postrouting {
		type nat hook postrouting priority srcnat; policy accept;
		oifname "eth0" ip saddr 10.90.0.0/24 counter packets 4 bytes 287 masquerade
		oifname "eth0" ip saddr 10.91.0.0/24 counter packets 0 bytes 0 snat ip to 10.20.0.11
	}
}
```

The NAT chain sees only the first packet of each connection, and the others follow the same translation. The three pings count as one packet; the other three are questions to the DNS.

A web server confirms the address. In these tests each one answers with the address that it sees:

```console
$> sudo pawaanpuctl run $ai -- curl -sS http://www.example.org/
www.example.org: request from 10.20.0.10
```

### What happens without the NAT

Empty the chain to see the difference, then restore it with the script:

```console
$> sudo nft flush chain inet pawaanpu postrouting
$> sudo pawaanpuctl run $ai -- ping -c 2 -W 2 203.0.113.80
PING 203.0.113.80 (203.0.113.80) 56(84) bytes of data.

--- 203.0.113.80 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1018ms

$> sudo grep UNREPLIED /proc/net/nf_conntrack
ipv4     2 icmp     1 27 src=10.90.0.2 dst=203.0.113.80 type=8 code=0 id=10 [UNREPLIED] src=203.0.113.80 dst=10.90.0.2 type=0 code=0 id=10 mark=0 zone=0 use=2
$> sudo pawaanpu-net
```

The request leaves with the address 10.90.0.2, and the answer never finds the way back. `UNREPLIED` with `dst=10.90.0.2` in the second half is the sign of a missing masquerade.

### What is refused

The internal network, the node and the other networks don't answer. `From 10.90.0.1` tells that the firewall of the node refused the packet:

```console
$> sudo pawaanpuctl run $ai -- ping -c 1 -W 2 10.20.0.15
PING 10.20.0.15 (10.20.0.15) 56(84) bytes of data.
From 10.90.0.1 icmp_seq=1 Destination Port Unreachable

--- 10.20.0.15 ping statistics ---
1 packets transmitted, 0 received, +1 errors, 100% packet loss, time 0ms

$> sudo pawaanpuctl run $ai -- curl -sS http://registry.lan:5000/
curl: (7) Failed to connect to registry.lan port 5000 after 0 ms: Could not connect to server
$> sudo pawaanpuctl run $ai -- curl -sS http://10.90.0.1:8081/
curl: (7) Failed to connect to 10.90.0.1 port 8081 after 0 ms: Could not connect to server
$> sudo pawaanpuctl run $ai -- curl -sS http://10.91.0.2:9000/
curl: (7) Failed to connect to 10.91.0.2 port 9000 after 0 ms: Could not connect to server
```

The commands can't change these limits, because they don't administer the network:

```console
$> sudo pawaanpuctl run $ai -- ip route del default
RTNETLINK answers: Operation not permitted
```

The DNS still answers with the names of the internal network. To hide them too, use a DNS server that doesn't know them.

### Complete files of scenario 1

On GitHub: [`config.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/1-internet/config.yml), [`pawaanpu-net`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/1-internet/pawaanpu-net), [`pawaanpu-net.nft`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/1-internet/pawaanpu-net.nft).

These files contain only the network `ai`.

{{< details summary="/etc/mottainai-pawaanpu/config.yml" >}}
```yaml
# /etc/mottainai-pawaanpu/config.yml
agent:
  name: build1
transports:
  vsock:
    enabled: false
  # Local socket of pawaanpuctl. Each transport has its own section access.
  unix:
    enabled: true
    access:
      isolation_allowed: [ai]
execution:
  user: mottainai-pawaanpu
isolation_profiles:
  ai:
    network: "netns:ai"
# Create the networks before the clients are accepted, remove them at the end.
hooks:
  start:
    - path: /usr/local/sbin/pawaanpu-net
  stop:
    - path: /usr/local/sbin/pawaanpu-net
```
{{< /details >}}

{{< details summary="/usr/local/sbin/pawaanpu-net" >}}
```sh
#!/bin/sh
# Networks of the Pawaanpu workspaces: pawaanpu-net [start|stop]
set -e
networks="ai"
# IDs of the workspaces, that can use ping: see execution.isolation_uid_start.
ping="1900000000 1967174399"

if [ "${1:-start}" = stop ]; then
	for n in $networks; do
		[ ! -e "/run/netns/$n" ] || ip netns del "$n"
	done
	nft 'table inet pawaanpu; delete table inet pawaanpu'
	exit 0
fi

# ready <name>: the route is the last step, so without it the creation was
# interrupted and the network is created again.
ready() {
	[ -e "/run/netns/$1" ] || return 1
	[ -z "$(nsenter --net="/run/netns/$1" ip route show default)" ] || return 0
	ip netns del "$1"
	return 1
}

# network <name> <prefix>: <prefix>.1 is the node, <prefix>.2 the workspaces.
network() {
	if ready "$1"; then return 0; fi
	ip link del "$1-host" 2>/dev/null || true
	ip netns add "$1"
	ip link add "$1-host" type veth peer name "$1-guest" netns "$1"
	ip addr add "$2.1/24" dev "$1-host"
	ip link set "$1-host" up
	inside="nsenter --net=/run/netns/$1"
	$inside ip addr add "$2.2/24" dev "$1-guest"
	$inside ip link set lo up
	$inside ip link set "$1-guest" up
	$inside ip route add default via "$2.1"
}

# The rules before the networks: without them nothing is created.
nft -f /etc/pawaanpu-net.nft

network ai 10.90.0

sysctl -q -w net.ipv4.ip_forward=1
for n in $networks; do
	nsenter --net="/run/netns/$n" sysctl -q -w "net.ipv4.ping_group_range=$ping" ||
		echo "network $n: ping isn't available" >&2
done

# With the hooks of mottainai-pawaanpu: all the networks of its profiles.
for n in ${PAWAANPU_NETWORKS:-}; do
	[ -e "/run/netns/$n" ] || { echo "network $n of $PAWAANPU_CONFIG isn't defined in $0" >&2; exit 1; }
done
```
{{< /details >}}

{{< details summary="/etc/pawaanpu-net.nft" >}}
```text
define uplink   = "eth0"
define dns      = 10.20.0.53
define internal = { 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16 }

table inet pawaanpu
delete table inet pawaanpu

table inet pawaanpu {
	# From the workspaces to the node itself: nothing.
	chain input {
		type filter hook input priority filter; policy accept;
		iifname "ai-host" ct state established,related accept
		iifname "ai-host" counter reject
	}

	# From the workspaces to the other machines.
	chain forward {
		type filter hook forward priority filter; policy accept;
		iifname "ai-host" ct state established,related accept
		oifname "ai-host" ct state established,related accept

		iifname "ai-host" ip daddr $dns meta l4proto { tcp, udp } th dport 53 accept
		iifname "ai-host" oifname $uplink ip daddr != $internal counter accept

		iifname "ai-host" counter reject
		oifname "ai-host" counter drop
	}

	# The other machines see an address of the node.
	chain postrouting {
		type nat hook postrouting priority srcnat; policy accept;
		oifname $uplink ip saddr 10.90.0.0/24 counter masquerade
	}
}
```
{{< /details >}}

## Scenario 2: Only an internal service

{{< modules "Scenario 2: an address for the builds" >}}
columns: 3
zones:
  - {title: Refused by the filter, at: [1, 2, 3, 2]}
nodes:
  - {id: ws, title: Workspace, detail: [Network build, 10.91.0.2], at: [1, 1]}
  - {id: nat, title: Node, detail: ["snat:", "10.91.0.2 → 10.20.0.11"], at: [2, 1], main: true}
  - {id: reg, title: Internal registry, detail: [Port 5000, Sees 10.20.0.11], at: [3, 1]}
  - {id: r1, title: Internet, detail: [www.example.org], at: [1, 2]}
  - {id: r2, title: Services of the node, detail: [10.91.0.1], at: [2, 2]}
  - {id: r3, title: The rest of the LAN, detail: [Also other ports, of the registry], at: [3, 2]}
edges:
  - {from: ws, to: nat}
  - {from: nat, to: reg}
{{< /modules >}}

The builds take and publish packages on the registry, and must not depend on the Internet:

```console
$> sudo pawaanpuctl run $build -- curl -sS http://registry.lan:5000/
registry.lan: request from 10.20.0.11
$> sudo pawaanpuctl run $build -- curl -sS http://www.example.org/
curl: (7) Failed to connect to www.example.org port 80 after 0 ms: Could not connect to server
```

The registry sees `10.20.0.11`, the address reserved with `snat`. Its firewall can then admit the builds and not the other programs of the node.

### Complete files of scenario 2

On GitHub: [`config.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/2-registry/config.yml), [`pawaanpu-net`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/2-registry/pawaanpu-net), [`pawaanpu-net.nft`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/2-registry/pawaanpu-net.nft).

These files contain only the network `build`. The node needs the address 10.20.0.11 too.

{{< details summary="/etc/mottainai-pawaanpu/config.yml" >}}
```yaml
# /etc/mottainai-pawaanpu/config.yml
agent:
  name: build1
transports:
  vsock:
    enabled: false
  # Local socket of pawaanpuctl. Each transport has its own section access.
  unix:
    enabled: true
    access:
      isolation_allowed: [build]
execution:
  user: mottainai-pawaanpu
isolation_profiles:
  build:
    network: "netns:build"
# Create the networks before the clients are accepted, remove them at the end.
hooks:
  start:
    - path: /usr/local/sbin/pawaanpu-net
  stop:
    - path: /usr/local/sbin/pawaanpu-net
```
{{< /details >}}

{{< details summary="/usr/local/sbin/pawaanpu-net" >}}
```sh
#!/bin/sh
# Networks of the Pawaanpu workspaces: pawaanpu-net [start|stop]
set -e
networks="build"
# IDs of the workspaces, that can use ping: see execution.isolation_uid_start.
ping="1900000000 1967174399"

if [ "${1:-start}" = stop ]; then
	for n in $networks; do
		[ ! -e "/run/netns/$n" ] || ip netns del "$n"
	done
	nft 'table inet pawaanpu; delete table inet pawaanpu'
	exit 0
fi

# ready <name>: the route is the last step, so without it the creation was
# interrupted and the network is created again.
ready() {
	[ -e "/run/netns/$1" ] || return 1
	[ -z "$(nsenter --net="/run/netns/$1" ip route show default)" ] || return 0
	ip netns del "$1"
	return 1
}

# network <name> <prefix>: <prefix>.1 is the node, <prefix>.2 the workspaces.
network() {
	if ready "$1"; then return 0; fi
	ip link del "$1-host" 2>/dev/null || true
	ip netns add "$1"
	ip link add "$1-host" type veth peer name "$1-guest" netns "$1"
	ip addr add "$2.1/24" dev "$1-host"
	ip link set "$1-host" up
	inside="nsenter --net=/run/netns/$1"
	$inside ip addr add "$2.2/24" dev "$1-guest"
	$inside ip link set lo up
	$inside ip link set "$1-guest" up
	$inside ip route add default via "$2.1"
}

# The rules before the networks: without them nothing is created.
nft -f /etc/pawaanpu-net.nft

network build 10.91.0

sysctl -q -w net.ipv4.ip_forward=1
for n in $networks; do
	nsenter --net="/run/netns/$n" sysctl -q -w "net.ipv4.ping_group_range=$ping" ||
		echo "network $n: ping isn't available" >&2
done

# With the hooks of mottainai-pawaanpu: all the networks of its profiles.
for n in ${PAWAANPU_NETWORKS:-}; do
	[ -e "/run/netns/$n" ] || { echo "network $n of $PAWAANPU_CONFIG isn't defined in $0" >&2; exit 1; }
done
```
{{< /details >}}

{{< details summary="/etc/pawaanpu-net.nft" >}}
```text
define uplink   = "eth0"
define dns      = 10.20.0.53
define registry = 10.20.0.15

table inet pawaanpu
delete table inet pawaanpu

table inet pawaanpu {
	# From the workspaces to the node itself: nothing.
	chain input {
		type filter hook input priority filter; policy accept;
		iifname "build-host" ct state established,related accept
		iifname "build-host" counter reject
	}

	# From the workspaces to the other machines.
	chain forward {
		type filter hook forward priority filter; policy accept;
		iifname "build-host" ct state established,related accept
		oifname "build-host" ct state established,related accept

		iifname "build-host" ip daddr $dns meta l4proto { tcp, udp } th dport 53 accept
		iifname "build-host" oifname $uplink ip daddr $registry tcp dport 5000 counter accept

		iifname "build-host" counter reject
		oifname "build-host" counter drop
	}

	# The other machines see an address of the node.
	chain postrouting {
		type nat hook postrouting priority srcnat; policy accept;
		oifname $uplink ip saddr 10.91.0.0/24 counter snat ip to 10.20.0.11
	}
}
```
{{< /details >}}

## Scenario 3: Workspaces that talk to each other

One workspace runs a service and another one tests it, for example an application and its client. They use the same network, so they find each other on `127.0.0.1` without a rule or a NAT.

{{< modules "Scenario 3: one network for more workspaces" >}}
columns: 3
zones:
  - {title: Network ai, at: [1, 1, 2, 1]}
  - {title: Network build, at: [3, 1, 3, 1]}
nodes:
  - {id: a, title: Workspace, detail: ["curl 127.0.0.1:8001"], at: [1, 1]}
  - {id: b, title: Workspace web1, detail: [Service on port 8001], at: [2, 1], main: true}
  - {id: c, title: Workspace, detail: [Can't reach the service], at: [3, 1]}
edges:
  - {from: a, to: b}
{{< /modules >}}

All the workspaces of a network share its addresses, its ports and its loopback. Files and processes stay separate.

### Create the workspaces

`$ai` and `$build` are those of [step 4](#4-connect-the-profiles). Add `web1`, with the same profile as the first:

```console
$> web1=$(sudo pawaanpuctl workspace create --isolation ai web1)
$> sudo pawaanpuctl workspace list
ID                       NAME  OWNER  ISOLATION                      CREATED
ws-4012db45a9b5a37a2fc8  web1  uid:0  ai (network netns:ai)          2026-12-30 14:00:43
ws-43e24df6bbabb142809f        uid:0  build (network netns:build)    2026-12-30 14:00:43
ws-936bd84e187fc728eba0        uid:0  ai (network netns:ai)          2026-12-30 14:00:43
```

The kernel gives a number to each network. The first two have the same one:

```console
$> sudo pawaanpuctl run $ai -- readlink /proc/self/ns/net
net:[4026535794]
$> sudo pawaanpuctl run $web1 -- readlink /proc/self/ns/net
net:[4026535794]
$> sudo pawaanpuctl run $build -- readlink /proc/self/ns/net
net:[4026535856]
```

### Start the service

`-d` leaves the command running and prints its ID:

```console
$> sudo pawaanpuctl run $web1 -- sh -c "echo 'answer of web1' > index.html"
$> sudo pawaanpuctl run -d $web1 -- python3 -m http.server 8001
exe-feaa357df523457b4cfe
```

### Use it from the other workspace

The first workspace sees the port and connects to it:

```console
$> sudo pawaanpuctl run $ai -- ss -tln
State  Recv-Q Send-Q Local Address:Port Peer Address:Port
LISTEN 0      5            0.0.0.0:8001      0.0.0.0:*   
$> sudo pawaanpuctl run $ai -- curl -sS http://127.0.0.1:8001/
answer of web1
$> sudo pawaanpuctl logs --no-follow exe-feaa357df523457b4cfe
127.0.0.1 - - [30/Dec/2026 14:00:44] "GET / HTTP/1.1" 200 -
```

It doesn't see the file `index.html` or the process of the server:

```console
$> sudo pawaanpuctl run $ai -- ls -A
$> sudo pawaanpuctl run $ai -- ps -ef
UID        PID  PPID  C STIME TTY          TIME CMD
pawaanpu     1     0  0 14:00 ?        00:00:00 pawaanpu-sandbox
pawaanpu     6     1  0 14:00 ?        00:00:00 ps -ef
```

### Check who can't use it

`build` has another loopback, and the firewall refuses the path between the two networks:

```console
$> sudo pawaanpuctl run $build -- curl -sS http://127.0.0.1:8001/
curl: (7) Failed to connect to 127.0.0.1 port 8001 after 0 ms: Could not connect to server
$> sudo pawaanpuctl run $build -- curl -sS http://10.90.0.2:8001/
curl: (7) Failed to connect to 10.90.0.2 port 8001 after 0 ms: Could not connect to server
```

The node can always connect:

```console
$> curl -sS http://10.90.0.2:8001/
answer of web1
```

If only the other workspaces need the service, start it with `--bind 127.0.0.1`: then the node and the [published ports](#scenario-4-publish-a-service) can't reach it.

### Remember

- **Each service needs its own port.** A second program on the same one fails, also from another workspace:

  ```console
  $> sudo pawaanpuctl run $ai -- python3 -m http.server 8001
  ...
  OSError: [Errno 98] Address already in use
  ```

- **There's no protection between workspaces of the same network.** Create another network for those that must not see each other.

### Complete files of scenario 3

On GitHub: [`config.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/3-shared/config.yml), [`pawaanpu-net`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/3-shared/pawaanpu-net), [`pawaanpu-net.nft`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/3-shared/pawaanpu-net.nft).

These files contain the two networks. They're the same files as steps 1 to 4, with the hooks.

{{< details summary="/etc/mottainai-pawaanpu/config.yml" >}}
```yaml
# /etc/mottainai-pawaanpu/config.yml
agent:
  name: build1
transports:
  vsock:
    enabled: false
  # Local socket of pawaanpuctl. Each transport has its own section access.
  unix:
    enabled: true
    access:
      isolation_allowed: [ai, build]
execution:
  user: mottainai-pawaanpu
isolation_profiles:
  ai:
    network: "netns:ai"
  build:
    network: "netns:build"
# Create the networks before the clients are accepted, remove them at the end.
hooks:
  start:
    - path: /usr/local/sbin/pawaanpu-net
  stop:
    - path: /usr/local/sbin/pawaanpu-net
```
{{< /details >}}

{{< details summary="/usr/local/sbin/pawaanpu-net" >}}
```sh
#!/bin/sh
# Networks of the Pawaanpu workspaces: pawaanpu-net [start|stop]
set -e
networks="ai build"
# IDs of the workspaces, that can use ping: see execution.isolation_uid_start.
ping="1900000000 1967174399"

if [ "${1:-start}" = stop ]; then
	for n in $networks; do
		[ ! -e "/run/netns/$n" ] || ip netns del "$n"
	done
	nft 'table inet pawaanpu; delete table inet pawaanpu'
	exit 0
fi

# ready <name>: the route is the last step, so without it the creation was
# interrupted and the network is created again.
ready() {
	[ -e "/run/netns/$1" ] || return 1
	[ -z "$(nsenter --net="/run/netns/$1" ip route show default)" ] || return 0
	ip netns del "$1"
	return 1
}

# network <name> <prefix>: <prefix>.1 is the node, <prefix>.2 the workspaces.
network() {
	if ready "$1"; then return 0; fi
	ip link del "$1-host" 2>/dev/null || true
	ip netns add "$1"
	ip link add "$1-host" type veth peer name "$1-guest" netns "$1"
	ip addr add "$2.1/24" dev "$1-host"
	ip link set "$1-host" up
	inside="nsenter --net=/run/netns/$1"
	$inside ip addr add "$2.2/24" dev "$1-guest"
	$inside ip link set lo up
	$inside ip link set "$1-guest" up
	$inside ip route add default via "$2.1"
}

# The rules before the networks: without them nothing is created.
nft -f /etc/pawaanpu-net.nft

network ai 10.90.0
network build 10.91.0

sysctl -q -w net.ipv4.ip_forward=1
for n in $networks; do
	nsenter --net="/run/netns/$n" sysctl -q -w "net.ipv4.ping_group_range=$ping" ||
		echo "network $n: ping isn't available" >&2
done

# With the hooks of mottainai-pawaanpu: all the networks of its profiles.
for n in ${PAWAANPU_NETWORKS:-}; do
	[ -e "/run/netns/$n" ] || { echo "network $n of $PAWAANPU_CONFIG isn't defined in $0" >&2; exit 1; }
done
```
{{< /details >}}

{{< details summary="/etc/pawaanpu-net.nft" >}}
```text
define uplink   = "eth0"
define dns      = 10.20.0.53
define registry = 10.20.0.15
define internal = { 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16 }

table inet pawaanpu
delete table inet pawaanpu

table inet pawaanpu {
	# From the workspaces to the node itself: nothing.
	chain input {
		type filter hook input priority filter; policy accept;
		iifname { "ai-host", "build-host" } ct state established,related accept
		iifname { "ai-host", "build-host" } counter reject
	}

	# From the workspaces to the other machines.
	chain forward {
		type filter hook forward priority filter; policy accept;
		iifname { "ai-host", "build-host" } ct state established,related accept
		oifname { "ai-host", "build-host" } ct state established,related accept

		iifname { "ai-host", "build-host" } ip daddr $dns meta l4proto { tcp, udp } th dport 53 accept
		iifname "ai-host" oifname $uplink ip daddr != $internal counter accept
		iifname "build-host" oifname $uplink ip daddr $registry tcp dport 5000 counter accept

		iifname { "ai-host", "build-host" } counter reject
		oifname { "ai-host", "build-host" } counter drop
	}

	# The other machines see an address of the node.
	chain postrouting {
		type nat hook postrouting priority srcnat; policy accept;
		oifname $uplink ip saddr 10.90.0.0/24 counter masquerade
		oifname $uplink ip saddr 10.91.0.0/24 counter snat ip to 10.20.0.11
	}
}
```
{{< /details >}}

## Scenario 4: Publish a service

The other machines must use the service of `web1`, but they don't know the address 10.90.0.2. A **DNAT** rule connects a port of the node to it. It's the opposite of the masquerade: it changes the destination of what arrives, not the source of what leaves.

{{< modules "Scenario 4: from a port of the node to a workspace" >}}
columns: 3
nodes:
  - {id: c, title: Another machine, detail: [10.20.0.200, "curl 10.20.0.10:8080"], at: [1, 1]}
  - {id: nat, title: Node, detail: ["dnat: 10.20.0.10:8080", "→ 10.90.0.2:8001"], at: [2, 1], main: true}
  - {id: w, title: Workspace web1, detail: [Port 8001, Sees 10.20.0.200], at: [3, 1]}
edges:
  - {from: c, to: nat}
  - {from: nat, to: w}
{{< /modules >}}

Start from the service of [scenario 3](#start-the-service), which listens on the port 8001. In this example the other machine is `10.20.0.200`.

### Check that it's closed

From the other machine, before the change:

```console
$> curl -sS http://10.20.0.10:8080/
curl: (7) Failed to connect to 10.20.0.10 port 8080 after 0 ms: Could not connect to server
```

### Add the rules

Two parts go in `/etc/pawaanpu-net.nft`. The first is the NAT. Write this chain before `postrouting`:

```text
	# The port 8080 of the node is a service of the workspaces.
	chain prerouting {
		type nat hook prerouting priority dstnat; policy accept;
		iifname $uplink tcp dport 8080 counter dnat ip to 10.90.0.2:8001
	}
```

The second is the filter, which refuses the new connections towards the workspaces. Write this rule in the chain `forward`, before the two final ones:

```text
		iifname $uplink oifname "ai-host" ct status dnat accept
```

`ct status dnat` permits only the connections that a DNAT rule created. The other ports of the workspaces remain closed.

Load the rules on the node and check them:

```console
$> sudo pawaanpu-net
$> sudo nft list chain inet pawaanpu prerouting
table inet pawaanpu {
	chain prerouting {
		type nat hook prerouting priority dstnat; policy accept;
		iifname "eth0" tcp dport 8080 counter packets 0 bytes 0 dnat ip to 10.90.0.2:8001
	}
}
```

The service doesn't restart: the script leaves the existing networks as they are.

### Connect from the other machine

```console
$> curl -sS http://10.20.0.10:8080/
answer of web1
```

### See the translation

On the node, the counter of the rule is now 1. The kernel shows the two halves of the connection:

```console
$> sudo grep dport=8080 /proc/net/nf_conntrack
ipv4     2 tcp      6 119 TIME_WAIT src=10.20.0.200 dst=10.20.0.10 sport=36856 dport=8080 src=10.90.0.2 dst=10.20.0.200 sport=8001 dport=36856 [ASSURED] mark=0 zone=0 use=2
```

| Part | Meaning |
| --- | --- |
| `src=10.20.0.200 dst=10.20.0.10 … dport=8080` | The request of the client, to the node |
| `src=10.90.0.2 dst=10.20.0.200 sport=8001` | The answer, from the workspace. The node replaces its source with 10.20.0.10, port 8080. |

The source of the request doesn't change, so the last line in the log of the service has the real address of the client:

```console
$> sudo pawaanpuctl ps
ID                        WORKSPACE                NAME  STATE    EXIT  STARTED
exe-feaa357df523457b4cfe  ws-4012db45a9b5a37a2fc8        running  0     2026-12-30 14:00:44
$> sudo pawaanpuctl logs --no-follow exe-feaa357df523457b4cfe
127.0.0.1 - - [30/Dec/2026 14:00:44] "GET / HTTP/1.1" 200 -
10.90.0.1 - - [30/Dec/2026 14:00:45] "GET / HTTP/1.1" 200 -
10.20.0.200 - - [30/Dec/2026 14:00:45] "GET / HTTP/1.1" 200 -
```

The first two lines are the requests of the other workspace and of the node in scenario 3.

### Check what remains closed

From the other machine, only the port 8080 answers. A direct connection to the workspace is dropped, also if the machine has a route to 10.90.0.0/24:

```console
$> curl -sS http://10.20.0.10:8001/
curl: (7) Failed to connect to 10.20.0.10 port 8001 after 0 ms: Could not connect to server
$> curl -sS -m 3 http://10.90.0.2:8001/
curl: (28) Connection timed out after 3002 milliseconds
```

- **From the node itself** the port 8080 doesn't answer, because the rule concerns what arrives from `eth0`. Use `http://10.90.0.2:8001/`.
- **To permit only some clients**, add their addresses to the `dnat` rule: `ip saddr 10.20.0.0/24` before `tcp dport 8080`.
- **To stop publishing**, remove the two parts and run `sudo pawaanpu-net`.
- **The service ends** with its command or its workspace. The rule remains, and the clients get an error.

### Distribute the requests

{{< modules "One connection for each workspace, in turn" >}}
columns: 3
nodes:
  - {id: c, title: Other machines, detail: ["10.20.0.10:8080"], at: [1, 1]}
  - {id: nat, title: Node, detail: [dnat with numgen, One in turn], at: [2, 1], main: true}
  - {id: w1, title: Workspace web1, detail: ["10.90.0.2:8001"], at: [3, 1]}
  - {id: w2, title: Workspace web2, detail: ["10.90.0.2:8002"], at: [3, 2]}
edges:
  - {from: c, to: nat}
  - {from: nat, to: w1}
  - {from: nat, to: w2}
{{< /modules >}}

Start a second workspace, with its service on another port:

```console
$> web2=$(sudo pawaanpuctl workspace create --isolation ai web2)
$> sudo pawaanpuctl run $web2 -- sh -c "echo 'answer of web2' > index.html"
$> sudo pawaanpuctl run -d $web2 -- python3 -m http.server 8002
```

Replace the `dnat` rule and run `sudo pawaanpu-net`:

```text
		iifname $uplink tcp dport 8080 counter dnat ip to numgen inc mod 2 map { 0 : 10.90.0.2 . 8001, 1 : 10.90.0.2 . 8002 }
```

The connections alternate between the two:

```console
$> curl -sS http://10.20.0.10:8080/
answer of web1
$> curl -sS http://10.20.0.10:8080/
answer of web2
$> curl -sS http://10.20.0.10:8080/
answer of web1
```

The translations show the two destinations, `sport=8001` and `sport=8002`:

```console
$> sudo grep dport=8080 /proc/net/nf_conntrack
ipv4     2 tcp      6 119 TIME_WAIT src=10.20.0.200 dst=10.20.0.10 sport=36870 dport=8080 src=10.90.0.2 dst=10.20.0.200 sport=8001 dport=36870 [ASSURED] mark=0 zone=0 use=2
ipv4     2 tcp      6 119 TIME_WAIT src=10.20.0.200 dst=10.20.0.10 sport=36874 dport=8080 src=10.90.0.2 dst=10.20.0.200 sport=8002 dport=36874 [ASSURED] mark=0 zone=0 use=2
```

This is enough for tests. The rule doesn't check if a service works, and Pawaanpu doesn't restart a command that ends. For a stable service, put a load balancer such as HAProxy in front and start the commands from a supervisor.

### Complete files of scenario 4

On GitHub: [`config.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/4-publish/config.yml), [`pawaanpu-net`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/4-publish/pawaanpu-net), [`pawaanpu-net.nft`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/4-publish/pawaanpu-net.nft).

These files contain the network `ai` and the port 8080 published. For two workspaces, replace the `dnat` rule with that of [the distribution](#distribute-the-requests).

{{< details summary="/etc/mottainai-pawaanpu/config.yml" >}}
```yaml
# /etc/mottainai-pawaanpu/config.yml
agent:
  name: build1
transports:
  vsock:
    enabled: false
  # Local socket of pawaanpuctl. Each transport has its own section access.
  unix:
    enabled: true
    access:
      isolation_allowed: [ai]
execution:
  user: mottainai-pawaanpu
isolation_profiles:
  ai:
    network: "netns:ai"
# Create the networks before the clients are accepted, remove them at the end.
hooks:
  start:
    - path: /usr/local/sbin/pawaanpu-net
  stop:
    - path: /usr/local/sbin/pawaanpu-net
```
{{< /details >}}

{{< details summary="/usr/local/sbin/pawaanpu-net" >}}
```sh
#!/bin/sh
# Networks of the Pawaanpu workspaces: pawaanpu-net [start|stop]
set -e
networks="ai"
# IDs of the workspaces, that can use ping: see execution.isolation_uid_start.
ping="1900000000 1967174399"

if [ "${1:-start}" = stop ]; then
	for n in $networks; do
		[ ! -e "/run/netns/$n" ] || ip netns del "$n"
	done
	nft 'table inet pawaanpu; delete table inet pawaanpu'
	exit 0
fi

# ready <name>: the route is the last step, so without it the creation was
# interrupted and the network is created again.
ready() {
	[ -e "/run/netns/$1" ] || return 1
	[ -z "$(nsenter --net="/run/netns/$1" ip route show default)" ] || return 0
	ip netns del "$1"
	return 1
}

# network <name> <prefix>: <prefix>.1 is the node, <prefix>.2 the workspaces.
network() {
	if ready "$1"; then return 0; fi
	ip link del "$1-host" 2>/dev/null || true
	ip netns add "$1"
	ip link add "$1-host" type veth peer name "$1-guest" netns "$1"
	ip addr add "$2.1/24" dev "$1-host"
	ip link set "$1-host" up
	inside="nsenter --net=/run/netns/$1"
	$inside ip addr add "$2.2/24" dev "$1-guest"
	$inside ip link set lo up
	$inside ip link set "$1-guest" up
	$inside ip route add default via "$2.1"
}

# The rules before the networks: without them nothing is created.
nft -f /etc/pawaanpu-net.nft

network ai 10.90.0

sysctl -q -w net.ipv4.ip_forward=1
for n in $networks; do
	nsenter --net="/run/netns/$n" sysctl -q -w "net.ipv4.ping_group_range=$ping" ||
		echo "network $n: ping isn't available" >&2
done

# With the hooks of mottainai-pawaanpu: all the networks of its profiles.
for n in ${PAWAANPU_NETWORKS:-}; do
	[ -e "/run/netns/$n" ] || { echo "network $n of $PAWAANPU_CONFIG isn't defined in $0" >&2; exit 1; }
done
```
{{< /details >}}

{{< details summary="/etc/pawaanpu-net.nft" >}}
```text
define uplink   = "eth0"
define dns      = 10.20.0.53
define internal = { 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16 }

table inet pawaanpu
delete table inet pawaanpu

table inet pawaanpu {
	# From the workspaces to the node itself: nothing.
	chain input {
		type filter hook input priority filter; policy accept;
		iifname "ai-host" ct state established,related accept
		iifname "ai-host" counter reject
	}

	# From the workspaces to the other machines.
	chain forward {
		type filter hook forward priority filter; policy accept;
		iifname "ai-host" ct state established,related accept
		oifname "ai-host" ct state established,related accept

		iifname "ai-host" ip daddr $dns meta l4proto { tcp, udp } th dport 53 accept
		iifname "ai-host" oifname $uplink ip daddr != $internal counter accept

		iifname $uplink oifname "ai-host" ct status dnat accept
		iifname "ai-host" counter reject
		oifname "ai-host" counter drop
	}

	# The port 8080 of the node is a service of the workspaces.
	chain prerouting {
		type nat hook prerouting priority dstnat; policy accept;
		iifname $uplink tcp dport 8080 counter dnat ip to 10.90.0.2:8001
	}

	# The other machines see an address of the node.
	chain postrouting {
		type nat hook postrouting priority srcnat; policy accept;
		oifname $uplink ip saddr 10.90.0.0/24 counter masquerade
	}
}
```
{{< /details >}}

## Scenario 5: Use a WireGuard VPN

The commands must reach a remote office, or leave from its address. The only interface of this network is the tunnel, so **if the VPN is down nothing leaves**: no other route exists.

{{< modules "Scenario 5: the tunnel is the only way out" >}}
columns: 3
zones:
  - {title: Node, at: [1, 1, 2, 1]}
nodes:
  - {id: ws, title: Workspace, detail: [Network office, Only wg-office], at: [1, 1]}
  - {id: wg, title: WireGuard, detail: ["Encrypts, without NAT", Leaves from eth0], at: [2, 1], main: true}
  - {id: srv, title: VPN server, detail: [198.51.100.7, NAT for the Internet], at: [3, 1]}
  - {id: www, title: www.example.org, detail: [Sees 198.51.100.7], at: [2, 2]}
  - {id: off, title: intranet.office, detail: [Sees 10.80.0.2], at: [3, 2]}
edges:
  - {from: ws, to: wg}
  - {from: wg, to: srv}
  - {from: srv, to: www}
  - {from: srv, to: off}
{{< /modules >}}

This works because a WireGuard interface remembers where it was created. The node creates `wg-office` and moves it to the network of the workspaces, but the encrypted traffic continues to leave from `eth0`.

| Address | Who |
| --- | --- |
| `198.51.100.7` | The VPN server, on the Internet |
| `10.80.0.1`, `10.80.0.2` | The two ends of the tunnel: server and workspaces |
| `10.30.0.0/24` | The office: `10.30.0.53` is its DNS server, `10.30.0.15` is `intranet.office` |

You need `wireguard-tools` on both machines.

### Create the keys

Do it on both machines. Each one keeps its private key and gives the public one, printed by the second command, to the other. On the node:

```console
$> sudo sh -c "umask 077; wg genkey > /etc/wireguard/pawaanpu-office.key"
$> sudo sh -c "wg pubkey < /etc/wireguard/pawaanpu-office.key"
8WM67/csmhbG5wBPYtt5e+ptllFVUFWViGR3Tj2RVA0=
```

On the server:

```console
$> sudo sh -c "umask 077; wg genkey > /etc/wireguard/wg0.key"
$> sudo sh -c "wg pubkey < /etc/wireguard/wg0.key"
/Fs5hvSWC0Hsx5Wdi4iPaqB927c78t1CUtqOcDjnM34=
```

### Configure the server

If you already have a WireGuard server, add only the section `[Peer]`. Otherwise write `/etc/wireguard/wg0.conf` with mode `0600`:

```ini
[Interface]
Address = 10.80.0.1/24
ListenPort = 51820
PrivateKey = <content of wg0.key>
PostUp = sysctl -w net.ipv4.ip_forward=1
PostUp = nft -f /etc/wireguard/office.nft
PostDown = nft delete table inet wg_office

[Peer]
PublicKey = <public key of the node>
AllowedIPs = 10.80.0.2/32
```

The NAT for the Internet is here, not on the node. These are the rules of `/etc/wireguard/office.nft`, where `eth0` is the interface towards the Internet:

```text
table inet wg_office
delete table inet wg_office

table inet wg_office {
	chain forward {
		type filter hook forward priority filter; policy accept;
		oifname "wg0" ct state established,related accept
		oifname "wg0" counter reject
	}
	chain postrouting {
		type nat hook postrouting priority srcnat; policy accept;
		oifname "eth0" ip saddr 10.80.0.0/24 counter masquerade
	}
}
```

- **`forward`** prevents the office and the Internet from opening connections to the workspaces.
- **`postrouting`** is the same masquerade as in scenario 1, applied by the server.

Start it, and permit the UDP port 51820 in the firewall of the server:

```console
$> sudo wg-quick up wg0
```

The machines of the office must send the answers for `10.80.0.0/24` to this server. If it isn't their gateway, add a route there.

### Configure the node

Write `/etc/wireguard/pawaanpu-office.conf` with mode `0600`. This is the format of `wg`, so it can't contain the options `Address` and `DNS` of `wg-quick`:

```ini
[Interface]
PrivateKey = <content of pawaanpu-office.key>

[Peer]
PublicKey = <public key of the server>
Endpoint = 198.51.100.7:51820
AllowedIPs = 0.0.0.0/0
PersistentKeepalive = 25
```

`AllowedIPs` lists what can pass through the tunnel. Use `10.30.0.0/24`, for example, to reach only the office.

Add this function to `/usr/local/sbin/pawaanpu-net`, after `network`:

```sh
# vpn <name> <address>: the only interface is the tunnel.
vpn() {
	if ready "$1"; then return 0; fi
	ip link del "wg-$1" 2>/dev/null || true
	ip link add "wg-$1" type wireguard
	wg setconf "wg-$1" "/etc/wireguard/pawaanpu-$1.conf"
	ip netns add "$1"
	ip link set "wg-$1" netns "$1"
	inside="nsenter --net=/run/netns/$1"
	$inside ip addr add "$2" dev "wg-$1"
	$inside ip link set lo up
	$inside ip link set "wg-$1" up
	$inside ip route add default dev "wg-$1"
}
```

Then call it after the line `network build 10.91.0`:

```sh
vpn office 10.80.0.2/32
```

Also add `office` to the variable `networks` at the beginning, used by `stop`.

Use the DNS server of the office, reachable only through the tunnel, and create the network:

```console
$> sudo mkdir -p /etc/netns/office
$> echo "nameserver 10.30.0.53" | sudo tee /etc/netns/office/resolv.conf
$> sudo pawaanpu-net
```

Add the profile to `config.yml`, with `office` in `isolation_allowed` too, and restart the daemon:

```yaml
isolation_profiles:
  office:
    network: "netns:office"
```

### Check the workspace

The tunnel is its only interface, and the default route passes through it:

```console
$> office=$(sudo pawaanpuctl workspace create --isolation office)
$> sudo pawaanpuctl run $office -- ip -br addr
lo               UNKNOWN        127.0.0.1/8 ::1/128 
wg-office        UNKNOWN        10.80.0.2/32 
$> sudo pawaanpuctl run $office -- ip route
default dev wg-office scope link 
$> sudo pawaanpuctl run $office -- cat /etc/resolv.conf
nameserver 10.30.0.53
```

### Ping through the tunnel

```console
$> sudo pawaanpuctl run $office -- ping -c 3 www.example.org
PING www.example.org (203.0.113.80) 56(84) bytes of data.
64 bytes from 203.0.113.80: icmp_seq=1 ttl=63 time=0.194 ms
64 bytes from 203.0.113.80: icmp_seq=2 ttl=63 time=0.383 ms
64 bytes from 203.0.113.80: icmp_seq=3 ttl=63 time=0.293 ms

--- www.example.org ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2062ms
rtt min/avg/max/mdev = 0.194/0.290/0.383/0.077 ms
$> sudo pawaanpuctl run $office -- ping -c 1 intranet.office
PING intranet.office (10.30.0.15) 56(84) bytes of data.
64 bytes from 10.30.0.15: icmp_seq=1 ttl=64 time=0.231 ms

--- intranet.office ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.231/0.231/0.231/0.000 ms
```

### See who does the NAT

On the **node** there's no trace of the ping. It sees only the encrypted connection to the server:

```console
$> sudo grep icmp /proc/net/nf_conntrack
$> sudo grep 51820 /proc/net/nf_conntrack
ipv4     2 udp      17 119 src=10.20.0.10 dst=198.51.100.7 sport=42134 dport=51820 src=198.51.100.7 dst=10.20.0.10 sport=51820 dport=42134 [ASSURED] mark=0 zone=0 use=2
```

On the **server** the ping comes out of the tunnel and gets its address. The answer arrives at 198.51.100.7:

```console
$> sudo grep icmp /proc/net/nf_conntrack
ipv4     2 icmp     1 29 src=10.80.0.2 dst=203.0.113.80 type=8 code=0 id=21 src=203.0.113.80 dst=198.51.100.7 type=0 code=0 id=21 mark=0 zone=0 use=2
```

The sites confirm it. The Internet sees the server, the office sees the workspace, because the masquerade doesn't apply there:

```console
$> sudo pawaanpuctl run $office -- curl -sS http://www.example.org/
www.example.org: request from 198.51.100.7
$> sudo pawaanpuctl run $office -- curl -sS http://intranet.office/
intranet.office: request from 10.80.0.2
```

### Check the tunnel

The interface isn't on the node anymore. Look for it in its network:

```console
$> sudo nsenter --net=/run/netns/office wg show
interface: wg-office
  public key: 8WM67/csmhbG5wBPYtt5e+ptllFVUFWViGR3Tj2RVA0=
  private key: (hidden)
  listening port: 42134

peer: /Fs5hvSWC0Hsx5Wdi4iPaqB927c78t1CUtqOcDjnM34=
  endpoint: 198.51.100.7:51820
  allowed ips: 0.0.0.0/0
  latest handshake: 9 seconds ago
  transfer: 908 B received, 980 B sent
  persistent keepalive: every 25 seconds
```

The commands use the tunnel but can't read its keys:

```console
$> sudo pawaanpuctl run $office -- wg show
Unable to access interface wg-office: Operation not permitted
$> sudo pawaanpuctl run $office -- cat /etc/wireguard/pawaanpu-office.conf
cat: /etc/wireguard/pawaanpu-office.conf: Permission denied
```

### Check that nothing leaves without the VPN

Stop the tunnel on the server with `sudo wg-quick down wg0`, then repeat the ping:

```console
$> sudo pawaanpuctl run $office -- ping -c 2 -W 2 203.0.113.80
PING 203.0.113.80 (203.0.113.80) 56(84) bytes of data.

--- 203.0.113.80 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1021ms
```

The node can still reach that site, but the workspace doesn't use its path. After `sudo wg-quick up wg0` the tunnel works again without a restart on the node. In this test it took 13 seconds.

The rules of `/etc/pawaanpu-net.nft` don't apply to this network, because its traffic doesn't pass through the node in clear. Filter it on the VPN server.

### Complete files of scenario 5

On GitHub: [`config.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/5-wireguard/config.yml), [`office.nft`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/5-wireguard/office.nft), [`pawaanpu-net`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/5-wireguard/pawaanpu-net), [`pawaanpu-office.conf`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/5-wireguard/pawaanpu-office.conf), [`wg0.conf`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/5-wireguard/wg0.conf).

These files contain the network `office`. The node needs no firewall rules: those of this scenario are on the VPN server.

{{< details summary="/etc/mottainai-pawaanpu/config.yml" >}}
```yaml
# /etc/mottainai-pawaanpu/config.yml
agent:
  name: build1
transports:
  vsock:
    enabled: false
  # Local socket of pawaanpuctl. Each transport has its own section access.
  unix:
    enabled: true
    access:
      isolation_allowed: [office]
execution:
  user: mottainai-pawaanpu
isolation_profiles:
  office:
    network: "netns:office"
# Create the networks before the clients are accepted, remove them at the end.
hooks:
  start:
    - path: /usr/local/sbin/pawaanpu-net
  stop:
    - path: /usr/local/sbin/pawaanpu-net
```
{{< /details >}}

{{< details summary="/usr/local/sbin/pawaanpu-net" >}}
```sh
#!/bin/sh
# Networks of the Pawaanpu workspaces: pawaanpu-net [start|stop]
set -e
networks="office"
# IDs of the workspaces, that can use ping: see execution.isolation_uid_start.
ping="1900000000 1967174399"

if [ "${1:-start}" = stop ]; then
	for n in $networks; do
		[ ! -e "/run/netns/$n" ] || ip netns del "$n"
	done
	exit 0
fi

# ready <name>: the route is the last step, so without it the creation was
# interrupted and the network is created again.
ready() {
	[ -e "/run/netns/$1" ] || return 1
	[ -z "$(nsenter --net="/run/netns/$1" ip route show default)" ] || return 0
	ip netns del "$1"
	return 1
}

# vpn <name> <address>: the only interface is the tunnel.
vpn() {
	if ready "$1"; then return 0; fi
	ip link del "wg-$1" 2>/dev/null || true
	ip link add "wg-$1" type wireguard
	wg setconf "wg-$1" "/etc/wireguard/pawaanpu-$1.conf"
	ip netns add "$1"
	ip link set "wg-$1" netns "$1"
	inside="nsenter --net=/run/netns/$1"
	$inside ip addr add "$2" dev "wg-$1"
	$inside ip link set lo up
	$inside ip link set "wg-$1" up
	$inside ip route add default dev "wg-$1"
}

vpn office 10.80.0.2/32

for n in $networks; do
	nsenter --net="/run/netns/$n" sysctl -q -w "net.ipv4.ping_group_range=$ping" ||
		echo "network $n: ping isn't available" >&2
done

# With the hooks of mottainai-pawaanpu: all the networks of its profiles.
for n in ${PAWAANPU_NETWORKS:-}; do
	[ -e "/run/netns/$n" ] || { echo "network $n of $PAWAANPU_CONFIG isn't defined in $0" >&2; exit 1; }
done
```
{{< /details >}}

{{< details summary="/etc/wireguard/pawaanpu-office.conf (mode 0600)" >}}
```ini
[Interface]
PrivateKey = <content of pawaanpu-office.key>

[Peer]
PublicKey = <public key of the server>
Endpoint = 198.51.100.7:51820
AllowedIPs = 0.0.0.0/0
PersistentKeepalive = 25
```
{{< /details >}}

{{< details summary="/etc/wireguard/wg0.conf (VPN server, mode 0600)" >}}
```ini
[Interface]
Address = 10.80.0.1/24
ListenPort = 51820
PrivateKey = <content of wg0.key>
PostUp = sysctl -w net.ipv4.ip_forward=1
PostUp = nft -f /etc/wireguard/office.nft
PostDown = nft delete table inet wg_office

[Peer]
PublicKey = <public key of the node>
AllowedIPs = 10.80.0.2/32
```
{{< /details >}}

{{< details summary="/etc/wireguard/office.nft (VPN server)" >}}
```text
table inet wg_office

[Peer]
PublicKey = <public key of the node>
AllowedIPs = 10.80.0.2/32
```
{{< /details >}}

## Scenario 6: Two customers with the same addresses

A node runs the workspaces of two customers, `red` and `blue`. Each one has its own network, reached with a VLAN, and the two networks use **the same addresses**: `10.30.0.15` is the intranet of both. With one routing table the node could reach only one of them.

A **VRF** is an additional routing table with its own interfaces. The node gets one for each customer, so the same address leads to two different places.

{{< modules "Scenario 6: one routing table for each customer" >}}
columns: 4
zones:
  - {title: Node, at: [1, 1, 3, 2]}
nodes:
  - {id: r, title: Network red, detail: [10.90.0.2, Its workspaces], at: [1, 1]}
  - {id: vr, title: vrf-red, detail: [Table 101], at: [2, 1], main: true}
  - {id: ur, title: red-up, detail: [VLAN 101 and NAT, 10.101.0.10], at: [3, 1]}
  - {id: ir, title: Intranet of red, detail: [10.30.0.15], at: [4, 1]}
  - {id: b, title: Network blue, detail: [10.90.0.2, Its workspaces], at: [1, 2]}
  - {id: vb, title: vrf-blue, detail: [Table 102], at: [2, 2], main: true}
  - {id: ub, title: blue-up, detail: [VLAN 102 and NAT, 10.102.0.10], at: [3, 2]}
  - {id: ib, title: Intranet of blue, detail: [10.30.0.15], at: [4, 2]}
edges:
  - {from: r, to: vr}
  - {from: vr, to: ur}
  - {from: ur, to: ir}
  - {from: b, to: vb}
  - {from: vb, to: ub}
  - {from: ub, to: ib}
{{< /modules >}}

A VRF doesn't replace the network namespaces. They separate the **workspaces**, the VRFs separate the **routes of the node**. Pawaanpu sees only the namespaces, as in the other scenarios.

| | `red` | `blue` |
| --- | --- | --- |
| Workspaces | `10.90.0.2` | `10.90.0.2` |
| VLAN and routing table | 101 | 102 |
| Address of the node on the VLAN | `10.101.0.10` | `10.102.0.10` |
| Gateway | `10.101.0.1` | `10.102.0.1` |
| DNS server, in the network of the customer | `10.30.0.53` | `10.30.0.53` |

The kernel needs the modules `vrf` and `8021q`. In a container, load them on the host. The two VLANs must also arrive at the port of the switch where `eth0` is connected.

### Install the files

This scenario is independent from the previous steps. Replace the VLANs and the addresses in the last part of `pawaanpu-net`, then:

```console
$> cd integrations/examples/network/6-vrf
$> sudo install -m 0755 pawaanpu-net /usr/local/sbin/
$> sudo install -m 0644 pawaanpu-net.nft /etc/
$> sudo install -m 0600 config.yml /etc/mottainai-pawaanpu/
$> sudo mkdir -p /etc/netns/red /etc/netns/blue
$> echo "nameserver 10.30.0.53" | sudo tee /etc/netns/red/resolv.conf /etc/netns/blue/resolv.conf
$> sudo mottainai-pawaanpu print
$> sudo systemctl restart mottainai-pawaanpu
```

For each customer, the script does four things:

1. It creates the VRF, with a route `unreachable` as a last resort. If the gateway is missing the traffic is refused, and never continues with the routes of the node.
2. It creates the VLAN, puts it in the VRF and adds the gateway to its table.
3. It creates the namespace of the workspaces. The end of the cable on the node is in the VRF too.
4. It permits `ping`, as in the other scenarios.

### Look at the routing tables

```console
$> ip vrf show
Name              Table
-----------------------
vrf-red            101
vrf-blue           102
$> ip route show vrf vrf-red
default via 10.101.0.1 dev red-up 
unreachable default metric 4278198272 
10.90.0.0/24 dev red-host proto kernel scope link src 10.90.0.1 
10.101.0.0/24 dev red-up proto kernel scope link src 10.101.0.10 
```

The same address has a different way out for the node and for each customer:

```console
$> ip route get 10.30.0.15
10.30.0.15 via 10.20.0.1 dev eth0 src 10.20.0.10 uid 0 
    cache 
$> ip route get 10.30.0.15 vrf vrf-red
10.30.0.15 via 10.101.0.1 dev red-up table 101 src 10.101.0.10 uid 0 
    cache 
```

### Connect both customers

```console
$> red=$(sudo pawaanpuctl workspace create --isolation red)
$> blue=$(sudo pawaanpuctl workspace create --isolation blue)
$> sudo pawaanpuctl run $red -- curl -sS http://intranet.lan/
Intranet of red, request from 10.101.0.10:47892
$> sudo pawaanpuctl run $blue -- curl -sS http://intranet.lan/
Intranet of blue, request from 10.102.0.10:47904
```

Same name, same address, two different servers. Each one sees the address of the node on its own VLAN.

### See the translation

Use also the same source port, so that the two connections have nothing different:

```console
$> sudo pawaanpuctl run $red -- curl -sS --local-port 5000 http://intranet.lan/
Intranet of red, request from 10.101.0.10:5000
$> sudo pawaanpuctl run $blue -- curl -sS --local-port 5000 http://intranet.lan/
Intranet of blue, request from 10.102.0.10:5000
$> sudo grep sport=5000 /proc/net/nf_conntrack
ipv4     2 tcp      6 119 TIME_WAIT src=10.90.0.2 dst=10.30.0.15 sport=5000 dport=80 src=10.30.0.15 dst=10.102.0.10 sport=80 dport=5000 [ASSURED] mark=0 zone=102 use=2
ipv4     2 tcp      6 119 TIME_WAIT src=10.90.0.2 dst=10.30.0.15 sport=5000 dport=80 src=10.30.0.15 dst=10.101.0.10 sport=80 dport=5000 [ASSURED] mark=0 zone=101 use=2
```

The first half of the two lines is identical: only `zone` distinguishes them. The kernel remembers the connections in one list, also with the VRFs, and the chain `zones` of the firewall divides it by customer. Without it, two connections open together with the same addresses and ports had only one line in our test.

### Check what is refused

From `red`, neither the node nor the VLAN of `blue` answer:

```console
$> sudo pawaanpuctl run $red -- curl -sS http://10.20.0.10:8081/
curl: (7) Failed to connect to 10.20.0.10 port 8081 after 0 ms: Could not connect to server
$> sudo pawaanpuctl run $red -- curl -sS http://10.102.0.1/
curl: (7) Failed to connect to 10.102.0.1 port 80 after 0 ms: Could not connect to server
```

`10.102.0.1` isn't in the table of `red`, so the request goes to the gateway of `red`, which doesn't know it. The machines on the VLANs can't open connections to the workspaces or to the node either.

### Turn off a VLAN

```console
$> sudo ip link set red-up down
$> sudo pawaanpuctl run $red -- curl -sS http://10.30.0.15/
curl: (7) Failed to connect to 10.30.0.15 port 80 after 0 ms: Could not connect to server
$> sudo pawaanpuctl run $blue -- curl -sS http://10.30.0.15/
Intranet of blue, request from 10.102.0.10:47934
```

`red` stops and `blue` continues. The traffic of `red` doesn't leave from `eth0`, even if the node has a route for that address. The kernel also deletes the gateway from the table. When the VLAN is active again, run the script to restore it:

```console
$> sudo ip link set red-up up
$> sudo pawaanpu-net
$> sudo pawaanpuctl run $red -- curl -sS http://10.30.0.15/
Intranet of red, request from 10.101.0.10:44084
```

### Use a VRF from the node

The normal commands of the node don't see the networks of the customers. To check a workspace from outside, name the VRF:

```console
$> ping -c 1 -I vrf-red 10.90.0.2
64 bytes from 10.90.0.2: icmp_seq=1 ttl=64 time=0.058 ms
```

`ip vrf exec` runs any program in a VRF. We tried it with this script in a virtual machine with Alpine Linux:

```console
$> sudo ip vrf exec vrf-red nc -w 3 10.30.0.15 80
Intranet of red
$> sudo ip vrf exec vrf-blue nc -w 3 10.30.0.15 80
Intranet of blue
```

In an unprivileged container it fails with `Failed to load BPF prog: 'Operation not permitted'`, because the kernel reserves that operation to the administrator of the host. The scenario doesn't need it: only `ping -I` and the options of the programs, such as `curl --interface vrf-red`.

### Add a customer

1. In `pawaanpu-net`, add the name to `networks` and a line `customer` with a new VLAN.
2. In `pawaanpu-net.nft`, add its interfaces to each list and copy the lines with `red-up`.
3. In `config.yml`, add the profile and its name in `isolation_allowed`.

Names have at most 9 characters, because the kernel limits those of the interfaces to 15.

### Complete files of scenario 6

On GitHub: [`config.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/6-vrf/config.yml), [`pawaanpu-net`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/6-vrf/pawaanpu-net), [`pawaanpu-net.nft`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/6-vrf/pawaanpu-net.nft).

These files contain the networks `red` and `blue`.

{{< details summary="/etc/mottainai-pawaanpu/config.yml" >}}
```yaml
# /etc/mottainai-pawaanpu/config.yml
agent:
  name: build1
transports:
  vsock:
    enabled: false
  # Local socket of pawaanpuctl. Each transport has its own section access.
  unix:
    enabled: true
    access:
      isolation_allowed: [red, blue]
execution:
  user: mottainai-pawaanpu
isolation_profiles:
  red:
    network: "netns:red"
  blue:
    network: "netns:blue"
# Create the networks before the clients are accepted, remove them at the end.
hooks:
  start:
    - path: /usr/local/sbin/pawaanpu-net
  stop:
    - path: /usr/local/sbin/pawaanpu-net
```
{{< /details >}}

{{< details summary="/usr/local/sbin/pawaanpu-net" >}}
```sh
#!/bin/sh
# Networks of the Pawaanpu workspaces: pawaanpu-net [start|stop]
# Each customer has a VRF: its own routing table and its own VLAN.
set -e
networks="red blue"
uplink=eth0
# IDs of the workspaces, that can use ping: see execution.isolation_uid_start.
ping="1900000000 1967174399"

exists() { ip link show dev "$1" >/dev/null 2>&1; }

# remove <name>: the namespace deletes also the cable of the workspaces.
remove() {
	[ ! -e "/run/netns/$1" ] || ip netns del "$1"
	# The route "unreachable" would remain in the table without the VRF.
	if exists "vrf-$1"; then ip route flush vrf "vrf-$1"; fi
	for i in "$1-host" "$1-up" "vrf-$1"; do
		if exists "$i"; then ip link del "$i"; fi
	done
}

if [ "${1:-start}" = stop ]; then
	for n in $networks; do remove "$n"; done
	nft 'table inet pawaanpu; delete table inet pawaanpu'
	exit 0
fi

# ready <name>: the route is the last step, so without it the creation was
# interrupted and the network is created again.
ready() {
	[ -e "/run/netns/$1" ] && exists "vrf-$1" && exists "$1-up" &&
		[ -n "$(nsenter --net="/run/netns/$1" ip route show default)" ]
}

# customer <name> <VLAN and routing table> <address on the VLAN> <gateway>
customer() {
	if ready "$1"; then
		# The kernel deletes this route if the VLAN goes down.
		ip route replace default via "$4" vrf "vrf-$1"
		return 0
	fi
	remove "$1"

	# The routing table. Without the gateway the traffic is refused: it never
	# continues with the routes of the node.
	ip link add "vrf-$1" type vrf table "$2"
	ip link set "vrf-$1" up
	ip route add unreachable default metric 4278198272 vrf "vrf-$1"

	# The way out: the VLAN of the customer.
	ip link add link "$uplink" name "$1-up" type vlan id "$2"
	ip link set "$1-up" master "vrf-$1"
	ip addr add "$3" dev "$1-up"
	ip link set "$1-up" up
	ip route add default via "$4" vrf "vrf-$1"

	# The workspaces: the addresses are the same for all the customers.
	ip netns add "$1"
	ip link add "$1-host" type veth peer name "$1-guest" netns "$1"
	ip link set "$1-host" master "vrf-$1"
	ip addr add 10.90.0.1/24 dev "$1-host"
	ip link set "$1-host" up
	inside="nsenter --net=/run/netns/$1"
	$inside ip addr add 10.90.0.2/24 dev "$1-guest"
	$inside ip link set lo up
	$inside ip link set "$1-guest" up
	$inside ip route add default via 10.90.0.1
}

# The rules before the networks: without them nothing is created.
nft -f /etc/pawaanpu-net.nft

customer red 101 10.101.0.10/24 10.101.0.1
customer blue 102 10.102.0.10/24 10.102.0.1

sysctl -q -w net.ipv4.ip_forward=1
for n in $networks; do
	nsenter --net="/run/netns/$n" sysctl -q -w "net.ipv4.ping_group_range=$ping" ||
		echo "network $n: ping isn't available" >&2
done

# With the hooks of mottainai-pawaanpu: all the networks of its profiles.
for n in ${PAWAANPU_NETWORKS:-}; do
	[ -e "/run/netns/$n" ] || { echo "network $n of $PAWAANPU_CONFIG isn't defined in $0" >&2; exit 1; }
done
```
{{< /details >}}

{{< details summary="/etc/pawaanpu-net.nft" >}}
```text
define workspaces = 10.90.0.0/24

table inet pawaanpu
delete table inet pawaanpu

table inet pawaanpu {
	# The customers have the same addresses: each one has its own list of
	# connections, that is a zone.
	chain zones {
		type filter hook prerouting priority raw; policy accept;
		iifname { "red-host", "red-up", "vrf-red" } ct zone set 101
		iifname { "blue-host", "blue-up", "vrf-blue" } ct zone set 102
	}
	chain zones_node {
		type filter hook output priority raw; policy accept;
		oifname { "red-host", "red-up", "vrf-red" } ct zone set 101
		oifname { "blue-host", "blue-up", "vrf-blue" } ct zone set 102
	}

	# From the workspaces and from the VLANs to the node itself: nothing.
	chain input {
		type filter hook input priority filter; policy accept;
		iifname { "vrf-red", "vrf-blue" } ct state established,related accept
		iifname { "vrf-red", "vrf-blue" } counter reject
	}

	# After the routing, the traffic of a VRF has the VRF as incoming interface.
	chain forward {
		type filter hook forward priority filter; policy accept;
		iifname { "vrf-red", "vrf-blue" } ct state established,related accept
		iifname "vrf-red" oifname "red-up" ip saddr $workspaces counter accept
		iifname "vrf-blue" oifname "blue-up" ip saddr $workspaces counter accept

		iifname { "vrf-red", "vrf-blue" } counter reject
		oifname { "red-host", "red-up", "blue-host", "blue-up" } counter drop
	}

	# Each customer sees the address of the node on its VLAN.
	chain postrouting {
		type nat hook postrouting priority srcnat; policy accept;
		oifname "red-up" ip saddr $workspaces counter masquerade
		oifname "blue-up" ip saddr $workspaces counter masquerade
	}
}
```
{{< /details >}}

## 5. Create the networks at boot

Namespaces and rules disappear with a restart of the node. The daemon can create them itself, with a [hook](../setup.md#run-scripts-at-start-and-stop). Add this to `/etc/mottainai-pawaanpu/config.yml`:

```yaml
hooks:
  start:
    - path: /usr/local/sbin/pawaanpu-net
  stop:
    - path: /usr/local/sbin/pawaanpu-net
```

At each start, the daemon runs the script before it accepts clients. The log shows the result:

```json
{"action":"start","duration":"151ms","hook":"/usr/local/sbin/pawaanpu-net","level":"info","msg":"hook executed","time":"2026-12-30T13:46:01Z"}
```

If the script fails, the daemon doesn't start and the init system tries again. With a mistake in the rules, no network exists and no command runs without a filter. The script also uses the variable `PAWAANPU_NETWORKS` to check that no network of the profiles is missing:

```json
{"action":"start","duration":"168ms","error":"exit status 1","hook":"/usr/local/sbin/pawaanpu-net","level":"error","msg":"hook failed","output":"network missing of /etc/mottainai-pawaanpu/config.yml isn't defined in /usr/local/sbin/pawaanpu-net","time":"2026-12-30T13:46:03Z"}
```

`stop` is optional. Leave it out to keep the networks when the daemon stops.

### Alternative: a separate service

Use a service instead of the hooks when other programs need the networks too, or when you want to create them without restarting Pawaanpu. Choose one method, not both.

With systemd, write `/etc/systemd/system/pawaanpu-net.service` ([on GitHub](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/pawaanpu-net.service)):

```ini
[Unit]
Description=Networks of the Pawaanpu workspaces
Wants=network-online.target
After=network-online.target nftables.service
Before=mottainai-pawaanpu.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/pawaanpu-net

[Install]
WantedBy=multi-user.target
```

```console
$> sudo systemctl daemon-reload
$> sudo systemctl enable pawaanpu-net
```

With OpenRC, save this as `/etc/init.d/pawaanpu-net`, make it executable and run `rc-update add pawaanpu-net default` ([on GitHub](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/network/pawaanpu-net.initd)):

```sh
#!/sbin/openrc-run
description="Networks of the Pawaanpu workspaces"

depend() {
	need net
	after nftables
	before mottainai-pawaanpu
}

start() {
	/usr/local/sbin/pawaanpu-net
}
```

With this method, if a network is missing the daemon starts anyway and refuses only the commands that need it. They work again as soon as the network exists.

## If something doesn't work

Look at the counters first. They tell which rule receives the traffic:

```console
$> sudo nft list table inet pawaanpu
```

| Symptom | What to check |
| --- | --- |
| `network build not available: open /run/netns/build` | The namespace doesn't exist. Run `sudo pawaanpu-net`. |
| The daemon doesn't start, with `hook failed` in its log | The field `output` has the error of the script. Run it by hand to repeat it. |
| `Could not resolve host` | The file `/etc/netns/<name>/resolv.conf`, and that `dns` in the rules is the same server. If it happens only with an Alpine rootfs, the DNS server probably refuses the IPv6 requests (`AAAA`): it must answer that the address doesn't exist. |
| `ping: socket: Operation not permitted`, or `are you root?` | The range in the variable `ping` of the script doesn't contain the IDs of the workspaces. Correct it and run `sudo pawaanpu-net`. |
| `ping` has no answer and no error | `UNREPLIED` in `/proc/net/nf_conntrack`: [the masquerade is missing](#what-happens-without-the-nat), or another firewall drops the traffic. |
| The VPN doesn't answer | `latest handshake` in `wg show`. If it's missing, check the keys, the UDP port of the server and the firewall. |
| With the VRFs, a customer stopped after a change to its VLAN | `ip route show vrf vrf-<name>`: without `default via`, run `sudo pawaanpu-net`. |
| Immediate `Could not connect to server` | If the counter of `reject` grows, the rules refuse the destination. Otherwise the service isn't listening. |
| `Connection timed out`, and the counter of `accept` grows | Another firewall of the node drops the traffic. Docker, for example, sets the forward policy to `drop`: permit `ai-host` and `build-host` there too, with Docker in the chain `DOCKER-USER`. An `accept` in one table doesn't cancel the `drop` of another. |
| The published port works from other machines but not from the node | The chain `prerouting` sees only the traffic that arrives from outside. On the node use the address `10.90.0.2`. |
| The published port doesn't answer after `nft flush ruleset` or a reload of the firewall | The table was deleted. Run `sudo pawaanpu-net`. |

## Next steps

- [Assign a network to each user of an identity provider](oidc.md).
- Combine `network: "netns:…"` with a [rootfs](install-packages.md) in the same profile, to also install packages.
- [All the network options](../isolation.md#choose-the-network).
