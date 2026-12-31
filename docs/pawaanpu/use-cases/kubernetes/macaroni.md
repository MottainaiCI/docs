---
title: "Scenarios B to E: kubeadm on Macaroni OS"
linkTitle: "3B, 3C. Macaroni OS and Cilium"
---

Create the cluster with [Macaroni OS](https://www.macaronios.org) Terragon, where Kubernetes, containerd and the tools of Cilium are packages of `anise`. The system starts with OpenRC, without systemd. The machines are persistent: the cluster starts again by itself after a reboot.

This page creates the image and the machines, that are the same for four networks of the pods. It then continues with the bridge and with Cilium. The networks with OVN are in [the next page](ovn.md).

`anise` installs the packages in a directory, that becomes the disk of the machines. No installer and no ISO are needed.

You need the [network and the proxy](network.md), [`pawaanpu-hostd` with its certificates](machines.md), and a host with `anise`, `mkfs.ext4` and `qemu-img`.

{{< flow "From the packages to the machine" >}}
- title: Packages
  detail: anise downloads them from the repositories of Macaroni.
- title: Directory
  detail: It contains the system, its configuration and Pawaanpu.
- title: File system
  detail: mkfs.ext4 creates it from the directory, without partitions.
- title: qcow2
  detail: It's the common base of the three nodes.
- title: QEMU
  detail: It starts the kernel directly, or the bootloader of the disk.
{{< /flow >}}

## 1. Build the image

Collect the programs, then build it as root:

```console
$> mkdir -p ~/terragon/files
$> cp mottainai-pawaanpu pawaanpuctl ~/terragon/files/
$> cp contrib/openrc/mottainai-pawaanpu.initd ~/terragon/files/
$> sudo integrations/examples/kubernetes/terragon/build.sh ~/terragon/files ~/terragon
...
🎊 All done.
Cleaned:  137 packages.
...
```

In `~/terragon` you find `kernel`, `initramfs` and `terragon.qcow2`. The directory `root`, the file `disk.raw` and the two `.tgz` are only needed to build again more quickly.

It takes about 2 minutes, and the image is 823 MiB. Without the packages of the networks with OVN, the last ones in the list, it's smaller. The script uses the repositories of your host, in `/etc/anise/repos.conf.d`. For another directory set `ANISE_REPOS`.

What it does, in this order:

1. Installs the [packages](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/terragon/packages) with a configuration of `anise` whose `rootfs` is the directory. The packages of the host don't change.
2. Copies the kernel and the initramfs outside, for QEMU.
3. Adds the [configuration of the nodes](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/examples/kubernetes/terragon/etc), the services of OpenRC, `mottainai-pawaanpu` and `k8s-node`.
4. Creates a file system from the directory, without mounting it, and compresses it in the qcow2.

| Packages | For |
| --- | --- |
| `kernel-6.12/macaroni-full`, `kernel-6.12/macaroni-initramfs` | The start |
| `sys-cluster/kubeadm`, `kubelet`, `kubectl` | Kubernetes 1.37.3 |
| `app-emulation/containerd`, `app-emulation/runc` | The containers |
| `net-misc/cni-plugins` | The network of the pods in the scenario B |
| `sys-cluster/cilium-cli` | The scenario C |
| `net-misc/openvswitch`, `net-misc/ovn` | The scenarios D and E |
| `sys-cluster/kube-ovn` | The scenario D |
| `sys-cluster/ovn-kubernetes`, `sys-cluster/ovn-k8s-cni-overlay` | The scenario E |

Copy the three files to the host of the machines:

```console
$> sudo install -m 0644 ~/terragon/terragon.qcow2 ~/terragon/kernel ~/terragon/initramfs /var/lib/pawaanpu-hostd/images/
```

## 2. Create the machines

Add the sections of [`terragon/flavors.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/terragon/flavors.yml) to the configuration of `pawaanpu-hostd`, and restart it. Compared with [k3s](k3s.md#2-define-the-machines), QEMU also receives the kernel. The disk can also [start with its own bootloader](#alternative-start-with-the-bootloader-of-the-machine):

```yaml
      args:
        - -kernel
        - /var/lib/pawaanpu-hostd/images/kernel
        - -initrd
        - /var/lib/pawaanpu-hostd/images/initramfs
        - -append
        - root=/dev/vda rootfstype=ext4 console=ttyS0 net.ifnames=0 cgroup_no_v1=all
```

- **`cgroup_no_v1=all`**: the initramfs mounts the old cgroups, and kubeadm refuses them. With this option only the version 2 remains.
- **`net.ifnames=0`**: the card is always `eth0`, the name in the configuration.
- **`mac=`**: QEMU gives the same address, `52:54:00:12:34:56`, to the first card of every machine. On a common bridge three equal addresses don't work, so each flavor has its own. The image also uses the last digit as the number of the node, for its name and its IP address: no DHCP server is needed.

### Alternative: start with the bootloader of the machine

With the method above QEMU receives the kernel from the host. It's useful for debugging, and to try a kernel without modifying the image. For nodes that you keep, the disk can also start by itself, as on a real computer: GRUB, and an initrd created by `macaronictl`.

| | Kernel from QEMU | Bootloader in the disk |
| --- | --- | --- |
| Choose it to | Debug the start, and test new or experimental kernels | Have nodes as in an installation, and update their kernel from inside |
| Files on the host | `terragon.qcow2`, `kernel`, `initramfs` | Only `terragon-grub.qcow2` |
| Disk | A file system without partitions | GPT, with GRUB for BIOS and for UEFI |
| Initrd | The ready one of Macaroni, 21 MiB | Created by `macaronictl` with dracut, 8 MiB |
| Change the kernel | Replace the files on the host, for all the nodes | In each node, with the return to the previous one |
| Change the options of the kernel | `-append` in the flavor | `/etc/boot.conf` in the machine |
| Creation with `--ttl` | 10 – 12 s | 9 – 10 s with BIOS, 13 s with UEFI |

Create the second disk after `build.sh`, from the same directory. It takes about 1 minute and a half, and needs `/dev/kvm`:

```console
$> sudo integrations/examples/kubernetes/terragon/bootloader.sh ~/terragon
...
Creating initrd image /boot/initramfs-vanilla-x86_64-6.12.108-macaroni...DONE
  Macaroni - kernel-vanilla-x86_64-6.12.108-macaroni [default]
Updated /boot/grub/grub.cfg
Installing for i386-pc platform.
Installation finished. No error reported.
mkfs.fat 4.1 (2017-01-24)
Installing for x86_64-efi platform.
Installation finished. No error reported.
✔  Boot configuration is valid.
install-bootloader: done
...
$> sudo install -m 0644 ~/terragon/terragon-grub.qcow2 /var/lib/pawaanpu-hostd/images/
```

The script adds the packages `sys-boot-2/grub`, `sys-fs/dosfstools`, `sys-kernel/dracut` and `app-admin/macaronictl`, and creates the partitions. Then it starts the disk one time with the kernel outside, and in that machine [`install-bootloader`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/terragon/install-bootloader) executes:

```console
$> macaronictl kernel geninitrd --all --purge --boot-update
$> grub-install --target=i386-pc /dev/vda
$> mkfs.vfat -F 32 -n EFI /dev/vda2
$> mount /boot/efi
$> grub-install --target=x86_64-efi --efi-directory=/boot/efi --removable
$> umount /boot/efi
$> macaronictl boot check
```

The menu comes from [`boot.conf`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/terragon/boot.conf), that contains the two options explained above:

```text
"Macaroni" {
	kernel kernel[-v]
	initrd initramfs[-v]
	params root=auto rootfstype=auto net.ifnames=0 cgroup_no_v1=all
}
```

In the three flavors change `image`, and remove `-kernel`, `-initrd` and `-append` with their values. Only the network card remains:

```yaml
    qemu:
      image: /var/lib/pawaanpu-hostd/images/terragon-grub.qcow2
      cpus: 2
      memory: 2048
      args:
        - -netdev
        - tap,id=lan,ifname=k8s-tap1,script=no,downscript=no
        - -device
        - virtio-net-pci,netdev=lan,mac=52:54:00:77:00:01
```

The machine starts with BIOS, the default of QEMU. The rest of the guide doesn't change. After the creation you see who started the kernel:

```console
$> node $vm1 -- cat /proc/cmdline
BOOT_IMAGE=/boot/kernel-vanilla-x86_64-6.12.108-macaroni console=tty0 console=ttyS0,115200n8 root=LABEL=terragon rootfstype=ext4 net.ifnames=0 cgroup_no_v1=all rand_id=…
```

#### Start with UEFI

The same disk also starts with UEFI. Add only the path of the firmware to the flavor, next to `image`:

```yaml
    qemu:
      image: /var/lib/pawaanpu-hostd/images/terragon-grub.qcow2
      firmware: /usr/share/edk2-ovmf/OVMF_CODE.fd
```

The firmware is in the package `sys-firmware/edk2-ovmf-bin` on Macaroni, and in `ovmf` on Debian and Ubuntu, where the path is different: look for it with `find /usr/share -iname '*OVMF*'`. Use a file without `secboot` in the name: GRUB and the kernel aren't signed.

Verify how the machine started, and look at the disk:

```console
$> node $vm1 -- cat /sys/firmware/efi/fw_platform_size
64
$> node $vm1 -- lsblk -o NAME,SIZE,FSTYPE,LABEL /dev/vda
NAME    SIZE FSTYPE LABEL
vda      12G
|-vda1    1M
|-vda2   64M vfat   EFI
`-vda3 11.9G ext4   terragon
```

| Partition | With BIOS | With UEFI |
| --- | --- | --- |
| `vda1`, 1 MiB | The code of GRUB | Not used |
| `vda2`, `EFI` | Not used | GRUB, in `EFI/BOOT/BOOTX64.EFI` |
| `vda3`, `terragon` | The system, the kernels and the menu | The same |

- **`--removable`** puts GRUB in the path that every firmware looks for. The machine then doesn't depend on the variables of UEFI, and the same image is good for all the nodes.
- **`/boot/efi` isn't mounted at the start**, because the menu and the kernels are in `/boot`. Mount it only to update GRUB.
- **To change from BIOS to UEFI**, or back, change `firmware`: the image remains the same.

#### Try a new kernel in a node

The machine must be persistent. After the installation of another kernel with its modules, create its initrd. Then choose the one to keep, and try the other for a single start:

```console
$> node $vm1 -- macaronictl kernel geninitrd --all --purge --boot-update
$> node $vm1 -- macaronictl boot set-default kernel-vanilla-x86_64-6.12.108-macaroni
$> node $vm1 -- macaronictl boot attempt kernel-vanilla-x86_64-6.18.49-macaroni
  Macaroni - kernel-vanilla-x86_64-6.18.49-macaroni [attempt]
  Macaroni - kernel-vanilla-x86_64-6.12.108-macaroni [default]
Updated /boot/grub/grub.cfg
$> pawaanpuctl guest reboot $vm1
$> node $vm1 -- kubectl get nodes -o wide --no-headers
k8s-1   Ready   control-plane   2m22s   v1.37.3   10.77.0.11   <none>   Macaroni OS Linux   6.18.49-macaroni (amd64)   containerd://2.4.4
$> node $vm1 -- macaronictl boot success
  Macaroni - kernel-vanilla-x86_64-6.18.49-macaroni [default]
  Macaroni - kernel-vanilla-x86_64-6.12.108-macaroni
Updated /boot/grub/grub.cfg
```

- **`set-default` is necessary**: `geninitrd` makes the most recent kernel the default.
- **Without `boot success`**, the next reboot returns to the previous kernel.
- **If the new kernel doesn't start**, the machine returns by itself to the previous one: `attempt` adds `panic=10`. With an initrd damaged on purpose, the node answered again after 23 – 30 seconds, instead of 13 – 15.
- **If it stops without a panic**, `pawaanpu-hostd` waits for 2 minutes, then turns the machine off with the state `failed`. Execute `pawaanpuctl guest start $vm1`: the previous kernel starts. It happens for example with UEFI, when GRUB can't load an empty initrd and remains in its menu.
- **The repositories of Macaroni aren't in the list of the proxy.** To install a kernel with `anise` inside a node, add their domain to [`images.yml`](network.md). In our test we sent the files with the workspace.

We tested this alternative with one node and the network of the scenario B, with BIOS and with UEFI. The change to Linux 6.18.49 was made with BIOS; with UEFI we used a copy of 6.12.108 with another name.

To see the messages of the kernel from the first moment, with both methods, add `earlyprintk=serial,ttyS0,115200` to its options. They arrive in `console.log`, in the directory of the machine.

### Persistent or temporary

[What happens at the creation](machines.md#6-create-the-machines) is the same for all the scenarios. Create the machines with `--persistent`, to keep the cluster:

```console
$> for n in 1 2 3; do pawaanpuctl guest create terragon-$n --persistent > vm$n & done; wait
$> vm1=$(cat vm1) vm2=$(cat vm2) vm3=$(cat vm3)
$> mkdir empty
$> node() { vm=$1; shift; pawaanpuctl --guest $vm run --workspace-from empty "$@"; }
```

**For a test use `--ttl 4h` instead of `--persistent`.** The machines disappear by themselves after 4 hours, also if you forget them. They start sooner and take less space, because their disks contain only the differences from the image.

| | `--persistent` | `--ttl 4h` |
| --- | --- | --- |
| End | When you destroy it | After 4 hours, or before if you destroy it |
| Disk | A complete copy of the image, about 2.6 GB for each node, that becomes more than 4 GB with Cilium | Only the differences |
| Creation | About 1 minute for three machines | A few seconds |
| Reboot, and restart of the host | The cluster starts again | The cluster is lost |
| In the configuration | `persistent` in `manage.access`, and `max_persistent_per_user: 3` | `flavors` in `manage.access` |

The other actions on these machines are in [Persistent virtual machines](../../getting-started/persistent-vms.md).

`pawaanpuctl guest list` shows [the address, the load and the disk](../../getting-started/vm-flavors.md#addresses-cpu-and-disk) of each node.

### The services of the nodes

`k8s-node` enables the services with `rc-update`, so OpenRC starts them at each start of the machine. The files are in [`terragon/etc/init.d`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/examples/kubernetes/terragon/etc/init.d):

| Service | Scenario | Nodes | Use |
| --- | --- | --- | --- |
| `containerd`, `kubelet` | All | All | From the packages. The kubelet then starts the control plane and `kube-proxy`. |
| `power-button` | All | All | Turns off the machine in order, when `pawaanpu-hostd` stops or reboots it. |
| `k8s-pods` | B | All | Routes to the pods of the other nodes, and NAT. |
| `shared-mounts` | C | All | Shares the mounts, and mounts `/sys/fs/bpf`. |
| `ovsdb-server`, `ovs-vswitchd`, `ovn-controller` | D, E | All | From the packages: Open vSwitch and OVN. |
| `ovn-central` | D, E | The first in D, all in E | From the packages: the databases of OVN. |
| `kube-ovn-controller` | D | The first | Translates the resources of the cluster for OVN. |
| `kube-ovn-daemon` | D | All | Connects the pods. |
| `br-ex` | E | All | Bridge with the card of the node. |
| `ovnkube-cluster-manager` | E | The first | Gives a network to each node. |
| `ovnkube` | E | All | Connects the pods. |

`supervise-daemon` starts the last ones again if they stop. For instance, the kubelet has to wait for its configuration, and `ovnkube` for the API server.

Now choose the network of the pods. To try another one, destroy the machines and create them again.

## Scenario B: the normal network

The plugins of `net-misc/cni-plugins` connect the pods of a machine to a bridge. The routes on each node lead to the pods of the others, without tunnels:

{{< modules "The network of the pods, with bridge and routes" >}}
columns: 3
nodes:
  - {id: a, title: Pods of k8s-1, detail: [10.244.1.0/24], at: [1, 1]}
  - {id: b, title: Pods of k8s-2, detail: [10.244.2.0/24], at: [2, 1]}
  - {id: c, title: Pods of k8s-3, detail: [10.244.3.0/24], at: [3, 1]}
  - {id: ra, title: Routes of k8s-1, detail: [cni0 and eth0], at: [1, 2]}
  - {id: rb, title: Routes of k8s-2, detail: [cni0 and eth0], at: [2, 2]}
  - {id: rc, title: Routes of k8s-3, detail: [cni0 and eth0], at: [3, 2]}
edges:
  - {from: a, to: ra}
  - {from: b, to: rb}
  - {from: c, to: rc}
  - {from: ra, to: rb, both: true}
  - {from: rb, to: rc, both: true}
{{< /modules >}}

Start the first node:

```console
$> node $vm1 -- k8s-node init bridge
[init] Using Kubernetes version: v1.37.3
[preflight] Running pre-flight checks
[preflight] Pulling images required for setting up a Kubernetes cluster
...
[kubelet-check] The kubelet is healthy after 2.893408ms
[control-plane-check] kube-controller-manager is healthy after 15.762627ms
[control-plane-check] kube-scheduler is healthy after 30.947307ms
[control-plane-check] kube-apiserver is healthy after 6.503853757s
...
[addons] Applied essential addon: CoreDNS
[addons] Applied essential addon: kube-proxy

Your Kubernetes control-plane has initialized successfully!
```

kubeadm creates a command for the other nodes. It contains a password, so pass it as a [secret](../../secrets.md):

```console
$> node $vm1 -- kubeadm token create --print-join-command > join
$> for vm in $vm2 $vm3; do node $vm --secret-env JOIN=join -- k8s-node join bridge & done; wait
...
This node has joined the cluster:
* Certificate signing request was sent to apiserver and a response was received.
* The Kubelet was informed of the new secure connection details.
$> node $vm1 -- kubectl get nodes
NAME    STATUS   ROLES           AGE     VERSION
k8s-1   Ready    control-plane   5m26s   v1.37.3
k8s-2   Ready    <none>          5m4s    v1.37.3
k8s-3   Ready    <none>          5m5s    v1.37.3
```

The first node takes 50 seconds, for the images. The nodes are `NotReady` for the first seconds. Then [deploy an application](deploy.md).

**This network doesn't apply the network policies**, and Kubernetes doesn't warn you: see [the comparison](deploy.md#network-policies).

## Scenario C: Cilium

[Cilium](https://cilium.io) replaces the bridge with programs in the kernel, eBPF. It connects the nodes with a VXLAN tunnel and applies the network policies.

{{< modules "What Cilium adds to each node" >}}
columns: 3
zones:
  - {title: Each node, at: [1, 1, 2, 2]}
nodes:
  - {id: p, title: Pods, detail: [Addresses from Cilium], at: [1, 1]}
  - {id: k, title: eBPF in the kernel, detail: ["Traffic of the pods,", network policies], at: [1, 2], main: true}
  - {id: a, title: cilium-agent, detail: [Loads the programs], at: [2, 2]}
  - {id: e, title: cilium-envoy, detail: [Rules on HTTP], at: [2, 1]}
  - {id: o, title: Other nodes, detail: [VXLAN], at: [3, 1]}
  - {id: api, title: API of Kubernetes, detail: [Policies and pods], at: [3, 2]}
edges:
  - {from: p, to: k, both: true}
  - {from: a, to: k}
  - {from: api, to: a}
{{< /modules >}}

Start the nodes as before, with `cilium` instead of `bridge`:

```console
$> node $vm1 -- k8s-node init cilium
$> node $vm1 -- kubeadm token create --print-join-command > join
$> for vm in $vm2 $vm3; do node $vm --secret-env JOIN=join -- k8s-node join cilium & done; wait
```

They remain `NotReady`, because there's still no network. Install it:

```console
$> node $vm1 -- k8s-node cilium
ℹ️  Using Cilium version 1.20.5
🔮 Auto-detected cluster name: kubernetes
🔮 Auto-detected kube-proxy has been installed
    /¯¯\
 /¯¯\__/¯¯\    Cilium:             OK
 \__/¯¯\__/    Operator:           OK
 /¯¯\__/¯¯\    Envoy DaemonSet:    OK
 \__/¯¯\__/    Hubble Relay:       disabled
    \__/       ClusterMesh:        disabled

DaemonSet              cilium                   Desired: 3, Ready: 3/3, Available: 3/3
DaemonSet              cilium-envoy             Desired: 3, Ready: 3/3, Available: 3/3
Deployment             cilium-operator          Desired: 1, Ready: 1/1, Available: 1/1
...
Cluster Pods:          2/2 managed by Cilium
```

The chart comes from `helm.cilium.io` and the images from `quay.io`, through the proxy. From the first node to this point it takes about 3 and a half minutes. While the images arrive, the command also shows errors such as `pods of DaemonSet cilium are not ready`.

`k8s-node cilium` executes this command, that you can also use with other options:

```console
$> cilium install --version 1.20.5 --set operator.replicas=1 \
     --set kubeProxyReplacement=false --set socketLB.enabled=false \
     --set ipam.operator.clusterPoolIPv4PodCIDRList=10.244.0.0/16
```

### The addresses of the pods: the cluster pool

Cilium uses the mode `cluster-pool`: the operator divides one network, the pool, and gives a part of it to each node. The agent of the node then gives the addresses to its pods.

{{< modules "From the pool to the pod" >}}
columns: 3
nodes:
  - {id: p, title: Cluster pool, detail: [10.244.0.0/16], at: [1, 1], main: true}
  - {id: o, title: cilium-operator, detail: ["One /24 for", each node], at: [2, 1]}
  - {id: n, title: CiliumNode k8s-1, detail: [10.244.0.0/24], at: [3, 1]}
  - {id: a, title: Pod, detail: [10.244.0.192], at: [3, 2]}
edges:
  - {from: p, to: o}
  - {from: o, to: n}
  - {from: n, to: a}
{{< /modules >}}

After the installation, look at the pool:

```console
$> node $vm1 -- cilium config view | grep -E 'cluster-pool|^ipam '
cluster-pool-ipv4-cidr                            10.244.0.0/16
cluster-pool-ipv4-mask-size                       24
ipam                                              cluster-pool
```

With these values the pool is enough for 256 nodes, and each node for 254 addresses. Some are for Cilium itself.

What each node received is in its `CiliumNode`:

```console
$> node $vm1 -- kubectl get ciliumnodes
NAME    CILIUMINTERNALIP   INTERNALIP   AGE
k8s-1   10.244.0.51        10.77.0.11   24s
$> node $vm1 -- kubectl get ciliumnodes -o custom-columns='NODE:.metadata.name,PODS:.spec.ipam.podCIDRs[*]'
NODE    PODS
k8s-1   10.244.0.0/24
```

And the addresses in use on a node, with their owner:

```console
$> node $vm1 -- kubectl -n kube-system exec ds/cilium -c cilium-agent -- cilium-dbg status --verbose | sed -n '/^IPAM/,/^IPv4 BIG/p'
IPAM:                   IPv4: 4/254 allocated from 10.244.0.0/24,
Allocated addresses:
  10.244.0.192 (kube-system/coredns-559f6c778d-4tj6f)
  10.244.0.51 (router)
  10.244.0.54 (health)
  10.244.0.96 (kube-system/coredns-559f6c778d-rv62r)
...
$> node $vm1 -- kubectl get ciliumendpoints -A
NAMESPACE     NAME                       SECURITY IDENTITY   ENDPOINT STATE   IPV4           IPV6
kube-system   coredns-559f6c778d-4tj6f   278                 ready            10.244.0.192
kube-system   coredns-559f6c778d-rv62r   278                 ready            10.244.0.96
```

This output comes from a cluster with only the first node. With three nodes there is a line for each one, with its own `/24`.

`kubectl get nodes -o yaml` also shows a `podCIDR`. Kubernetes calculates it on its own and Cilium doesn't use it in this mode: trust the `CiliumNode`.

#### Add a network to the pool

When the pool ends, the new nodes remain without a network in the column `PODS`, and their pods don't start. Add a second network:

```console
$> node $vm1 -- env HTTPS_PROXY=http://10.77.0.1:3128 NO_PROXY=10.0.0.0/8 \
     cilium upgrade --version 1.20.5 --reuse-values \
     --set 'ipam.operator.clusterPoolIPv4PodCIDRList={10.244.0.0/16,10.245.0.0/16}'
$> node $vm1 -- kubectl -n kube-system rollout restart deploy/cilium-operator
$> node $vm1 -- cilium config view | grep cluster-pool-ipv4-cidr
cluster-pool-ipv4-cidr                            10.244.0.0/16 10.245.0.0/16
```

The restart of the operator is necessary: it reads the pool only at the start. In our test the nodes that were waiting received a network of `10.245.0.0/16` a few seconds later, and the others kept theirs.

- **Only add networks.** Don't change or remove those in use, nor the size of the part of each node: the existing pods would lose their addresses.
- **Keep them separate** from the network of the nodes, `10.77.0.0/24`, from that of the services, `10.96.0.0/12`, and from your other networks.
- **`kube-proxy` knows only the first network**, the `podSubnet` of kubeadm. Add the second one to `clusterCIDR` in its ConfigMap, otherwise it hides the address of those pods when they use a service.

It's simpler to choose the size before the installation: `--set ipam.operator.clusterPoolIPv4MaskSize=25` gives fewer addresses to each node and serves twice the nodes.

### What Cilium needs from the system

- **Shared mounts.** With systemd they already are, with OpenRC they aren't. The service `shared-mounts` shares them and mounts `/sys/fs/bpf`, before the kubelet. Without it, the pods of Cilium stop with `path "/sys/fs/bpf" is mounted on "/sys" but it is not a shared mount`.
- **kube-proxy remains.** Cilium can replace it, but only with a kernel that describes its types (`CONFIG_DEBUG_INFO_BTF`). The kernels 6.12.108 and 6.18.49 of Macaroni don't: the agent repeats `no BTF found for kernel version 6.12.108-macaroni: not supported`, and the pods don't start. With such a kernel, use `--set kubeProxyReplacement=true --set k8sServiceHost=10.77.0.11 --set k8sServicePort=6443`.

### Verify it

```console
$> node $vm1 -- kubectl -n kube-system exec ds/cilium -c cilium-agent -- cilium-dbg status
Kubernetes:              Ok         1.37 (v1.37.3) [linux/amd64]
KubeProxyReplacement:    False   
Cilium:                  Ok   1.20.5 (v1.20.5-15012141)
IPAM:                    IPv4: 5/254 allocated from 10.244.0.0/24, 
Routing:                 Network: Tunnel [vxlan]   Host: Legacy
Masquerading:            IPTables [IPv4: Enabled, IPv6: Disabled]
...
```

Then try [the network policy](deploy.md#network-policies).

The line `Cluster health` can show `2/3 reachable` for a node that works. In our cluster it did, for some minutes, while all the connections between nodes and pods were successful. Verify the real traffic before looking for a problem.

## Reboot the nodes

Try it before you trust the cluster. Reboot the three machines together, as after a restart of the host:

```console
$> for vm in $vm1 $vm2 $vm3; do pawaanpuctl guest reboot $vm & done; wait
$> node $vm1 -- kubectl get nodes --no-headers
k8s-1   Ready   control-plane   105s   v1.37.3
k8s-2   Ready   <none>          89s    v1.37.3
k8s-3   Ready   <none>          89s    v1.37.3
$> node $vm1 -- kubectl get pods -A --no-headers
default       hello-54b5559968-dktsj          1/1   Running   1 (31s ago)   87s
default       hello-54b5559968-l4lcq          1/1   Running   1 (29s ago)   87s
default       hello-54b5559968-zmdf9          1/1   Running   1 (30s ago)   87s
kube-system   coredns-559f6c778d-gjnv5        1/1   Running   1 (29s ago)   92s
kube-system   coredns-559f6c778d-gtjdd        1/1   Running   1 (29s ago)   92s
kube-system   etcd-k8s-1                      1/1   Running   1 (29s ago)   98s
kube-system   kube-apiserver-k8s-1            1/1   Running   1 (29s ago)   97s
kube-system   kube-controller-manager-k8s-1   1/1   Running   1 (29s ago)   97s
kube-system   kube-proxy-27hll                1/1   Running   1 (31s ago)   89s
kube-system   kube-proxy-fj856                1/1   Running   1 (29s ago)   92s
kube-system   kube-proxy-z8c4b                1/1   Running   1 (30s ago)   89s
kube-system   kube-scheduler-k8s-1            1/1   Running   1 (29s ago)   98s
```

The fifth column, the restarts, is 1 for all: the pods are the same as before, with their containers started again. The result with the four networks, with the example application:

| From the command | B. Bridge | C. Cilium | D. kube-ovn | E. ovn-kubernetes |
| --- | --- | --- | --- | --- |
| The three machines answer | 17 s | 18 s | 19 s | 18 s |
| All nodes `Ready`, all pods running | 44 s | 88 s | 49 s | 44 s |

After each reboot we verified the connections from a pod of each node to the pods on every node, to the service and to the port of the nodes. They all worked, without repairs. With the bridge, wait for a few seconds more: the pods receive new addresses, and until `kube-proxy` knows them the service sometimes answers `No route to host`. In three more reboots, it happened only in the first 2 – 3 seconds after `Ready`.

The machines turn off in order in about 3 seconds, thanks to `power-button`. Without that service, `pawaanpu-hostd` waits for `vms.stop_timeout`, 1 minute, and then turns them off by force. The cluster started again also in that case, but `etcd` risks its last writes.

While the control plane is off, the applications on the other nodes continue to work, but nobody replaces their pods. To maintain the cluster without interruptions, reboot one node at a time, after `kubectl drain`.

## Remove everything

```console
$> for vm in $vm1 $vm2 $vm3; do pawaanpuctl guest destroy $vm; done
$> sudo k8s-net stop
```

## If it doesn't work

| Problem | Solution |
| --- | --- |
| kubeadm refuses cgroups v1 | `cgroup_no_v1=all` is missing in `-append`, or in `/etc/boot.conf` if the disk has its bootloader. |
| kubeadm: `/proc/sys/net/ipv4/ip_forward contents are not set to 1` | `/etc/sysctl.conf` of Macaroni has priority over `sysctl.d`. `build.sh` removes that line. |
| `kubeadm init` stops while it downloads the images | A domain is missing in the list: see [the log of the proxy](network.md#4-when-an-image-doesnt-arrive). |
| The nodes don't come back after a reboot | Look at the services: `node $vm1 -- rc-status default`. Their logs are in `/var/log`. |
| The reboot takes more than 1 minute | The service `power-button` isn't active in the image. |
| `limit of 2 machines of the user reached` | `max_per_user` or `max_persistent_per_user` is less than 3. |
| CoreDNS remains in `ContainerCreating` after a repair of the network | Create its pods again: `kubectl -n kube-system delete pod -l k8s-app=kube-dns`. |
