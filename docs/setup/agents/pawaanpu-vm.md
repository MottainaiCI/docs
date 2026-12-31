---
title: "Agent setup for Pawaanpu virtual machines"
linkTitle: "Pawaanpu virtual machines"
---

Tasks of type `pawaanpu-vm` get a new QEMU virtual machine each. The agent starts it, waits for the Pawaanpu daemon inside, runs the task and removes the machine, including when the task fails or is stopped.

Before you start, [register an agent and a scheduler](../agent-ephemeral.md#register-an-agent) in the organization `acme`.

## 1. Prepare the host

Install `qemu-img` and `qemu-system-x86_64`, then give the user of the agent access to the devices:

```console
$> modprobe vhost_vsock
$> usermod -aG kvm mottainai-agent
$> sudo -u mottainai-agent test -w /dev/kvm && echo kvm: ok
$> sudo -u mottainai-agent test -w /dev/vhost-vsock && echo vsock: ok
```

If the group of `/dev/vhost-vsock` isn't `kvm` on your distribution, add a udev rule. Without that device, use `transport: tcp`.

## 2. Prepare the image

[Create a disk with the Pawaanpu daemon](../../pawaanpu/virtual-machines.md#prepare-an-image) and copy it to `/var/lib/mottainai/images/pawaanpu.qcow2`. It's never modified: each task writes on a temporary disk.

## 3. Describe the runtime

A runtime with `vm` instead of `endpoint` is a kind of machine to create. Save this file as `/etc/mottainai/pawaanpu/config.yml`:

```yaml
runtimes:
  sandbox:
    vm:
      image: /var/lib/mottainai/images/pawaanpu.qcow2
      disk: 40G
      cpus: 4
      memory: 8192
      network: user
```

No certificates are required: the agent creates new ones for each machine.

## 4. Configure the agent

Choose the limit of the queue from the memory of the host. Here, two machines need 16 GiB:

```yaml
web:
  application_url: https://ci.example.org
agent:
  token_file: /etc/mottainai/agent-token
  node_id_file: /var/lib/mottainai/vm-host-01.id
  build_path: /srv/mottainai/build
  executor: [pawaanpu-vm]
  concurrency: 2
  queues:
    vms: 2
  pawaanpu_config_dir: /etc/mottainai/pawaanpu/
```

Restart the agent. It appears under **Nodes** with its executors and queues.

## 5. Run a task

```yaml
name: Test in a new virtual machine
type: pawaanpu-vm
remote: sandbox
queue: vms
script:
  - mkdir -p "$MOTTAINAI_ARTEFACT_PATH"
  - uname -a | tee "$MOTTAINAI_ARTEFACT_PATH/system.txt"
```

Submit it and follow the log:

```console
$> mottainai-cli task create --project acme/web --yaml task.yaml
$> mottainai-cli task attach TASK_ID
$> mottainai-cli task download TASK_ID ./out
```

`pawaanpu` tasks use only runtimes with an `endpoint`, and `pawaanpu-vm` tasks only those with `vm`. Without `remote`, the agent uses the default runtime if it's of the right kind, or the only runtime with `vm`. The rest works as on a [Pawaanpu node](pawaanpu.md#what-to-expect).

## Options

| Option | Meaning |
| --- | --- |
| `image`, `format` | Disk with the system, never modified. Format: `qcow2` (default) or `raw`. |
| `disk` | Size of the disk of the task. Default: that of the image. The guest must [grow its filesystem](../../pawaanpu/virtual-machines.md#speed-and-disk) to use more. |
| `cpus`, `memory` | Default: 2 processors and 2048 MiB. |
| `network` | `none` (default) or `user`. With `user`, the machine can also reach services on the agent host and its networks. |
| `transport` | `vsock` (default) or `tcp`, on the loopback of the host. |
| `arch`, `firmware` | Architecture of the image. Another architecture is emulated. `arm64` requires the path of a UEFI firmware. |
| `accel` | `auto` (default) uses KVM if available, `kvm` requires it, and `tcg` always emulates. |
| `boot_timeout` | Maximum time until the daemon answers. Default: `2m`. |
| `machine`, `qemu`, `args` | Machine type, path of QEMU and more QEMU options. |

`args` accepts `{name}` and `{dir}`, replaced by the name of the machine and the directory of its files.

The host needs `qemu-img` and `qemu-system-<arch>`. The user of the agent needs access to `/dev/kvm` and, for vsock, to `/dev/vhost-vsock` from the `vhost_vsock` kernel module. If the agent runs in an Incus or LXD container, [add these devices with a profile](../../pawaanpu/virtual-machines.md#run-qemu-in-an-incus-or-lxd-container).

[Prepare the image](../../pawaanpu/virtual-machines.md#prepare-an-image) once and copy it to the path of `image`. The agent creates new certificates for each machine and connects as `mottainai-agent`. To try the image before using it here, [start it by hand](../../pawaanpu/getting-started/virtual-machine.md).

## Create the machines on another host

To create the machine on another computer, set `host` and `flavor` instead of these options. The agent asks [`pawaanpu-hostd`](../../pawaanpu/getting-started/mottainai-ci.md#6-take-the-machines-from-another-host) for it, and doesn't need QEMU.

The field `image` of the task selects the flavor. `flavor` is the default for the tasks without it.

## Select an isolation profile

The field `isolation` of the task selects an [isolation profile](../../pawaanpu/isolation.md#let-clients-choose) of the daemon in the machine. It isn't the field `image`: tasks written before this change must move the name of the profile from `image` to `isolation`. Without a flavor to select, that is without `host`, a task with `image` is refused.

## Use another hypervisor

To use libvirt or another hypervisor, replace these options with `command: [/usr/local/bin/my-vm]`. The agent runs it with `create`, and it must print the endpoint, such as `vsock:12`, on the last line. At the end, the agent runs it with `destroy`. `PAWAANPU_VM_NAME` contains the name of the machine, and `PAWAANPU_VM_DIR` the directory with the `server.crt`, `server.key` and `ca.crt` files for the guest.
