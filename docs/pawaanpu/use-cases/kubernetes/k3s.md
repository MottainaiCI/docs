---
title: "Scenario A: k3s on Ubuntu"
linkTitle: "3A. k3s on Ubuntu"
---

Create the cluster with [k3s](https://k3s.io), a certified Kubernetes in one program. From the image to the first application it takes less than two minutes.

You need the [network and the proxy](network.md), and the [host with its certificates](machines.md) of the previous page, that explains each step of the creation of the machines.

{{< modules "What runs on each machine" >}}
columns: 3
zones:
  - {title: k8s-1, at: [1, 1, 1, 2]}
  - {title: k8s-2, at: [2, 1, 2, 2]}
  - {title: k8s-3, at: [3, 1, 3, 2]}
nodes:
  - {id: a, title: k3s server, detail: ["API, scheduler,", database and kubelet], at: [1, 1], main: true}
  - {id: b, title: k3s agent, detail: [Kubelet and containerd], at: [2, 1]}
  - {id: c, title: k3s agent, detail: [Kubelet and containerd], at: [3, 1]}
  - {id: fa, title: Pods, detail: [10.42.0.0/24], at: [1, 2]}
  - {id: fb, title: Pods, detail: [10.42.2.0/24], at: [2, 2]}
  - {id: fc, title: Pods, detail: [10.42.1.0/24], at: [3, 2]}
edges:
  - {from: b, to: a}
  - {from: fa, to: fb, both: true}
  - {from: fb, to: fc, both: true}
{{< /modules >}}

The agents connect to the API of the server, `10.77.0.11:6443`. The pods of different machines talk through the VXLAN network of Flannel.

## 1. Build the image

Collect the programs, then build the image as in [the other use case with Ubuntu](../github-actions.md#1-build-the-image):

```console
$> mkdir -p ~/k8s-image/files
$> cp mottainai-pawaanpu pawaanpuctl contrib/systemd/mottainai-pawaanpu.service \
     contrib/systemd/pawaanpu-provision.service ~/k8s-image/files/
$> examples=$PWD/integrations/examples/kubernetes
$> cd ~/k8s-image
$> $examples/build.sh files kubernetes.qcow2
resolute-server-cloudimg-amd64.img: OK
k3s: OK
PAWAANPU IMAGE READY
image: kubernetes.qcow2
file format: qcow2
virtual size: 20 GiB (21474836480 bytes)
disk size: 889 MiB
...
```

It takes about 2 minutes.

## 2. Define the machines

If you followed [the previous page](machines.md#4-define-a-flavor-for-each-node), the flavors are already there. Otherwise add the sections of [`flavors.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/flavors.yml) to the configuration of `pawaanpu-hostd`, and restart it. This is the first machine:

```yaml
vms:
  max_per_user: 3 # Default 2.
flavors:
  k8s-1:
    type: qemu
    description: Node 1 of the Kubernetes cluster
    qemu:
      image: /var/lib/pawaanpu-hostd/images/kubernetes.qcow2
      cpus: 2
      memory: 1536
      args:
        - -netdev
        - tap,id=lan,ifname=k8s-tap1,script=no,downscript=no
        - -device
        - virtio-net-pci,netdev=lan,mac=52:54:00:77:00:01
```

- **`args`** adds a network card connected to the bridge. The option `network` of the flavor remains `none`, because `user` would give another exit without the firewall.
- **There's a flavor for each machine**, because every card needs a different MAC address on the common bridge. QEMU gives to all the machines the same one, `52:54:00:12:34:56`, if you don't choose it. The last digit is also the number of the machine: the image uses it for the name and the address.
- **`max_per_user`** permits the third machine.

## 3. Create the machines

```console
$> for n in 1 2 3; do pawaanpuctl guest create k8s-$n --ttl 4h > vm$n & done; wait
$> pawaanpuctl guest list
ID              STATE    HEALTHY  OWNER  EXPIRES              ADDRESSES   CPU     DISK          ACTIONS
k8s-1-57aa2d09  running  true     alice  2026-12-31 12:41:25  10.77.0.11  1.19/2  2.0/18.2 GiB  drain,undrain,renew,share,destroy
k8s-2-8afd23f6  running  true     alice  2026-12-31 12:41:25  10.77.0.12  1.84/2  2.0/18.2 GiB  drain,undrain,renew,share,destroy
k8s-3-ee396ad5  running  true     alice  2026-12-31 12:41:25  10.77.0.13  1.42/2  2.0/18.2 GiB  drain,undrain,renew,share,destroy
$> vm1=$(cat vm1) vm2=$(cat vm2) vm3=$(cat vm3)
```

They're ready in 20 seconds. Look at the network from the first one. The names work, the other machines answer, and a direct connection to a site is refused:

```console
$> mkdir empty
$> pawaanpuctl --guest $vm1 run --workspace-from empty -- ip -br addr
lo               UNKNOWN        127.0.0.1/8 ::1/128 
lan0             UP             10.77.0.11/24 
$> pawaanpuctl --guest $vm1 run --workspace-from empty -- ping -c1 k8s-2
64 bytes from k8s-2 (10.77.0.12): icmp_seq=1 ttl=64 time=0.877 ms
$> pawaanpuctl --guest $vm1 run --workspace-from empty -- curl -sS https://registry-1.docker.io/v2/
curl: (7) Failed to connect to registry-1.docker.io port 443 after 2530 ms: Could not connect to server
```

## 4. Start the cluster

The nodes recognize each other with a shared password. Pass it as a [secret](../../secrets.md), so that it doesn't appear among the arguments of the processes:

```console
$> openssl rand -hex 32 > token
$> pawaanpuctl --guest $vm1 run --workspace-from empty --secret-env K3S_TOKEN=token -- k8s-node server
Created symlink '/etc/systemd/system/multi-user.target.wants/k3s.service' → '/etc/systemd/system/k3s.service'.
$> for vm in $vm2 $vm3; do \
     pawaanpuctl --guest $vm run --workspace-from empty --secret-env K3S_TOKEN=token -- k8s-node agent & done; wait
$> pawaanpuctl --guest $vm1 run --workspace-from empty -- kubectl get nodes -o wide
NAME    STATUS   ROLES           AGE   VERSION        INTERNAL-IP   EXTERNAL-IP   OS-IMAGE             KERNEL-VERSION             CONTAINER-RUNTIME
k8s-1   Ready    control-plane   18s   v1.37.4+k3s1   10.77.0.11    <none>        Ubuntu 26.04.1 LTS   7.0.0-48-generic (amd64)   containerd://2.3.8-k3s1
k8s-2   Ready    <none>          3s    v1.37.4+k3s1   10.77.0.12    <none>        Ubuntu 26.04.1 LTS   7.0.0-48-generic (amd64)   containerd://2.3.8-k3s1
k8s-3   Ready    <none>          3s    v1.37.4+k3s1   10.77.0.13    <none>        Ubuntu 26.04.1 LTS   7.0.0-48-generic (amd64)   containerd://2.3.8-k3s1
```

The server takes 16 seconds, the two agents together 18. [`k8s-node`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/k8s-node) writes the configuration of k3s: the address, the card for Flannel and the proxy, that only containerd uses. It also disables Traefik and the metrics server, to save memory.

To add another node, repeat the command with `agent` on a new machine.

## 5. Use it and remove it

Now [deploy an application](deploy.md). k3s also includes a controller for the network policies: [the example](deploy.md#network-policies) works without Cilium.

```console
$> for vm in $vm1 $vm2 $vm3; do pawaanpuctl guest destroy $vm; done
$> sudo k8s-net stop
```

| Problem | Solution |
| --- | --- |
| `k8s-node agent` doesn't finish | The agent doesn't reach the server or the token is different. Read `journalctl -u k3s` in the machine. |
| Pods in `ImagePullBackOff` | The registry isn't in the list: see [the log of the proxy](network.md#4-when-an-image-doesnt-arrive). |
