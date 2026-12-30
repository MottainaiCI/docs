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

## Where commands run

Each run happens in a workspace, a directory on the node. Choose how much to separate it from the rest:

| Choice | Result |
| --- | --- |
| Default | Commands use the system of the node and the same user. |
| [Isolation profile](isolation.md) | Each workspace has its own files, processes, user, network and limits. |
| [Rootfs](isolation.md#use-another-system) | The workspace also has its own system, where commands can install packages. It can be of [another architecture](isolation.md#another-architecture), with QEMU. |
| [Virtual machine](virtual-machines.md) | The node is a virtual machine with its own kernel. It can be removed at the end. |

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
- Memory, CPU and process limits require cgroups v2 and `execution.cgroup_parent`.

## The name

**Pawaanpu** is the transliteration of the Japanese パワーアンプ (*pawā anpu*), a power amplifier: パワー is “power” and アンプ is short for “amplifier”. A power amplifier doesn't choose the music. It takes a small signal and supplies the power that drives the speakers. The runtime does the same with a command: the client decides what to run and the machine does the heavy work.
