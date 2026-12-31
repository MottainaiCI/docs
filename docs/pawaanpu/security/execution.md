---
title: "Security: where commands run"
linkTitle: "Where commands run"
---

The first protection is the distance between a command and the rest of the machine. These are the solutions, from the nearest to the most separate.

| Solution | Kernel | A command can damage | Start | Hostile code |
| --- | --- | --- | --- | --- |
| [Default](#default-the-user-of-the-node) | Of the node | The files of the user of the commands, and of the other clients | Immediate | No |
| [`sudo` or `root`](#sudo-or-root-on-the-node) | Of the node | The whole node | Immediate | No |
| [Daemon without `root`](#daemon-without-root) | Of the node | The daemon itself, with its keys | Immediate | No |
| [Isolation profile](#isolation-profile) | Of the node, shared | Its workspace | Immediate | Only as an additional protection |
| [Profile with rootfs](#isolation-profile-with-a-rootfs) | Of the node, shared | Its workspace and its copy of the system | Immediate | Only as an additional protection |
| [Node in a container](#node-in-a-container) | Of the host, shared | The container | Seconds | No |
| [Temporary virtual machine](#temporary-virtual-machine) | Its own | The machine, that disappears | About 10 seconds in our examples | Yes |
| [Persistent virtual machine](#persistent-virtual-machine) | Its own | The machine, also for the next user | Already on | One client for each machine |

You can combine them: [isolation profiles inside a virtual machine](../virtual-machines.md#workspaces-in-a-machine) separate the workspaces, and the machine separates all of them from the host. They also [last differently](../lifetimes.md): a temporary machine expires, the others don't.

## Default: the user of the node

All the commands use the system of the node, as the same normal user.

- **Pros:** nothing to configure. All the programs of the node work, and builds have no additional cost.
- **Cons:** a client can read the files of the others, and the variables of their running commands, secrets included. It reaches the whole network of the node.
- **Use it for** your own code, on a machine where you're the only client.
- **Guides:** [Your first node](../getting-started/first-node.md), [Your first build](../getting-started/first-build.md), [Connect a program on the node](../getting-started/local-user.md).

## `sudo` or `root` on the node

The client administers the machine, with some commands in `sudo` or with `allow_root`.

- **Pros:** it installs packages that remain for everybody, and manages the services, without SSH.
- **Cons:** who can install a package can become `root`. A short list in `sudoers` prevents mistakes, not an attack. The user is the same for all the clients without a profile: if you forget one, it has `sudo` too.
- **Use it for** the administrators, with their own certificate, or for machines that contain only one thing.
- **Guides:** [Install packages on the node](../getting-started/host-packages.md), and the machines for [Kubernetes](../use-cases/kubernetes/machines.md) and for [the GitHub Actions](../use-cases/github-actions.md), where the commands are `root` because the machine has no other purpose.

## Daemon without root

The services of the project start the daemon as `root`, and the daemon runs the commands as another user. If you start it by hand as a normal user, **the commands have the same user as the daemon**.

- **Pros:** you need no right on the machine, for example for a quick test.
- **Cons:** a command can read the private key of the daemon, change its files and stop it. `execution.user` is ignored and the isolation profiles aren't available, so nothing separates two clients.
- **Use it only for one client, who already has that user**, in a small environment or on a machine that you throw away. Never for a team, a gateway or an AI client.
- **Instead:** to give the administration of the node to one person and isolate the others, start the daemon as `root` and follow [Administer and isolate on the same node](../getting-started/host-packages.md#5-administer-and-isolate-on-the-same-node).

The daemon writes a warning when it starts. This is what a command can do:

```console
$> pawaanpuctl run --workspace-from ./hello -- head -1 tls/server.key
-----BEGIN PRIVATE KEY-----
$> pawaanpuctl run --workspace-from ./hello -- pkill mottainai-pawaa
```

## Isolation profile

Each workspace has its own files, user, processes and network. Mounts, kernel modules, BPF and other sensitive system calls are refused.

- **Pros:** it starts immediately and needs no image. `sudo` doesn't work inside, also if the node permits it. If the node can't apply the profile, it refuses to run the command.
- **Cons:** the kernel is shared, so a serious bug of the kernel can open the way to the node. Docker doesn't work inside. The files of `/usr`, `/etc` and `/opt` that everyone can read remain visible, and the disk space has no limit.
- **Use it for** colleagues, CI jobs and AI clients that work on known projects.
- **Guides:** [Workspace isolation](../isolation.md), [several profiles for an AI client](../getting-started/ai-client/profiles.md), [a job that deploys on Kubernetes](../use-cases/kubernetes/deploy.md#only-for-one-project).

## Isolation profile with a rootfs

As above, but the commands see another system, that they can modify in their own copy.

- **Pros:** `root` in the workspace installs packages, but on the node it's a user without privileges. The files of the node aren't visible. All the workspaces start from the same system, that you [can update and roll back](../getting-started/update-profiles.md).
- **Cons:** the kernel is still shared. You must keep the rootfs updated: the updates of the node don't reach it. It needs Linux 5.19 or later. A workspace with `root` uses a larger part of the kernel, so for hostile code add a virtual machine.
- **Use it for** builds that need packages or another distribution.
- **Guides:** [Install packages in a workspace](../getting-started/install-packages.md), [another architecture](../getting-started/another-architecture.md), [how a rootfs works](../rootfs.md).

## Node in a container

The daemon runs in an Incus or LXD container, together with other containers of the host.

- **Pros:** it's quick to create and to throw away, and in an unprivileged container `root` isn't `root` of the host. The isolation profiles work inside.
- **Cons:** the kernel is that of the host, for all the containers. The profiles need `security.nesting`, that opens more functions of the kernel to the container. With [the devices for the virtual machines](../virtual-machines.md#run-qemu-in-an-incus-or-lxd-container) the container also uses the KVM of the host, and can try to connect to all its machines.
- **Use it for** separating the nodes of a team, not for strangers. Avoid privileged containers.
- **Guides:** [Nodes with lxd-compose or ssh-compose](../getting-started/compose.md), [a node in an Incus container](../getting-started/incus-container.md).

## Temporary virtual machine

Each client, or each task, has a machine with its own kernel, that disappears at the end.

- **Pros:** a compromised kernel is that of the machine. Nothing remains for the next client. Docker works. With vsock the machine doesn't need a network. Each machine created by `pawaanpu-hostd` trusts only its own CA.
- **Cons:** it uses memory and disk for a whole system, and takes seconds to start. You must build and update the images. QEMU and KVM become the wall: keep them updated. Without KVM everything is much slower.
- **Use it for** code that you don't trust, and for tests that need `root` or another kernel.
- **Guides:** [A node in a virtual machine](../getting-started/virtual-machine.md), [machines on request](../getting-started/vm-flavors.md), [a machine for each Mottainai task](../../setup/agents/pawaanpu-vm.md), [images from the Internet](../getting-started/image-remotes.md).

`pawaanpu-hostd` works as a normal user and starts QEMU with its sandbox. The options in `args` of a flavor have the permissions of `pawaanpu-hostd`: write there only what you know.

## Persistent virtual machine

The machine keeps its disk and starts again with the host.

- **Pros:** its own kernel, with the caches and the services that remain.
- **Cons:** also what an attacker leaves remains. You must update its system, as for a physical computer.
- **Use it for** build nodes and clusters of people who trust each other. Give one to each client, or add isolation profiles. The right to create them is separate, in `persistent`.
- **Guides:** [Keep virtual machines and maintain them](../getting-started/persistent-vms.md), [Kubernetes on three virtual machines](../use-cases/kubernetes/_index.md).

## The images

An image decides what is in the machine before your code arrives.

| Source | Pros | Cons | Guide |
| --- | --- | --- | --- |
| Ready, from a remote | Quick, updated by the distribution | You trust the server. `sha256` proves that the file is the one you chose, but Pawaanpu doesn't check the signatures of the distribution. | [Find the images](../getting-started/image-remotes.md) |
| Built from an ISO | You decide each package. In the RHEL example the password of root is locked and SSH is off. | You must build it again for the updates | [RHEL 9](../use-cases/rhel-image.md), [Ubuntu 24.04](../use-cases/ubuntu-image.md) |
| Built from packages | Only what you need | It depends on the repositories of the host that builds it | [Macaroni OS](../use-cases/kubernetes/macaroni.md#1-build-the-image) |

Don't put certificates or secrets in an image: [each machine receives its own](../virtual-machines.md#certificates) at the start.

## The limits of the resources

**Isolation and limits are two different things.** A profile separates files, users and network, but without limits a workspace can still use all the memory, the CPUs and the processes of the node, and stop the work of the others. This also happens by mistake, with a build that starts too many compilers.

The limits use the cgroups of the kernel and are **off by default**, also when you assign a profile. You need both:

1. `execution.cgroup_parent`, the directory of the groups, that depends on the init system:

   | Init system | `cgroup_parent` |
   | --- | --- |
   | systemd, 254 or later | `/sys/fs/cgroup/system.slice/mottainai-pawaanpu.service/executions` |
   | OpenRC | `/sys/fs/cgroup/mottainai-pawaanpu` |

2. `limits` in the profile.

| Configuration | Files, user and network | Memory, CPU and processes |
| --- | --- | --- |
| Default | Shared with the other clients | No limit |
| Profile without `limits` | Separate | **No limit** |
| Profile with `limits`, without `cgroup_parent` | The daemon doesn't start | |
| Profile with `limits` and `cgroup_parent` | Separate | Limited for each workspace |
| Profile with `mode: none`, `limits` and `cgroup_parent` | Shared with the other clients | Limited for each workspace |
| Virtual machine | Separate | Limited by the `memory` and `cpus` of the machine |

- **Pros:** a command that uses too much memory is killed, and the others continue. The processes left in the background end with their command.
- **Cons:** the limit is for a workspace, not for a client: who can create many workspaces adds their limits. The disk space isn't included. A limit too low interrupts good builds, with exit code 137.
- **They aren't a wall:** the limits protect the availability of the node, not its data.
- **Guide:** [Turn on the limits](../isolation.md#turn-on-the-limits), with the two cases and the errors.

## The network of the commands

The best protection against the theft of data is not to have a way out.

| Choice | Pros | Cons | Guide |
| --- | --- | --- | --- |
| `none` | Nothing leaves and nothing enters | Dependencies must be already there | [Isolation](../isolation.md#choose-the-network) |
| `proxy` | A list of names, no other route, and refused connections in the log. Loopback and metadata services are always refused. | Only HTTP and HTTPS, with programs that support a proxy. It doesn't see the content of HTTPS. | [How the network proxy works](../proxy.md) |
| `netns:<name>` | All protocols, with your firewall, NAT or VPN | You write and maintain the rules. By addresses, not by names. Workspaces with the same namespace see each other. | [Network with NAT](../getting-started/network-nat.md) |
| `host` | No configuration | Everything that the node reaches, also the services on its loopback | [Isolation](../isolation.md#choose-the-network) |

For the virtual machines:

| Choice | Pros | Cons | Guide |
| --- | --- | --- | --- |
| `network: none` with vsock | The machine has no network at all, and Pawaanpu still works | Dependencies must be in the image or in the workspace | [Machines on request](../getting-started/vm-flavors.md#4-define-the-flavors) |
| `network: user` | It works immediately | **The machine also reaches the network of the host.** Don't use it for hostile code. | [Image for the GitHub Actions](../use-cases/github-actions.md) |
| Private bridge with firewall and proxy | A list of sites for the whole machine, that `root` inside can't avoid | More preparation, with root rights on the host | [Network and proxy of the cluster](../use-cases/kubernetes/network.md) |

The last one is the only choice that limits by name what a machine with `root` inside can reach: the rules are outside, where it can't change them.
