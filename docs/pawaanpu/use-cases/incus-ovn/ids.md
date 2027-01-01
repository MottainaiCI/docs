---
title: "Intrusion detection with monitoring ports"
linkTitle: "H. Intrusion detection"
---

Copy the traffic to two monitoring ports on each node, and read it with [Suricata](https://suricata.io), an open source intrusion detection system. The traffic doesn't pass through Suricata: if it stops or is slow, the services continue.

{{< modules "Two monitoring ports on each node" >}}
columns: 3
zones:
  - {title: Node, at: [1, 1, 3, 2]}
nodes:
  - {id: v, title: "br-vlan, card eth1", detail: ["VLAN 100, from outside"], at: [1, 1]}
  - {id: i, title: "br-int, containers", detail: [Also between two containers], at: [1, 2]}
  - {id: p0, title: ids0, detail: [Perimeter, mirror of Open vSwitch], at: [2, 1]}
  - {id: p1, title: ids1, detail: [Containers, mirror of OVN], at: [2, 2]}
  - {id: s, title: Suricata, detail: [Rules, "fast.log and eve.json"], at: [3, 1], main: true}
edges:
  - {from: v, to: p0, text: copy}
  - {from: i, to: p1, text: copy}
  - {from: p0, to: s}
  - {from: p1, to: s}
{{< /modules >}}

| | `ids0`, perimeter | `ids1`, containers |
| --- | --- | --- |
| Shows | The public addresses, before OVN translates them | The private addresses, after the translation |
| Where | On the node with the active router | On the node where the container is |
| Detects | Scans and attacks from outside | A container that looks at the others |
| Configured in | Open vSwitch, on each node | OVN, once for all the nodes |

You need the [cluster](cluster.md), and the containers of the [load balancer](load-balancer.md) and of [the database](acl.md).

## 1. Create the monitoring ports

```console
$> each ./mirror.sh ports
```

For the perimeter it copies only the VLAN 100 of the trunk, in both directions:

```console
$> ovs-vsctl add-port br-vlan ids0 -- set interface ids0 type=internal
$> ovs-vsctl -- --id=@ids get port ids0 -- --id=@trunk get port eth1 \
     -- --id=@m create mirror name=perimeter \
        select_src_port=@trunk select_dst_port=@trunk select_vlan=100 output_port=@ids \
     -- set bridge br-vlan mirrors=@m
```

For the containers it creates only the destination. `mirror-id` is the name that OVN looks for:

```console
$> ovs-vsctl add-port br-int ids1 \
     -- set interface ids1 type=internal external_ids:mirror-id=ids
```

A monitoring port receives only copies: what arrives from it isn't sent to the network. `ids0` and `ids1` have no address.

**Why not a single mirror with `select_all=true` on `br-int`?** OVN works on a packet many times, and Open vSwitch copies it each time it changes: we saw the same packet up to four times. And on `br-ext` a mirror copies nothing, because there are only patch ports.

## 2. Choose the containers

```console
$> run 1 ./mirror.sh instances web1 web2 web3 db1
```

It creates the mirror in OVN, and adds the port of each container:

```console
$> ovn-nbctl mirror-add ids local both ids
$> ovn-nbctl lsp-attach-mirror incus-net3-instance-f7b414c5-ca03-4bd8-b227-75848ca63b23-eth0 ids
```

The name contains the UUID of the instance: `incus config get db1 volatile.uuid`. The mirror remains after a restart of the container. A new container must be added.

Look at the copies before you start Suricata:

```console
$> run 2 timeout 10 tcpdump -Z root -nn -i ids1 port 5432
IP 10.20.10.2.39179 > 10.20.20.2.5432: Flags [S], seq 3593313088, win 64492, …
IP 10.20.20.2.5432 > 10.20.10.2.39179: Flags [S.], seq 3846729966, ack 3593313089, …
```

`ovs-vsctl --columns=name,statistics list mirror` counts the packets.

## 3. Install Suricata

On each node:

```console
$> each anise install -y net-analyzer/suricata
$> each ./ids/install.sh
```

`install.sh` does this:

1. Writes your networks in `HOME_NET` of `/etc/suricata/suricata.yaml`, and includes `cluster.yaml` at the end.
2. Copies [`cluster.yaml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/nodes/ids/cluster.yaml), with the two ports, and [`cluster.rules`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/nodes/ids/cluster.rules), with four rules for this cluster.
3. Starts the service `suricata`, that runs as the user `suricata`.

```yaml
af-packet:
  - interface: ids0
    cluster-id: 99
    cluster-type: cluster_flow
    checksum-checks: no      # A copy can have a checksum that isn't computed yet.
  - interface: ids1
    cluster-id: 98
    …
rule-files:
  - suricata.rules
  - cluster.rules
```

Use `include:` in `suricata.yaml`, and not the option `--include`: with the option Suricata ignores an error in the file.

## 4. Try it

From the host, a request that tries to leave the directory of the web server, and a scan of the ports. Then, from a container, a port of the database that isn't its own:

```console
$> curl --path-as-is http://192.0.2.80/../../etc/passwd
$> for p in $(seq 101 140); do timeout 0.5 bash -c "echo > /dev/tcp/192.0.2.70/$p" & done 2>/dev/null; wait
$> incus exec web1 -- nc -w2 10.20.20.2 6000
$> each cat /var/log/suricata/fast.log
01/01/2027-03:48:27.150641  [**] [1:1000001:1] CLUSTER path traversal in a request [**] [Classification: Web Application Attack] [Priority: 1] {TCP} 10.78.1.1:47744 -> 192.0.2.80:80
01/01/2027-03:48:27.214187  [**] [1:1000002:1] CLUSTER scan of the ports from outside [**] [Classification: Attempted Information Leak] [Priority: 2] {TCP} 10.78.1.1:59402 -> 192.0.2.70:105
01/01/2027-03:48:30.970362  [**] [1:1000004:1] CLUSTER web server looks for other ports of the database [**] [Classification: Potential Corporate Privacy Violation] [Priority: 1] {TCP} 10.20.10.2:40267 -> 10.20.20.2:6000
```

The first two are from the node with the active router, the third one from that of `db1`. For the third alarm remove the [ACL](acl.md) for a moment: OVN drops the packet before it arrives to the container, so the mirror of `db1` doesn't see it.

`eve.json` contains the same alarms in JSON, with the HTTP requests and the DNS queries, for your collector of logs.

## The public rules

`suricata-update` downloads the rules of Emerging Threats, that are free. They need a lot of memory:

| Rules | Memory of Suricata |
| --- | --- |
| The four of this example | 53 MiB |
| A selection, 3776 rules | 160 MiB |
| All, 53474 rules | 1.4 GiB |

With all the rules the kernel terminated Suricata on a node of 1280 MiB. Choose the groups that you need: disable all, then enable some.

```console
$> cat /etc/suricata/disable.conf
re:.
$> cat /etc/suricata/enable.conf
group:emerging-scan.rules
group:emerging-web_server.rules
group:emerging-sql.rules
group:emerging-exploit.rules
$> suricata-update && rc-service suricata reload
```

`reload` verifies the configuration, then loads the rules without a stop.

## Control it

```console
$> run 1 suricatasc -c version
{"message":"8.0.9 RELEASE","return":"OK"}
$> run 3 grep kernel_drops /var/log/suricata/stats.log
```

**Look at `capture.kernel_drops`.** These are packets that Suricata didn't read, so it can't detect anything in them. On our small nodes, with downloads at 250 MB/s, it lost two packets of three: give more processors and `threads`, or exclude from the mirror the containers that move many data.

The mirror contains also the content that isn't encrypted, and personal data. Treat the logs in the same way, and keep them only for the time that you need.
