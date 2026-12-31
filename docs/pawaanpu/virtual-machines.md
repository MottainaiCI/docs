---
title: "Virtual machines and QEMU"
---

Pawaanpu can use QEMU in two ways: to run programs of another architecture in a workspace, or to run the whole node in a virtual machine.

| You need | Use | QEMU |
| --- | --- | --- |
| Separate files, processes and network | An [isolated workspace](isolation.md) | Not needed |
| Another distribution, or permission to install packages | A workspace with a [rootfs](isolation.md#use-another-system) | Not needed |
| To run programs of another architecture | A workspace with a [rootfs of that architecture](isolation.md#another-architecture) | `qemu-aarch64` or similar, on the node |
| Another kernel, Docker, or hostile code | A virtual machine with Pawaanpu | `qemu-system-*`, on the host |
| Machines that stay, with their disk | [Persistent machines](getting-started/persistent-vms.md) | `qemu-system-*` and `qemu-img`, on the host |
| Machines created on request, for people, CI and AI clients | [`pawaanpu-hostd` with flavors](getting-started/vm-flavors.md) | `qemu-system-*`, on the host |
| A clean machine for each CI task | The [`pawaanpu-vm` task type](../setup/agents/pawaanpu-vm.md) | `qemu-system-*`, on the host of the agent |

A temporary machine expires, a persistent one and a workspace don't: see [What lasts, and until when](lifetimes.md).

Step-by-step guides: [install packages](getting-started/install-packages.md), [another architecture](getting-started/another-architecture.md), [a node in a virtual machine](getting-started/virtual-machine.md), [the same without vsock](getting-started/virtual-machine-tcp.md) and [a machine for each CI task](getting-started/mottainai-ci.md#5-use-a-new-virtual-machine-for-each-task).

{{< flow "A virtual machine with Pawaanpu" >}}
- title: Image
  detail: A disk with the system and the daemon, without certificates. It's never modified.
- title: Machine
  detail: QEMU uses a temporary disk on top of the image and passes the certificates to the guest.
- title: Provision
  detail: Before the daemon starts, the guest installs the certificates.
- title: Workspaces
  detail: The client uses the machine like any other node.
{{< /flow >}}

## Prepare an image

The [guide](getting-started/virtual-machine.md#4-create-the-image-with-the-daemon) creates an Alpine image with commands that you can copy. The use cases for [RHEL 9](use-cases/rhel-image.md) and [Ubuntu 24.04](use-cases/ubuntu-image.md) do it with the installer of the distribution. For another distribution:

1. Create a virtual machine with your distribution and [install the daemon](setup.md). Don't copy any certificate into it.
2. Enable provisioning together with the daemon:

   ```console
   $> sudo systemctl enable pawaanpu-provision mottainai-pawaanpu
   ```

   With OpenRC, set `PAWAANPU_PROVISION="yes"` in `/etc/conf.d/mottainai-pawaanpu` and run `rc-update add mottainai-pawaanpu default`.
3. Write `/etc/mottainai-pawaanpu/config.yml`. The default configuration listens on vsock. To connect through TCP, enable it and make sure that the machine gets its address with DHCP:

   ```yaml
   transports:
     tcp:
       enabled: true
   ```

4. If you set `access.allowed`, include every client that will use the machines. For Mottainai tasks, the client is `mottainai-agent`.
5. Shut down the machine. Its disk is the image.

Services that wait for the metadata of a cloud provider can delay the boot by minutes. Disable them if your image comes from a cloud build.

## Certificates

`mottainai-pawaanpu provision` runs in the guest before the daemon. It reads three files that the host passes through the `fw_cfg` device of QEMU, and installs them in `/etc/mottainai-pawaanpu/tls`:

| Name in `fw_cfg` | Content |
| --- | --- |
| `opt/org.mottainai.pawaanpu/server.crt` | Certificate of the machine |
| `opt/org.mottainai.pawaanpu/server.key` | Its key |
| `opt/org.mottainai.pawaanpu/ca.crt` | CA of the clients |

One image therefore serves many machines, each with its own identity. In the guest, only root can read these files. If the host passes nothing, the command changes nothing. The guest kernel needs the `qemu_fw_cfg` module: in the cloud images of Ubuntu it is in the package `linux-modules-extra-<kernel version>`. Without it, the daemon finds no certificate and doesn't start.

## Connect to the machine

| Transport | Options of QEMU | Endpoint | Notes |
| --- | --- | --- | --- |
| vsock | `-device vhost-vsock-pci,guest-cid=105` | `vsock:105` | The guest needs no network. The host needs the `vhost_vsock` module and access to `/dev/vhost-vsock`. |
| TCP | `-nic user,restrict=on,hostfwd=tcp:127.0.0.1:18443-:8443,…` | `tcp:127.0.0.1` with `PAWAANPU_PORTS` | Only if vsock isn't available. QEMU [forwards three local ports](getting-started/virtual-machine-tcp.md) to the daemon. Without `restrict=on`, the guest can also reach the network of the host. |

Choose a CID of 3 or more that no other machine uses. For machines managed by libvirt, [`pawaanpu-hostd`](remote.md#guests-of-a-hypervisor) can publish them under stable names.

## Run QEMU in an Incus or LXD container

A container doesn't see the devices that QEMU needs until you add them with a profile. This also applies to a Mottainai agent that runs in a container and starts virtual machines.

{{< modules "Virtual machines started from a container" >}}
columns: 3
zones:
  - {title: Incus or LXD host, at: [1, 1, 3, 1]}
nodes:
  - {id: dev, title: Host devices, detail: ["/dev/kvm, /dev/vhost-vsock,", /dev/vhost-net], at: [1, 1]}
  - {id: ct, title: Container, detail: ["QEMU and pawaanpuctl,", or the Mottainai agent], at: [2, 1], main: true}
  - {id: vm, title: Virtual machine, detail: [mottainai-pawaanpu], at: [3, 1]}
edges:
  - {from: dev, to: ct, text: Profile}
  - {from: ct, to: vm, text: vsock}
{{< /modules >}}

The commands use Incus. With LXD, replace `incus` with `lxc`: the profile is the same.

**1. Load the modules on the host.** Use `kvm_intel` instead of `kvm_amd` on an Intel processor. The file loads them again after a restart.

```console
$> printf '%s\n' kvm_amd vhost_vsock vhost_net | sudo tee /etc/modules-load.d/pawaanpu-vm.conf
$> sudo modprobe -a kvm_amd vhost_vsock vhost_net
$> ls /dev/kvm /dev/vhost-vsock /dev/vhost-net
/dev/kvm
/dev/vhost-net
/dev/vhost-vsock
```

**2. Create the profile** on the host:

```console
$> cat > kvm.yaml <<'EOF'
config:
  security.nesting: "true"
description: "Devices for virtual machines"
devices:
  kvm:
    mode: "0666"
    path: /dev/kvm
    source: /dev/kvm
    type: unix-char
  vhost-net:
    mode: "0666"
    path: /dev/vhost-net
    source: /dev/vhost-net
    type: unix-char
  vhost-vsock:
    mode: "0666"
    path: /dev/vhost-vsock
    source: /dev/vhost-vsock
    type: unix-char
EOF
$> incus profile create kvm
$> incus profile edit kvm < kvm.yaml
```

| Entry | Why |
| --- | --- |
| `kvm` | Runs the machines at nearly native speed instead of emulating the processor. |
| `vhost-vsock` | Connects to the machines through vsock, without network. |
| `vhost-net` | Speeds up a machine connected to a bridge with a TAP device. The guides on this site don't use it, so you can leave it out. |
| `mode: "0666"` | Lets every user of the container open the devices, so QEMU doesn't need root. |
| `security.nesting` | Allows containers inside the container. QEMU doesn't need it. |

**3. Add the profile to the container**, here `builder`, and restart it to apply `security.nesting` too:

```console
$> incus profile add builder kvm
$> incus restart builder
$> incus exec builder -- ls -l /dev/kvm /dev/vhost-net /dev/vhost-vsock
crw-rw-rw- 1 root root 10, 232 Dec 29 21:34 /dev/kvm
crw-rw-rw- 1 root root 10, 238 Dec 29 21:34 /dev/vhost-net
crw-rw-rw- 1 root root 10, 241 Dec 29 21:34 /dev/vhost-vsock
```

In the container, you can now follow [Run a node in a virtual machine](getting-started/virtual-machine.md). Skip `modprobe` and `setfacl`: the host has already done their work.

- vsock addresses belong to the whole host. Two machines can't use the same `guest-cid`, even from different containers.
- For the same reason, a container with these devices can try to connect to every machine of the host. Certificates decide who gets in.
- The container uses the KVM of the host kernel directly. Assign the profile only to containers that you trust.

## Workspaces in a machine

Workspaces work as on any node: a machine can have several, and [isolation profiles](isolation.md) can separate them inside it. To run hostile code, use one machine for each client and remove it at the end.

## Speed and disk

- The menu of a bootloader can delay each boot by many seconds. Set its timeout to the minimum in the image.
- With KVM, the machine runs at nearly native speed. The user of QEMU needs access to `/dev/kvm`. Without KVM, or for another architecture, QEMU emulates the processor and everything is much slower, including the boot.
- A disk larger than the image adds space that the guest doesn't use until it grows its partition and filesystem, for example with `cloud-init` or `growpart`.
