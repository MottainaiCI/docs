---
title: "k3s in containers, with nested VLANs"
linkTitle: "K. k3s with nested VLANs"
---

Start a cluster of [k3s](https://k3s.io) in three unprivileged containers, one for each node. Each container has one network card, and inside it other VLANs: one for the traffic between the pods, one for the storage.

You need the [cluster](cluster.md) with 1792 MiB for each machine, and the VLAN `storage` of [the scenario A](vlans.md).

{{< modules "One card, three networks" >}}
columns: 3
zones:
  - {title: "Container k3s-1, on incus-1", at: [1, 1, 3, 1]}
  - {title: OVN, at: [1, 2, 3, 2]}
nodes:
  - {id: e0, title: eth0, detail: [Without tag, 10.20.40.11], at: [1, 1]}
  - {id: e10, title: eth0.10, detail: [Tag 10, 10.20.41.11], at: [2, 1]}
  - {id: e20, title: eth0.20, detail: [Tag 20, 10.20.200.31], at: [3, 1]}
  - {id: k, title: k3s, detail: ["Managed by Incus:", "API, NAT, load balancer"], at: [1, 2], main: true}
  - {id: p, title: pods, detail: ["Only in OVN:", traffic between the pods], at: [2, 2], main: true}
  - {id: s, title: storage, detail: ["VLAN 200 of the trunk:", nodes and real devices], at: [3, 2], main: true}
edges:
  - {from: e0, to: k, both: true}
  - {from: e10, to: p, both: true}
  - {from: e20, to: s, both: true}
{{< /modules >}}

## Why nested VLANs

A container sees one card, and uses it as a trunk. For OVN each tag is another port, with its own switch, address and ACLs. You don't add a card to the container for each network, and you don't put a second tunnel in the one of OVN.

**The tag is only between the container and its node.** OVN removes it, and decides the network from the port: the tag 20 of this container is the VLAN 200 on the trunk. Two containers can use the same tag for different networks.

There are two ways to create these ports:

| | With the API of Incus | With `ovn-nbctl` |
| --- | --- | --- |
| How | A card with `nested=eth0 vlan=30` | `lsp-add <switch> <port> <parent> <tag>` |
| Network | **Only the same of the parent card** | Any switch of OVN |
| Use | An application of the container with its own address, ACLs and forwards | Networks that are different for each tag, as here |

With a different network the API answers `The nested parent NIC must be connected to same network as this NIC`. For this reason [`nested.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/nodes/nested.sh) writes in OVN, as for [the VLANs of the nodes](vlans.md).

## 1. The network and the profile

```console
$> incus network create k3s --type=ovn network=UPLINK \
     ipv4.address=10.20.40.1/24 ipv4.nat=true ipv6.address=none
$> incus profile create k3s
$> incus profile edit k3s < k3s.yml
```

This is `k3s.yml`. [lxd-compose](compose.md) creates the same network and the same profile from its files:

```yaml
name: k3s
description: Node of k3s in an unprivileged container
config:
  # containerd creates containers in the container.
  security.nesting: "true"
  # The host loads them: a container can't.
  linux.kernel_modules: 8021q,br_netfilter,overlay,ip_tables,iptable_filter,iptable_nat,iptable_mangle,nf_conntrack,xt_addrtype,xt_comment,xt_conntrack,xt_limit,xt_mark,xt_MASQUERADE,xt_multiport,xt_nat,xt_NFLOG,xt_REDIRECT,xt_set,xt_statistic,xt_tcpudp,ip_set,ip_set_hash_ip,ip_set_hash_net
  boot.autostart: "true"
devices:
  eth0:
    type: nic
    name: eth0
    network: k3s
  # The kubelet reads it at the start.
  kmsg:
    type: unix-char
    source: /dev/kmsg
    path: /dev/kmsg
    mode: "0660"
  root:
    type: disk
    path: /
    pool: local
```

| Key | Why |
| --- | --- |
| `security.nesting` | `containerd` creates containers in this container, that remains unprivileged |
| `linux.kernel_modules` | A container can't load the modules of the kernel: Incus loads them on the node before the start. `iptable_*` are for `iptables` of Terragon, that isn't the variant for nftables. |
| `kmsg` | The kubelet reads the messages of the kernel |

## 2. Create the containers and their VLANs

```console
$> incus remote add macaroni https://macaronios.mirror.garr.it/images/lxd-images \
     --protocol simplestreams --public
$> run 1 ./k3s/create.sh
k3s-1: eth0.10, 10.20.41.11/24
k3s-1: eth0.20, 10.20.200.31/24
k3s-2: eth0.10, 10.20.41.12/24
…
```

For each node [`create.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/nodes/k3s/create.sh) launches a container with a static address, and adds two ports to its card:

```console
$> ./nested.sh network pods                              # A switch without a router
$> ./nested.sh port pods 10 k3s-1 10.20.41.11/24
$> ./nested.sh port storage 20 k3s-1 10.20.200.31/24
```

That is, for the first one:

```console
$> ovn-nbctl ls-add pods
$> ovn-nbctl lsp-add pods pods-k3s-1 incus-net3-instance-<UUID>-eth0 10 \
     -- lsp-set-addresses pods-k3s-1 "10:66:6a:ef:3c:62 10.20.41.11"
```

The address MAC is that of `eth0`, because a VLAN in the container has the same one. If you delete a container and create it again execute `create.sh` again: the port has the UUID of the instance in its name.

## 3. Start k3s

In each container install the package, then configure the VLANs and the service with [`node.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/nodes/k3s/node.sh), that `create.sh` has already copied. The first one is the server:

```console
$> token=$(head -c 24 /dev/urandom | base64 | tr -d '/+=')
$> for i in 1 2 3; do
     incus exec k3s-$i -- anise install -y sys-cluster/k3s-bin
     incus exec k3s-$i -- bash /root/node.sh $i $token; done
```

`sys-cluster/k3s` is the same program compiled from source, without Traefik.

The VLANs are OpenRC services. This is `/etc/conf.d/netif.eth0.10`:

```bash
template=interface
trunk=eth0
vlan=10
ipaddr="10.20.41.11/24"
```

And `/etc/rancher/k3s/config.yaml` of the server:

```yaml
node-ip: 10.20.40.11
flannel-iface: eth0.10
flannel-backend: host-gw
disable: [traefik, servicelb, metrics-server]
kubelet-arg:
  - feature-gates=KubeletInUserNamespace=true
kube-proxy-arg:
  - conntrack-max-per-core=0
  - conntrack-tcp-timeout-established=0
  - conntrack-tcp-timeout-close-wait=0
```

| Option | Why |
| --- | --- |
| `flannel-iface` | The pods of two nodes talk on the VLAN 10, and the API on `eth0` |
| `flannel-backend: host-gw` | The nodes see each other on that VLAN, so routes are enough. The default, VXLAN, would be a tunnel in the tunnel of OVN. |
| `KubeletInUserNamespace` | The kubelet ignores the values of the kernel that an unprivileged container can't write. The `conntrack` options do the same for `kube-proxy`. |
| `disable: servicelb` | The load balancer is that of OVN |

```console
$> incus exec k3s-1 -- k3s kubectl get nodes -o wide
NAME    STATUS   ROLES           AGE   VERSION        INTERNAL-IP   …
k3s-1   Ready    control-plane   75s   v1.37.4+k3s1   10.20.40.11
k3s-2   Ready    <none>          1s    v1.37.4+k3s1   10.20.40.12
k3s-3   Ready    <none>          3s    v1.37.4+k3s1   10.20.40.13
```

## 4. Check where the traffic passes

Start a small web server on each node, with [`web.yaml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/nodes/k3s/web.yaml):

```console
$> incus exec k3s-1 -- k3s kubectl apply -f - < nodes/k3s/web.yaml
$> incus exec k3s-1 -- ip route
default via 10.20.40.1 dev eth0 
10.20.40.0/24 dev eth0 proto kernel scope link src 10.20.40.11 
10.20.41.0/24 dev eth0.10 proto kernel scope link src 10.20.41.11 
10.20.200.0/24 dev eth0.20 proto kernel scope link src 10.20.200.31 
10.42.0.0/24 dev cni0 proto kernel scope link src 10.42.0.1 
10.42.1.0/24 via 10.20.41.13 dev eth0.10 
10.42.2.0/24 via 10.20.41.12 dev eth0.10 
```

The pods of the other nodes are behind `eth0.10`. From a pod to the three, and with the largest packets:

```console
$> incus exec k3s-1 -- k3s kubectl exec ds/web -- wget -qO- http://10.42.2.2
pod 10.42.2.2 on k3s-2
$> incus exec k3s-1 -- k3s kubectl exec ds/web -- ping -c1 -s 1380 10.42.2.2
1 packets transmitted, 1 packets received, 0% packet loss
```

**From the tag 20 to the VLAN 200.** `incus-3` reaches the container on the VLAN of the storage. On `incus-1` Open vSwitch replaces the tag in both directions:

```console
$> run 3 ping -c6 10.20.200.31
6 packets transmitted, 6 received, 0% packet loss, time 2514ms
$> ovs-appctl dpctl/dump-flows | grep -oE 'vlan\(vid=[0-9]+|actions:.*vlan.*'
vlan(vid=20
actions:pop_vlan,push_vlan(vid=200,pcp=0),3
vlan(vid=200
actions:pop_vlan,push_vlan(vid=20,pcp=0),7
```

A server NFS or iSCSI on the VLAN 200 is in this way reachable from the kubelet, without passing from the network of the pods.

## 5. Publish a service

A Service of type `NodePort` answers on the same port of all the nodes. The load balancer of OVN distributes the connections between them:

```console
$> incus network load-balancer create k3s 192.0.2.70 healthcheck=true
$> for i in 1 2 3; do incus network load-balancer backend add k3s 192.0.2.70 k3s-$i 10.20.40.1$i 30080; done
$> incus network load-balancer port add k3s 192.0.2.70 tcp 80 k3s-1,k3s-2,k3s-3
```

From the host:

```console
$> for i in $(seq 9); do curl -s http://192.0.2.70/; done | sort | uniq -c
      6 pod 10.42.0.6 on k3s-1
      1 pod 10.42.1.2 on k3s-3
      2 pod 10.42.2.2 on k3s-2
```

When the port of the backend isn't that of the load balancer, `incus network load-balancer info` shows `unknown`, also if the check works. The result is in OVN:

```console
$> ovn-sbctl --columns=ip,port,status find service_monitor port=30080
ip                  : "10.20.40.11"
port                : 30080
status              : online
…
```

With `healthcheck=true` a backend receives requests only after three positive checks, one each 10 seconds. In the first minute after you enable it, the load balancer can refuse all the requests: wait for `online`.

`web.yaml` has `externalTrafficPolicy: Local`: a node answers only with its own pod, so the check of OVN excludes the node together with its pod. Without it a node sends a part of the requests to the pods of the others. If the server of k3s is turned off nobody tells it that a pod is dead, and about a third of the requests is lost until the server returns.

What is written for [a node that crashes](load-balancer.md#a-node-that-crashes) is valid also here. For the traffic inside the cluster of Kubernetes, and for its NetworkPolicy, nothing changes: they're those of k3s.

## An application with its own address

With the API of Incus the nested card is on the same network of the parent, and has its own address, ACLs and forwards. Use it for a program of the container that must be separated from the others. Add a card to the container:

```console
$> incus config device add k3s-1 card1 nic network=k3s nested=eth0 vlan=30 \
     name=card1 ipv4.address=10.20.40.50
$> incus config get k3s-1 volatile.card1.hwaddr
10:66:6a:ea:82:96
```

Incus creates the port in OVN, but not the card in the container. Create it with that MAC address, in its own network namespace:

```console
$> incus exec k3s-1 -- sh -c '
     ip netns add app
     ip link add link eth0 name card1 address 10:66:6a:ea:82:96 type vlan id 30
     ip link set card1 netns app
     ip -n app link set card1 up
     ip -n app addr add 10.20.40.50/24 dev card1
     ip -n app route add default via 10.20.40.1'
```

From a pod on another node:

```console
$> ping -c3 10.20.40.50
3 packets transmitted, 3 packets received, 0% packet loss
```

Without the namespace the answers leave from `eth0`, that has an address on the same network, and OVN discards them.

## After a restart

The containers, the VLANs and k3s start with the node. We turned off two nodes suddenly, with about two requests a second to the load balancer:

| What stops | Requests lost | Then |
| --- | --- | --- |
| `incus-3`, with an agent | About a third for 22 seconds, until OVN excludes it | Returns by itself, `Ready` in less than one minute |
| Only the container `k3s-1`, with the server | None: OVN sees immediately that its port is off | The pods of the other nodes continue, `kubectl` doesn't answer |
| `incus-1`, with the server | OVN excludes it in the same way | The server starts about one minute after the machine: k3s waits for the address of `eth0`, and tries again until it's there |

One server is a single point of failure for the API of Kubernetes. For three servers see `cluster-init` in the documentation of k3s, and give more memory to the nodes: the server uses about 600 MiB, an agent 200.

| Problem | Solution |
| --- | --- |
| `iptables is not available on this host` in `/var/log/k3s.log` | The node hasn't loaded the modules: look at `linux.kernel_modules` in the profile. |
| `openat2 /sys/fs/cgroup/kubepods/pids.max: no such file or directory` | The controllers of the cgroups aren't available in the container: start k3s with its OpenRC service, that prepares them. |
| `unable to find interface eth0.10` | The VLANs aren't active: `rc-service netif.eth0.10 start`. |
| A node doesn't reach the pods of another one | `ovn-nbctl show pods` must have three ports, with the MAC address of each `eth0`. |

## Remove everything

```console
$> incus network load-balancer delete k3s 192.0.2.70
$> incus delete -f k3s-1 k3s-2 k3s-3
$> ovn-nbctl ls-del pods
$> for i in 1 2 3; do ovn-nbctl lsp-del storage-k3s-$i; done
```
