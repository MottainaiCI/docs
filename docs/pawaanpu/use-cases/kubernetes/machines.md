---
title: "How the virtual machines are created"
linkTitle: "2. The virtual machines"
---

Follow the three nodes from an image to a cluster that is ready to be installed. This page contains all the steps, also those that other guides already explain: the certificates, the flavors, the network cards and what happens at the first boot.

The scenarios differ only in the image and in the memory. Here you find the common part, then each scenario builds its image and starts its cluster.

{{< modules "From one image to three nodes" >}}
columns: 4
zones:
  - {title: "Host, with pawaanpu-hostd", at: [1, 1, 3, 3]}
nodes:
  - {id: img, title: Image, detail: [One file, never modified], at: [1, 2]}
  - {id: f1, title: Flavor k8s-1, detail: ["MAC …:01, k8s-tap1", 1536 MiB], at: [2, 1]}
  - {id: f2, title: Flavor k8s-2, detail: ["MAC …:02, k8s-tap2", 1024 MiB], at: [2, 2]}
  - {id: f3, title: Flavor k8s-3, detail: ["MAC …:03, k8s-tap3", 1024 MiB], at: [2, 3]}
  - {id: q1, title: QEMU, detail: ["k8s-1, 10.77.0.11"], at: [3, 1]}
  - {id: q2, title: QEMU, detail: ["k8s-2, 10.77.0.12"], at: [3, 2]}
  - {id: q3, title: QEMU, detail: ["k8s-3, 10.77.0.13"], at: [3, 3]}
  - {id: a, title: alice, detail: [pawaanpuctl], at: [4, 2], main: true}
edges:
  - {from: img, to: f1}
  - {from: img, to: f2}
  - {from: img, to: f3}
  - {from: f1, to: q1}
  - {from: f2, to: q2}
  - {from: f3, to: q3}
  - {from: a, to: q2, text: vsock}
{{< /modules >}}

