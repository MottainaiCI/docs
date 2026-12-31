---
title: "Kubernetes on three virtual machines"
linkTitle: "Kubernetes cluster"
---

Start a complete Kubernetes cluster on one computer, with three small virtual machines created by `pawaanpu-hostd`. The machines share a private network. They leave through NAT, and download the images only from the registries that you list.

It's useful to test a deployment, a Helm chart or a network policy on real nodes, and to throw everything away at the end.

{{< modules "The machines and their two exits" >}}
columns: 4
zones:
  - {title: "Host, with pawaanpu-hostd", at: [1, 1, 3, 3]}
nodes:
  - {id: n1, title: k8s-1, detail: [Control plane, 10.77.0.11], at: [1, 1]}
  - {id: n2, title: k8s-2, detail: [Node, 10.77.0.12], at: [2, 1]}
  - {id: n3, title: k8s-3, detail: [Node, 10.77.0.13], at: [3, 1]}
  - {id: br, title: Bridge k8s-br, detail: ["10.77.0.0/24, without an address of the host"], at: [1, 2], span: 3}
  - {id: ns, title: Network namespace k8s, detail: ["Gateway 10.77.0.1,", firewall and NAT], at: [1, 3]}
  - {id: px, title: mottainai-pawaanpu, detail: ["Proxy of the isolation,", list of the domains], at: [3, 3], main: true}
  - {id: net, title: Internet, detail: ["DNS, NTP and others,", "never the ports 80 and 443"], at: [4, 2]}
  - {id: reg, title: Registries, detail: [Only those in the list], at: [4, 3]}
edges:
  - {from: n1, to: br, both: true}
  - {from: n2, to: br, both: true}
  - {from: n3, to: br, both: true}
  - {from: br, to: ns}
  - {from: ns, to: px, text: "port 3128"}
  - {from: px, to: reg}
{{< /modules >}}

- **Private namespace:** the gateway of the machines isn't the host, but a network namespace with its own firewall. It does the NAT for the permitted traffic. The host sees only one address, `10.77.1.2`.
- **Proxy:** it's [the proxy of the isolation](../../proxy.md) of `mottainai-pawaanpu`, with its list of domains. No other proxy is installed. The firewall refuses the direct connections to the ports 80 and 443, so the machines can't go around it.

## Choose a scenario

Prepare the [network and the proxy](network.md) first, then read [how the virtual machines are created](machines.md): both are the same for all the scenarios. Then choose the cluster:

