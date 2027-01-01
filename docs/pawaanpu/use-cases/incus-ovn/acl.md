---
title: "Separate the web servers from the database"
linkTitle: "F. Isolation of the networks"
---

Put the web servers and the database in two networks, connect them without passing through the external network, and permit only the port of the database.

{{< modules "What a web server can reach" >}}
columns: 3
nodes:
  - {id: w, title: Network web, detail: ["web1, web2, web3", 10.20.10.0/24], at: [1, 1]}
  - {id: p, title: Peering and ACL, detail: [In OVN], at: [2, 1], main: true}
  - {id: d, title: Port 5432, detail: [db1, 10.20.20.2], at: [3, 1]}
  - {id: no, title: Other ports, detail: [Dropped and logged], at: [3, 2]}
edges:
  - {from: w, to: p}
  - {from: p, to: d, text: allow}
  - {from: p, to: no}
{{< /modules >}}

You need the [cluster](cluster.md) with the network `web`.

## 1. Create the network of the database

```console
$> incus network create db --type=ovn network=UPLINK \
     ipv4.address=10.20.20.1/24 ipv4.nat=true ipv6.address=none
$> incus launch alpine db1 --network db --target incus-2
```

For the test, two services that answer with a line. The first has the port of PostgreSQL:

```console
$> incus exec db1 -- sh -c 'apk add -q busybox-extras
     (while :; do echo "db for you" | nc -l -p 5432; done) >/dev/null 2>&1 &
     (while :; do echo other | nc -l -p 6000; done) >/dev/null 2>&1 &'
```

Two networks of OVN don't see each other:

```console
$> incus exec web1 -- sh -c 'nc -w2 10.20.20.2 5432 </dev/null || echo no-answer'
no-answer
```

## 2. Connect the two networks

A peering connects the two routers inside OVN. Both sides must ask for it:

```console
$> incus network peer create web to-db db
Network peer to-db pending (please complete mutual peering on peer network)
$> incus network peer create db to-web web
Network peer to-web created
```

Now `web1` reaches all the ports of `db1`.

## 3. Permit only the port of the database

The rule permits, and the default action of the network refuses the rest:

```console
$> incus network acl create db-access
$> incus network acl rule add db-access ingress action=allow \
     source=10.20.10.0/24 protocol=tcp destination_port=5432
$> incus network set db security.acls=db-access \
     security.acls.default.ingress.action=drop \
     security.acls.default.ingress.logged=true \
     security.acls.default.egress.action=allow
```

| Container | Port 5432 | Port 6000 |
| --- | --- | --- |
| `web1`, on `incus-1` | `db for you` | No answer |
| `web3`, on `incus-3` | `db for you` | No answer |

- **Don't add a rule with `drop` for the rest.** The rules have no order: `drop` is always evaluated before `allow`, so it would close also the port 5432.
- **The default action is `reject` in both directions.** Without `default.egress.action=allow` the database doesn't reach Internet, for example for its updates.
- **The rule is for the network**, so a new container in `db` is already protected. With `security.acls` on the network card of an instance it's only for that one.

The answers of a permitted connection always pass: OVN knows the connections.

## Read what was refused

```console
$> incus network acl show-log db-access
{"time":"2027-01-01T03:40:13Z","proto":"tcp","src":"10.20.10.4","dst":"10.20.20.2","src_port":"41233","dst_port":"6000","action":"drop"}
{"time":"2027-01-01T03:40:15Z","proto":"icmp","src":"10.20.10.2","dst":"10.20.20.2","icmp_type":"8","icmp_code":"0","action":"drop"}
```

An ACL decides who can connect. To look at what passes inside a permitted connection use [the intrusion detection](ids.md).