| Step | Who does it | How many times |
| --- | --- | --- |
| [1. Prepare the host](#1-prepare-the-host) | Administrator | Once |
| [2. Build the image](#2-build-the-image) | Administrator | Once for each scenario |
| [3. Create the certificates](#3-create-the-certificates) | Administrator | Once |
| [4. Define a flavor for each node](#4-define-a-flavor-for-each-node) | Administrator | Once for each scenario |
| [5. Start pawaanpu-hostd](#5-start-pawaanpu-hostd) | Administrator | Once |
| [6. Create the machines](#6-create-the-machines) | `alice` | For each cluster |

## 1. Prepare the host

You need a Linux host with KVM, about 5 GB of free memory and 15 GB of disk. Install QEMU with `qemu-img`, and the programs `mottainai-pawaanpu`, `pawaanpuctl` and `pawaanpu-hostd`, [from the packages](../../setup.md) or [from the sources](../../build.md).

Check the two devices that the machines use:

```console
$> ls -l /dev/kvm /dev/vhost-vsock
crw-rw-rw- 1 root root 10, 232 Dec 29 21:34 /dev/kvm
crw-rw-rw- 1 root root 10, 241 Dec 29 21:34 /dev/vhost-vsock
```

- **`/dev/kvm`** runs the machines at the speed of the processor. Without it QEMU emulates one, and the cluster is too slow.
- **`/dev/vhost-vsock`** connects the host to the machines without a network. If it's missing, run `sudo modprobe vhost_vsock`.

The service runs as the user `mottainai-pawaanpu`, that must be able to open both. [Create the user](../../setup.md#create-the-user-of-the-commands) if it doesn't exist.

The bridge and the three devices `k8s-tap1`, `k8s-tap2` and `k8s-tap3` must already exist: `k8s-net` creates them in [the previous page](network.md#1-create-the-network).

## 2. Build the image

The image is a disk with the system, the programs of Kubernetes and `mottainai-pawaanpu`. It contains neither a cluster nor certificates, so it's good for all the nodes. Choose one:

| | [k3s on Ubuntu](k3s.md#1-build-the-image) | [kubeadm on Macaroni OS](macaroni.md#1-build-the-image) |
| --- | --- | --- |
| It starts from | The cloud image of Ubuntu 26.04 | The packages of `anise`, in a directory |
| How it's modified | A temporary machine starts one time and cloud-init runs [`setup.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/setup.sh), then it turns off | No machine: `mkfs.ext4` writes the directory in a file system |
| Start | Bootloader in the disk | QEMU receives `kernel` and `initramfs`, or [the bootloader in the disk](macaroni.md#alternative-start-with-the-bootloader-of-the-machine) |
| Init | systemd | OpenRC |
| Files for the host | `kubernetes.qcow2` | `terragon.qcow2`, `kernel`, `initramfs`, or only `terragon-grub.qcow2` |
| Time | About 2 minutes | About 2 minutes |

In both cases the scripts add the same things for Pawaanpu:

1. The programs `mottainai-pawaanpu`, `pawaanpuctl` and `k8s-node`. The last one starts Kubernetes, when you ask.
2. The service that takes the certificates from QEMU at each boot, before the daemon starts: `pawaanpu-provision` with systemd, `PAWAANPU_PROVISION="yes"` with OpenRC.
3. [`config.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/config.yml), with the vsock listener and the commands as `root`, because the machine contains only the cluster.
4. The rule that gives the name and the address to the node, [from its MAC address](#the-identity-of-each-node).

Copy the result where the service can read it. For Ubuntu:

```console
$> sudo install -d -o mottainai-pawaanpu /var/lib/pawaanpu-hostd/images
$> sudo install -m 0644 kubernetes.qcow2 /var/lib/pawaanpu-hostd/images/
```

Don't start this file by itself: it's the base of the three disks.

## 3. Create the certificates

They're for the connection between `alice` and `pawaanpu-hostd`. Those of the machines are created automatically at each `guest create`.

```console
$> pawaanpuctl pki -d pki ca
$> pawaanpuctl pki -d pki server hostd localhost 127.0.0.1
$> pawaanpuctl pki -d pki client alice
$> sudo install -d -m 0700 -o mottainai-pawaanpu /etc/mottainai-pawaanpu/hostd-tls
$> sudo install -m 0600 -o mottainai-pawaanpu pki/ca.crt pki/hostd.crt pki/hostd.key /etc/mottainai-pawaanpu/hostd-tls/
```

If you work from another computer, replace `localhost 127.0.0.1` with the DNS name of the host.

## 4. Define a flavor for each node

A flavor usually is a type of machine, that you can create many times. Here there's **one flavor for each node**, because each one needs its own network card. This command writes the complete configuration for the scenario with k3s:

```console
$> {
cat <<EOF
public:
  address: 127.0.0.1
state_dir: /var/lib/pawaanpu-hostd
vms:
  state_dir: /var/lib/pawaanpu-hostd/vms
  max: 3
  max_per_user: 3
manage:
  address: 127.0.0.1:8446
  cert: /etc/mottainai-pawaanpu/hostd-tls/hostd.crt
  key: /etc/mottainai-pawaanpu/hostd-tls/hostd.key
  client_ca: /etc/mottainai-pawaanpu/hostd-tls/ca.crt
  access:
    - users: [alice]
      flavors: [k8s-1, k8s-2, k8s-3]
flavors:
EOF
for n in 1 2 3; do
memory=1024; [ $n != 1 ] || memory=1536
cat <<EOF
  k8s-$n:
    type: qemu
    description: Node $n of the Kubernetes cluster
    qemu:
      image: /var/lib/pawaanpu-hostd/images/kubernetes.qcow2
      cpus: 2
      memory: $memory
      network: none
      args:
        - -netdev
        - tap,id=lan,ifname=k8s-tap$n,script=no,downscript=no
        - -device
        - virtio-net-pci,netdev=lan,mac=52:54:00:77:00:0$n
EOF
done
} > hostd.yml
```

| Setting | Why |
| --- | --- |
| `image` | The same file for the three nodes. `pawaanpu-hostd` never writes on it. |
| `memory` | The first node has more, because it also runs the control plane. [The measures](_index.md#memory) are in the first page. |
| `network: none` | It doesn't mean "without a network": `pawaanpu-hostd` doesn't add a card of its own. With `user` the machine would have a second exit, that avoids the firewall and the proxy. |
| `-netdev tap,…` | Connects the machine to a device that already exists on the bridge. `script=no` and `downscript=no` tell QEMU not to configure it: for this reason it doesn't need to be root. |
| `-device …,mac=` | The card seen by the machine, with a different address for each node. |
| `max`, `max_per_user` | Three machines at the same time. The default for each user is 2. |

For the scenarios with Macaroni OS, use the sections of [`terragon/flavors.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/terragon/flavors.yml): the flavors are `terragon-1`, `2` and `3`, with the kernel among the arguments, more memory, and the right to create persistent machines.

### The identity of each node

The three disks are equal, so something from outside must tell a machine which node it is. It's the last digit of the MAC address:

| Flavor | Card on the host | MAC address | Name | Address |
| --- | --- | --- | --- | --- |
| `k8s-1` | `k8s-tap1` | `52:54:00:77:00:01` | `k8s-1` | `10.77.0.11` |
| `k8s-2` | `k8s-tap2` | `52:54:00:77:00:02` | `k8s-2` | `10.77.0.12` |
| `k8s-3` | `k8s-tap3` | `52:54:00:77:00:03` | `k8s-3` | `10.77.0.13` |

- **On Ubuntu** the image contains a file of `systemd-networkd` for each address, that is applied only to the card with that MAC. `k8s-node` sets the name.
- **On Macaroni OS** the services of OpenRC read the digit from `/sys/class/net/eth0/address`, for the name and for the address.

No DHCP server is needed, and a node keeps its address also if you destroy it and create it again. Without `mac=`, QEMU gives `52:54:00:12:34:56` to every machine: three equal addresses on one bridge don't work.

## 5. Start pawaanpu-hostd

Install the configuration:

```console
$> sudo install -m 0644 hostd.yml /etc/mottainai-pawaanpu/hostd.yml
```

With systemd, the service can't open the devices unless you permit them. Install the example and add the network device:

```console
$> sudo install -D -m 0644 contrib/systemd/examples/hostd-vms.conf /etc/systemd/system/pawaanpu@hostd.service.d/vms.conf
$> printf '[Service]\nDeviceAllow=/dev/net/tun rw\n' | sudo tee /etc/systemd/system/pawaanpu@hostd.service.d/tun.conf
$> sudo systemctl daemon-reload
$> sudo systemctl enable --now pawaanpu@hostd     # or rc-update add pawaanpu-hostd; rc-service pawaanpu-hostd start
```

Then tell `pawaanpuctl` where the host is and who you are, and look at the flavors:

```console
$> export PAWAANPU_HOST=localhost:8446 PAWAANPU_CA=$PWD/pki/ca.crt
$> export PAWAANPU_CERT=$PWD/pki/alice.crt PAWAANPU_KEY=$PWD/pki/alice.key
$> pawaanpuctl guest flavors
```

The list contains `k8s-1`, `k8s-2` and `k8s-3`. `NETWORK` is `none`, as in the configuration.

## 6. Create the machines

```console
$> for n in 1 2 3; do pawaanpuctl guest create k8s-$n --ttl 4h > vm$n & done; wait
$> vm1=$(cat vm1) vm2=$(cat vm2) vm3=$(cat vm3)
```

The three commands run together, and each one ends when its machine is ready. Every file contains the name of a machine, for example `k8s-1-57aa2d09`: the flavor and a random part.

{{< sequence "What happens for each machine" >}}
actors:
  - {id: a, title: alice, detail: pawaanpuctl}
  - {id: h, title: pawaanpu-hostd, detail: Host}
  - {id: q, title: QEMU, detail: New process}
  - {id: d, title: mottainai-pawaanpu, detail: In the machine}
steps:
  - {from: a, to: h, text: "Create k8s-1, for 4 hours"}
  - {from: h, to: h, text: "Check rule and limits"}
  - {from: h, to: h, text: "New disk, CA and certificates"}
  - {from: h, to: q, text: "Start with the arguments"}
  - {from: q, to: d, text: "Boot, certificates in fw_cfg"}
  - {from: d, to: d, text: "Name and address from the MAC"}
  - {from: d, to: h, text: "Answer on vsock", reply: true}
  - {from: h, to: a, text: "Name and certificate", reply: true}
{{< /sequence >}}

1. **Permission.** `alice` must have the flavor in `manage.access`, and fewer than three machines.
2. **Disk.** The new disk contains only the differences from the image, so it's created immediately and the image doesn't change. With `--persistent` it's a complete copy.
3. **Certificates.** The host creates an authority only for this machine. It passes the certificate of the daemon through `fw_cfg`, a device of QEMU that needs neither a network nor a modified disk.
4. **Boot.** QEMU starts as a process of `pawaanpu-hostd`, with its own vsock address and the card of the flavor. The system reads the certificates, the network gets its address and the daemon starts.
5. **Ready.** When the daemon answers on vsock, `alice` receives a certificate valid only for this machine.

Kubernetes isn't running yet: `k8s-node` starts it in the next page.

### Temporary or persistent

| | `--ttl 4h` | `--persistent` |
| --- | --- | --- |
| End | After 4 hours, or before with `destroy` | Only with `destroy` |
| Disk | Only the differences from the image | A complete copy |
| Restart of the host | The machine is lost | The machine starts again |
| Right in `manage.access` | `flavors` | `persistent` |
| In our tests | k3s | kubeadm on Macaroni OS |

## 7. Check the machines

```console
$> pawaanpuctl guest list
ID              STATE    HEALTHY  OWNER  EXPIRES              ADDRESSES   CPU     DISK          ACTIONS
k8s-1-57aa2d09  running  true     alice  2026-12-31 12:41:25  10.77.0.11  1.19/2  2.0/18.2 GiB  drain,undrain,renew,share,destroy
k8s-2-8afd23f6  running  true     alice  2026-12-31 12:41:25  10.77.0.12  1.84/2  2.0/18.2 GiB  drain,undrain,renew,share,destroy
k8s-3-ee396ad5  running  true     alice  2026-12-31 12:41:25  10.77.0.13  1.42/2  2.0/18.2 GiB  drain,undrain,renew,share,destroy
```

Each address must correspond to its number. Then check the network from inside. The commands enter through vsock, so they work also if the network of the machine is broken:

```console
$> mkdir -p empty
$> pawaanpuctl --guest $vm1 run --workspace-from empty -- ping -c1 10.77.0.12
$> pawaanpuctl --guest $vm1 run --workspace-from empty -- ping -c1 10.77.0.1
```

The first one checks the bridge, the second one the gateway.

| Problem | Solution |
| --- | --- |
| `limit of 2 machines of the user reached` | `max_per_user: 3` is missing in `vms`. |
| `could not configure /dev/net/tun` | The devices belong to another user, or `DeviceAllow` is missing: see [the network](network.md#if-it-doesnt-work). |
| `Device or resource busy` for `k8s-tapN` | A machine with the same flavor is already running. Each card is for one machine: look at `guest list`. |
| `create` waits, then fails | The daemon in the image doesn't answer. Check that the image contains the provision service, and that `/dev/vhost-vsock` exists. |
| No address in `guest list` | The MAC address isn't one of the three in the table. |

## 8. Remove the machines

```console
$> for vm in $vm1 $vm2 $vm3; do pawaanpuctl guest destroy $vm; done
```

`destroy` deletes the disk, the certificates and the cluster. The image and the flavors remain: `create` starts again from the same point.

Next: create the cluster with [k3s](k3s.md), or with [kubeadm on Macaroni OS](macaroni.md).