| Scenario | System | Kubernetes | Network of the pods | Choose it |
| --- | --- | --- | --- | --- |
| [A. k3s](k3s.md) | Ubuntu 26.04 | k3s 1.37.4, one program | Flannel, included | To have a cluster quickly |
| [B. kubeadm](macaroni.md#scenario-b-the-normal-network) | Macaroni OS Terragon | 1.37.3, from the packages of anise | Bridge and routes, with kube-proxy | To see each component, with little memory |
| [C. kubeadm and Cilium](macaroni.md#scenario-c-cilium) | Macaroni OS Terragon | 1.37.3, from the packages of anise | Cilium 1.20.5, with kube-proxy | For the network policies with eBPF |
| [D. kubeadm and kube-ovn](ovn.md#scenario-d-kube-ovn) | Macaroni OS Terragon | 1.37.3, from the packages of anise | kube-ovn 1.17.5 on Open vSwitch | For subnets and routers of your projects |
| [E. kubeadm and ovn-kubernetes](ovn.md#scenario-e-ovn-kubernetes) | Macaroni OS Terragon | 1.37.3, from the packages of anise | ovn-kubernetes 1.4.0 on Open vSwitch | For an independent OVN on each node |

The machines with Macaroni OS are persistent, and their cluster starts again [after a reboot](macaroni.md#reboot-the-nodes). Those with k3s last 4 hours.

At the end, [deploy from a workspace](deploy.md) on one of the nodes, as administrator or with only the rights of one project, from your files or from a git repository.

## Memory

The same measure on the five clusters, on the same host. "Used" is `MemTotal - MemAvailable` inside each machine.

| MiB used | A. k3s, Ubuntu | B. Bridge | C. Cilium | D. kube-ovn | E. ovn-kubernetes |
| --- | --- | --- | --- | --- | --- |
| Control plane, cluster without applications | 862 | 737 | 1014 | 948 | 933 |
| Each node, cluster without applications | 199 – 352 | 294 | 586 – 591 | 361 – 370 | 430 – 438 |
| Control plane, with the example | 864 | 772 | 1109 | 967 | 1034 |
| Each node, with the example | 235 – 379 | 317 – 328 | 548 – 552 | 378 – 395 | 448 – 486 |
| **The three machines, with the example** | **1478** | **1417** | **2209** | **1740** | **1968** |

What the host gives to them:

| MiB | A | B | C | D | E |
| --- | --- | --- | --- | --- | --- |
| Assigned in the flavors | 3584 | 4096 | 4096 | 4096 | 4096 |
| Used by the three QEMU processes, with the example | 3756 | 3465 | 4299 | 4127 | 4274 |

The biggest processes, with the example, only with their private memory:

| Process, MiB | A | B | C | D | E |
| --- | --- | --- | --- | --- | --- |
| Control plane | `k3s-server` 490 | `kube-apiserver` 209, `kube-controller-manager` 60, `etcd` 32, `kube-scheduler` 18 | 323, 64, 46, 26 | 272, 60, 42, 20 | 269, 58, 37, 22 |
| Kubelet, on each node | In `k3s-agent`, 44 | 28 – 36 | 33 – 39 | 28 – 36 | 28 – 36 |
| Network, on each node | In `k3s-agent` | `kube-proxy` 14 – 17 | `cilium-agent` 95 – 107, `cilium-envoy` 11 – 14, `kube-proxy` 15 – 17 | `kube-ovn-daemon` 46 – 49, `kube-proxy` 15 – 17 | `ovnkube` 105 – 108, `ovn-controller` 8, `kube-proxy` 16 |
| Network, once | – | – | `cilium-operator` 51 | `kube-ovn-controller` 54 | `ovnkube-cluster-manager` 50 |
| `mottainai-pawaanpu`, on each node | Less than 8 | 10 – 23 | 12 – 30 | 12 – 25 | 13 – 32 |

- **B uses the least memory**, but doesn't apply the network policies. Among the networks that do, on Macaroni OS kube-ovn uses the least: about 110 MiB more than B for each machine. ovn-kubernetes adds 180, Cilium 260.
- **Count what QEMU uses, not what the machine uses.** The page cache of the machines also takes memory of the host, up to the assigned value and a little more.
- **For the disk**, the three persistent machines take 8.6 GB with B, D and E, and about 13 GB with Cilium, that downloads its images. Those with `--ttl` take only the differences.
- **The values are of a single run.** Two identical machines differed by up to 150 MiB, depending on the cache. Use them to compare the solutions, not as minimum requirements.

## The files

They're in [`integrations/examples/kubernetes`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/examples/kubernetes):

| File | Use |
| --- | --- |
| `k8s-net`, `k8s-net.nft` | Bridge, namespace, firewall and NAT |
| `images.yml` | Isolation profile with the permitted registries |
| `build.sh`, `setup.sh`, `k8s-node`, `flavors.yml` | Scenario A |
| `terragon/` | Scenarios from B to E |
| `config.yml` | Configuration of the daemon in the machines, for all the scenarios |
| `hello.yml`, `policy.yml` | The example application and its network policy |
| `git-deploy` | Deploys the manifests of a git repository |

**Who enters a machine is `root`**, unless you assign the profile `deploy`. Use these clusters for tests, not for production: there's one control plane, and no copy of the data.
