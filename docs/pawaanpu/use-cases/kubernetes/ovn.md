---
title: "Scenarios D and E: kube-ovn and ovn-kubernetes"
linkTitle: "3D, 3E. Networks with OVN"
---

Two networks for the pods based on [OVN](https://www.ovn.org), that describes switches, routers and rules in a database and realizes them with Open vSwitch on each node. Choose them if you already know Open vSwitch, or if you need subnets and routers for your projects.

Both apply the network policies and use Geneve tunnels between the nodes. They differ in where the database is:

| | D. kube-ovn | E. ovn-kubernetes |
| --- | --- | --- |
| Version | 1.17.5 | 1.4.0 |
| Database of OVN | One, on the first node | One on each node |
| Card of the node | Remains as it is | Becomes a port of the bridge `br-ex` |
| Addresses of the pods | One subnet for the cluster, or one for each namespace | A `/24` for each node |
| Its resources | `Subnet`, `Vpc`, `IP` and others | `EgressIP`, `EgressFirewall`, `UserDefinedNetwork` and others |

You need the [image and the machines](macaroni.md) of the previous page. The programs are packages of Macaroni OS and run as services of OpenRC, not as pods: no image is downloaded for the network.

## Scenario D: kube-ovn

{{< modules "The services of kube-ovn" >}}
columns: 3
zones:
  - {title: k8s-1, at: [1, 1, 2, 2]}
  - {title: "Each node, also k8s-1", at: [3, 1, 3, 3]}
nodes:
  - {id: api, title: API of Kubernetes, detail: ["Pods, services", and policies], at: [1, 1]}
  - {id: c, title: kube-ovn-controller, detail: [Gives the addresses], at: [1, 2], main: true}
  - {id: db, title: ovn-central, detail: [Databases of OVN], at: [2, 2]}
  - {id: d, title: kube-ovn-daemon, detail: [Connects the pods], at: [3, 1]}
  - {id: oc, title: ovn-controller, detail: [Creates the flows], at: [3, 2]}
  - {id: ovs, title: Open vSwitch, detail: [Moves the packets], at: [3, 3]}
edges:
  - {from: api, to: c}
  - {from: c, to: db}
  - {from: db, to: oc}
  - {from: oc, to: ovs}
{{< /modules >}}

Start the nodes as in the other scenarios:

```console
$> node $vm1 -- k8s-node init kube-ovn
$> node $vm1 -- kubeadm token create --print-join-command > join
$> for vm in $vm2 $vm3; do node $vm --secret-env JOIN=join -- k8s-node join kube-ovn & done; wait
```

Look at the services and at the resources of kube-ovn, here with the [example application](deploy.md):

```console
$> node $vm1 -- rc-status default
...
 ovsdb-server                                                      [  started  ]
 ovs-vswitchd                                                      [  started  ]
 ovn-central                                                       [  started  ]
 kube-ovn-controller                                   [  started 00:00:21 (0) ]
 ovn-controller                                                    [  started  ]
 kube-ovn-daemon                                       [  started 00:00:20 (0) ]
 kubelet                                               [  started 00:00:26 (0) ]
$> node $vm1 -- kubectl get ips
NAME                                   V4IP         V6IP   MAC                 NODE    SUBNET
coredns-559f6c778d-jlgjs.kube-system   10.244.0.2          ce:25:6a:54:af:2d   k8s-3   ovn-default
coredns-559f6c778d-nfmlk.kube-system   10.244.0.3          ce:27:dd:5e:04:20   k8s-3   ovn-default
hello-54b5559968-8cnm4.default         10.244.0.4          f6:8f:96:4d:ba:c3   k8s-3   ovn-default
hello-54b5559968-prxz7.default         10.244.0.5          1e:38:a1:d7:48:5c   k8s-1   ovn-default
hello-54b5559968-wcklc.default         10.244.0.6          c2:aa:b9:87:8e:c8   k8s-2   ovn-default
node-k8s-1                             100.64.0.2          2a:c7:ea:86:a4:92   k8s-1   join
node-k8s-2                             100.64.0.3          ce:8c:68:23:17:85   k8s-2   join
node-k8s-3                             100.64.0.4          2a:f4:9d:9c:be:d7   k8s-3   join
```

The pods of all the nodes are in one subnet, `ovn-default`. The subnet `join` connects the nodes to the pods.

**The database of OVN has no password**, on the ports 6641 and 6642 of the first node. Who reaches them changes the network of the cluster. Here only the private network does. Elsewhere, configure TLS in `ovn-central`.

## Scenario E: ovn-kubernetes

Each node has its complete OVN and controls only its part. The cluster manager, on the first node, gives a network to each one.

{{< modules "The services of ovn-kubernetes on each node" >}}
columns: 3
zones:
  - {title: Each node, at: [1, 1, 2, 3]}
nodes:
  - {id: k, title: ovnkube, detail: ["Connects the pods,", writes the rules], at: [1, 1], main: true}
  - {id: db, title: ovn-central, detail: [Database of this node], at: [1, 2]}
  - {id: oc, title: ovn-controller, detail: [Creates the flows], at: [1, 3]}
  - {id: ovs, title: Open vSwitch, detail: [Moves the packets], at: [2, 3]}
  - {id: ex, title: br-ex, detail: ["Address of the node,", with eth0], at: [2, 2]}
  - {id: api, title: API of Kubernetes, detail: [On k8s-1], at: [3, 1]}
  - {id: lan, title: Other nodes, detail: [Geneve], at: [3, 2]}
edges:
  - {from: api, to: k}
  - {from: k, to: db}
  - {from: db, to: oc}
  - {from: oc, to: ovs}
  - {from: ovs, to: ex}
  - {from: ex, to: lan, both: true}
{{< /modules >}}

```console
$> node $vm1 -- k8s-node init ovn-kubernetes
$> node $vm1 -- kubeadm token create --print-join-command > join
$> for vm in $vm2 $vm3; do node $vm --secret-env JOIN=join -- k8s-node join ovn-kubernetes & done; wait
```

The address of the node moves from `eth0` to the bridge `br-ex`, because OVN also controls the traffic that enters and leaves:

```console
$> node $vm1 -- ip -br addr
lo               UNKNOWN        127.0.0.1/8 ::1/128 
eth0             UP             
ovs-system       DOWN           
br-ex            UNKNOWN        10.77.0.11/24 169.254.169.2/29 fe80::5054:ff:fe77:1/64 
br-int           DOWN           
ovn-k8s-mp0      UNKNOWN        10.244.1.2/24 fe80::858:aff:fef4:102/64 
genev_sys_6081   UNKNOWN        fe80::5097:1cff:fead:a2f6/64 
```

The service `br-ex` does it, also at each start. Your commands aren't interrupted, because `pawaanpuctl` enters the machines with vsock, not with their network.

## What these networks need from the system

`build.sh` and `k8s-node` already do all this. It's useful if you start from another image:

- **The scheme of the database.** The packages `kube-ovn` 1.17.5 and `ovn-kubernetes` 1.4.0 expect OVN 26.03, while Macaroni OS has 26.09, where the field `outport` of `Network_Function` is optional. The controllers refuse it. `build.sh` makes it mandatory again in `/usr/share/ovn/ovn-nb.ovsschema`: these clusters don't use that function. Remove this step when the packages agree.
- **The resources of the cluster.** They aren't in the packages. `build.sh` downloads them from the sources of the same versions and verifies their checksum. `k8s-node init` applies them.
- **The permissions.** The services on the nodes use the identity of the kubelet. [`kube-ovn/rbac.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/terragon/kube-ovn/rbac.yml) and [`ovn-kubernetes/rbac.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/terragon/ovn-kubernetes/rbac.yml) give it the other rights, on all the nodes: don't use them where the nodes don't trust each other.
- **`nft` and `ipset`**, for kube-ovn.
- **`sysctl`.** `ovnkube` writes `key = value` in one argument, that the version 3 of `procps` doesn't accept. A small script in its `PATH` corrects it.
- **kube-proxy remains** in both scenarios, as with Cilium.

## Verify them

The [deployment](deploy.md), the [network policy](deploy.md#network-policies) and the [reboot of the nodes](macaroni.md#reboot-the-nodes) are the same as in the other scenarios.

## If it doesn't work

| Problem | Solution |
| --- | --- |
| The nodes remain `NotReady` | Read `/var/log/kube-ovn-daemon.log` or `/var/log/ovnkube.log` on that node. |
| A node doesn't appear in OVN | `ovn-sbctl show` on the first node lists them all in D. |
| `failed to get ofport of -ex` | The bridge `br-ex` doesn't have `bridge-uplink`: restart the service `br-ex`. |
| `cannot initialize node without service account 'token'` | `ovnkube` wants `--k8s-token`, also with a kubeconfig. See its service. |
