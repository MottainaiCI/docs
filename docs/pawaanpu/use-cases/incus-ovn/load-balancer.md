---
title: "One service on three containers with the load balancer of OVN"
linkTitle: "E. Load balancer"
---

Expose one public address for three containers, one on each node. OVN distributes the connections and checks the containers. There's no program in the middle, neither on a node nor in a container.

{{< modules "One address, three containers" >}}
columns: 3
nodes:
  - {id: c, title: Client, detail: ["http://192.0.2.80"], at: [2, 1]}
  - {id: lb, title: Load balancer of OVN, detail: ["On the router of the network web,", health check each 5 seconds], at: [2, 2], main: true}
  - {id: w1, title: web1, detail: [incus-1, "10.20.10.2:80"], at: [1, 3]}
  - {id: w2, title: web2, detail: [incus-2, "10.20.10.3:80"], at: [2, 3]}
  - {id: w3, title: web3, detail: [incus-3, "10.20.10.4:80"], at: [3, 3]}
edges:
  - {from: c, to: lb}
  - {from: lb, to: w1}
  - {from: lb, to: w2}
  - {from: lb, to: w3}
{{< /modules >}}

You need the [cluster](cluster.md) with the containers `web1`, `web2` and `web3`.

## 1. Start the service

A small web server, that answers with the name of the container and the address of the client:

```console
$> for n in 1 2 3; do incus exec web$n -- sh -c '
     apk add -q busybox-extras && mkdir -p /www/cgi-bin
     printf "#!/bin/sh\necho; echo \$(hostname) client \$REMOTE_ADDR\n" > /www/cgi-bin/who
     chmod +x /www/cgi-bin/who; httpd -p 80 -h /www'; done
```

## 2. Create the load balancer

### With Incus

Each backend has an address, and the health check must be requested:

```console
$> incus network load-balancer create web 192.0.2.80 \
     healthcheck=true healthcheck.interval=5 healthcheck.timeout=3 \
     healthcheck.failure_count=1 healthcheck.success_count=1
$> incus network load-balancer backend add web 192.0.2.80 web1 10.20.10.2 80
$> incus network load-balancer backend add web 192.0.2.80 web2 10.20.10.3 80
$> incus network load-balancer backend add web 192.0.2.80 web3 10.20.10.4 80
$> incus network load-balancer port add web 192.0.2.80 tcp 80 web1,web2,web3
$> incus network load-balancer info web 192.0.2.80
Backend health:
  web1 (10.20.10.2):
    - tcp/80: online

  web2 (10.20.10.3):
    - tcp/80: online

  web3 (10.20.10.4):
    - tcp/80: online
```

The backend contains an address and not the name of an instance: give a static one to the containers with `incus config device set web1 eth0 ipv4.address=10.20.10.2`.

### With LXD

LXD has no backends: a pool contains the instances, and the load balancer sends one of its ports to the pool.

```console
$> lxc network load-balancer pool create web http target_port=80 protocol=tcp
$> for n in 1 2 3; do lxc network load-balancer pool instance add web http web$n; done
$> lxc network load-balancer create web 192.0.2.80
$> lxc network load-balancer port add web 192.0.2.80 tcp 80 target_pool=http
$> lxc network load-balancer pool info web http
info:
  description: ""
  name: http
  protocol: tcp
load-balancers:
  192.0.2.80:80:
  - address: 10.20.10.2:80
    device: eth0
    instance: web1
    status: online
  - address: 10.20.10.3:80
    device: eth0
    instance: web2
    status: online
  - address: 10.20.10.4:80
    device: eth0
    instance: web3
    status: online
```

The health checks are already active. With both, a container that stops listening is excluded after about 5 seconds.

## 3. Try it

From the host:

```console
$> for i in $(seq 12); do curl -s http://192.0.2.80/cgi-bin/who; done | sort | uniq -c
      2 web1 client [::ffff:10.78.1.1]
      6 web2 client [::ffff:10.78.1.1]
      4 web3 client [::ffff:10.78.1.1]
```

The choice is for each connection, not in turn. Also here the containers see the address of the client.

What Incus created in OVN:

```console
$> ovn-nbctl lb-list
UUID                                    LB                  PROTO      VIP              IPs
8643b803-75f6-43e2-be0a-8f91b4df5e85    incus-net2-lb-19    tcp        192.0.2.80:80    10.20.10.2:80,10.20.10.3:80,10.20.10.4:80
$> ovn-sbctl --db=$OVN_SB_DB --columns=ip,port,status list service_monitor
ip                  : "10.20.10.4"
port                : 80
status              : online
…
```

## What happens when something stops

We sent a request each 200 ms and stopped a part at a time:

| Event | Lost requests | After |
| --- | --- | --- |
| The web server in `web2` stops | 0 of 94 | `web2` is `offline`, the others answer |
| The node with the active router is turned off in order | 5, in about 5 seconds | The router moves, the containers of that node are excluded |
| A node is emptied with `evacuate` | 1 or 2 | The container starts on another node, with the same address |
| **A node crashes, or loses the current** | **About one third** | Its container remains `online`: see below |

### A node that crashes

The health check of a container is executed by the node where it is. If that node disappears, nobody updates the result: OVN continues to send connections to a container that doesn't exist any more. With LXD and with Incus it's the same.

Exclude the container from any other node. Define the port again, without its backend:

```console
$> incus network load-balancer port remove web 192.0.2.80 tcp 80
$> incus network load-balancer port add web 192.0.2.80 tcp 80 web1,web3
```

From that moment no request was lost. When the node returns, define the port with the three backends.

With LXD remove the instance from the pool. It shows an error because it can't tell the stopped node, but OVN is already updated:

```console
$> lxc network load-balancer pool instance remove web http web2
Error: Failed updating load balancer pool: … Peer cluster member lxd-2 at 10.78.0.12:8443 is down
```

Do it in your monitoring: `incus cluster list` shows `OFFLINE` after about 20 seconds. [`ovn-node check`](operations.md#monitor) ends with an error in the same case.
