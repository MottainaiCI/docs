---
title: "Pawaanpu"
---

[Mottainai Pawaanpu](https://github.com/MottainaiCI/mottainai-pawaanpu) is a daemon that runs inside a virtual machine, a container or a host. An authorized client uses it to prepare a workspace, run commands, follow their output and collect the results. It works on its own, without Mottainai Server, SSH access or access to the hypervisor.

{{< modules "Pawaanpu in one picture" >}}
columns: 3
nodes:
  - {id: c, title: Client, detail: ["Terminal, CI, application", or AI client], at: [1, 1]}
  - {id: d, title: Pawaanpu, detail: ["Virtual machine, container", or host], at: [2, 1], main: true}
  - {id: w, title: Workspace, detail: ["Files, commands", and results], at: [3, 1]}
edges:
  - {from: c, to: d, text: TLS, both: true}
  - {from: d, to: w, both: true}
{{< /modules >}}

{{< home-links "cards" >}}

- **[Your first node](getting-started/first-node.md)**

    Install the daemon and run a command from your computer.

- **[Choose a use case](getting-started/_index.md)**

    Follow a step-by-step guide for packages, ARM64, virtual machines, tokens, OIDC or AI clients.

- **[Architecture](architecture.md)**

    See the modules, the three planes and the life of a run.

- **[Mottainai CI](getting-started/mottainai-ci.md)**

    Run the tasks of a pipeline on a node or in a new virtual machine.

{{< /home-links >}}

## The name

**Pawaanpu** is the transliteration of the Japanese パワーアンプ (*pawā anpu*), a power amplifier: パワー is “power” and アンプ is short for “amplifier”. A power amplifier doesn't choose the music. It takes a small signal and supplies the power that drives the speakers. The runtime does the same with a command: the client decides what to run and the machine does the heavy work.

## Where commands run

Each run happens in a workspace, a directory on the node. Choose how much to separate it from the rest:

| Choice | Result |
| --- | --- |
| Default | Commands use the system of the node and the same user. |
| [Isolation profile](isolation.md) | Each workspace has its own files, processes, user, network and limits. |
| [Rootfs](isolation.md#use-another-system) | The workspace also has its own system, where commands can install packages. It can be of [another architecture](isolation.md#another-architecture), with QEMU. |
| [Virtual machine](virtual-machines.md) | The node is a virtual machine with its own kernel. It can be removed at the end. |

[Security](security/_index.md) compares these choices, with their pros, cons and limits. [What lasts, and until when](lifetimes.md) explains what remains after a restart and what expires.

## Tools

| Command | Use it to |
| --- | --- |
| `mottainai-pawaanpu` | Run the daemon on the target machine. See [setup](setup.md). |
| `pawaanpuctl` | Run commands, open a shell and move files from a terminal. See the [CLI](cli.md). |
| `pawaanpu-gateway` | Offer a [REST API](gateway.md) for several runtimes on one HTTPS port. |
| `pawaanpu-mcp` | Give [AI clients](mcp.md) controlled access to the runtimes. |
| `pawaanpu-relay`, `pawaanpu-tunnel` | Reach runtimes [behind NAT or through SSH](remote.md). |
| `pawaanpu-hostd` | Publish the [guests of a hypervisor](remote.md#guests-of-a-hypervisor) under stable names, [start or stop them](remote.md#start-and-stop-the-guests), and [create new ones](remote.md#create-virtual-machines). |
| `pawaanpu-events` | Forward [events](events.md) to webhooks, OpenTelemetry, NATS, MQTT or Kafka. |

Only the daemon is required. Applications can also use the [Go SDK or the gRPC protocol](sdk.md).

## Use it from Mottainai CI

Mottainai has two task types for Pawaanpu:

- `pawaanpu` runs the task on an existing node. See [Pawaanpu runtimes](../setup/agents/pawaanpu.md).
- `pawaanpu-vm` creates a virtual machine for the task and removes it at the end. See [Disposable virtual machines](../setup/agents/pawaanpu-vm.md).

For other CI systems, see [CI/CD examples](sdk.md#cicd-examples).

## Limits

- By default, executions on a runtime run as the same user and can reach each other's files. Assign an [isolation profile](isolation.md) to separate them, and use separate virtual machines for hostile code.
- Restarting the daemon ends the executions and loses their logs. Workspaces remain.
- The workspace quota is checked on uploads, not on files written by the executions.
- Memory, CPU and process limits require cgroups v2 and [`execution.cgroup_parent`](isolation.md#turn-on-the-limits).

## The ways to run a workspace

A workspace is always the same for the client: a directory, commands and results. What changes is where it runs, what its commands can reach, and what ends them.

{{< modules "From the host to a machine that disappears" >}}
columns: 4
zones:
  - {title: Kernel of the node, at: [1, 1, 2, 1]}
  - {title: Kernel of a virtual machine, at: [3, 1, 4, 1]}
nodes:
  - {id: a, title: Access to the host, detail: ["System, user and", network of the node], at: [1, 1]}
  - {id: b, title: Isolated from the host, detail: ["Profile, also with rootfs", or another architecture], at: [2, 1], main: true}
  - {id: c, title: Persistent machine, detail: ["Keeps its disk,", never expires], at: [3, 1]}
  - {id: d, title: Temporary machine, detail: ["Expires, and is", deleted with its files], at: [4, 1]}
{{< /modules >}}

### Where it runs

| Workspace | What the commands reach | How long its files last | Guide |
| --- | --- | --- | --- |
| **With access to the host** | The system and the network of the node, as a normal user. With `sudo`, the whole node. | Until you remove it | [First node](getting-started/first-node.md), [packages on the node](getting-started/host-packages.md) |
| **Isolated from the host** | Only the workspace, and the network that you choose | Until you remove it | [Workspace isolation](isolation.md) |
| **Isolated, with its own system** | As above, but it can install packages in its copy of a rootfs | Until you remove it | [Install packages in a workspace](getting-started/install-packages.md) |
| **Isolated, with a system of another architecture** | As above, with a rootfs of ARM64, RISC-V or others. The kernel is that of the node, and QEMU in user mode translates only the programs: it isn't a virtual machine. | Until you remove it | [Build for another architecture](getting-started/another-architecture.md) |
| **On a node in a container** | The container, with the kernel of the host | As the container | [A node in an Incus container](getting-started/incus-container.md) |
| **On a persistent machine** | The machine, that has its own kernel | Until you remove it or the machine. They survive the restarts. | [Persistent virtual machines](getting-started/persistent-vms.md) |
| **On a temporary machine** | The machine, that has its own kernel | Until the machine expires, or the host daemon restarts | [Virtual machines on request](getting-started/vm-flavors.md) |
| **On a new machine for each CI task** | The machine, used only by that task | Until the end of the task | [Mottainai CI](getting-started/mottainai-ci.md#5-use-a-new-virtual-machine-for-each-task) |

You can combine them. For several people on the same machine, use [an isolation profile inside the virtual machine](virtual-machines.md#workspaces-in-a-machine): the profile separates the people, the machine separates all of them from the host.

### How the command is tied to you

This choice is valid for every row above:

| | Connected: `run` | On its own: `run --detach` |
| --- | --- | --- |
| You close the terminal, or the network goes down for long | The command ends | It continues |
| The certificate of the client expires | The connection closes and the command ends | It continues |
| A temporary machine expires | The command ends and the files are deleted | **The same**: `--detach` doesn't extend the machine |
| The daemon or the machine restarts | The command ends | The command ends |
| Use it for | Short commands, terminals | Builds of hours |

So on a temporary machine there are two different expirations. That of the connection is avoided with `--detach`, that of the machine only with `guest renew`. [What lasts, and until when](lifetimes.md) explains the durations and how to choose them.

### Choose in one line

- **Your own code, on your computer:** access to the host.
- **Colleagues, CI or AI clients on known projects:** isolated from the host.
- **Packages or another distribution:** isolated, with a rootfs.
- **Programs for ARM64 or RISC-V on an AMD64 node:** isolated, with a rootfs of that architecture and QEMU in user mode. It's slower than the node: for programs that need their own kernel use a virtual machine.
- **Docker, another kernel, or code that you don't know:** a temporary machine.
- **A long build on a temporary machine:** `run --detach`, with a `--ttl` that is long enough.
- **A service, or work of weeks:** a persistent machine.
