---
title: "Run Mottainai CI tasks"
linkTitle: "Mottainai CI"
---

Send the tasks of Mottainai CI to a node, then give each task a virtual machine of its own.

You need the [node](first-node.md) of the first guide, its `pki` directory and a [registered agent and scheduler](../../setup/agent-ephemeral.md).

{{< sequence "A task on a Pawaanpu node" >}}
actors:
  - {id: srv, title: Mottainai Server, detail: Queues and results}
  - {id: agent, title: Mottainai agent, detail: Certificate mottainai-agent}
  - {id: node, title: Node, detail: mottainai-pawaanpu}
steps:
  - {from: agent, to: srv, text: Ask for assigned tasks}
  - {from: srv, to: agent, text: Task of type pawaanpu, reply: true}
  - {from: agent, to: node, text: Create a workspace}
  - {from: agent, to: node, text: "Upload source, storages and secrets"}
  - {from: agent, to: node, text: Run the script}
  - {from: node, to: agent, text: Output and exit code, reply: true}
  - {from: node, to: agent, text: Artefacts, reply: true}
  - {from: agent, to: node, text: Remove the workspace}
  - {from: agent, to: srv, text: "Status, log and artefacts"}
{{< /sequence >}}

## 1. Create a certificate for the agent

```console
$> pawaanpuctl pki -d pki client mottainai-agent
```

Copy `mottainai-agent.crt`, `mottainai-agent.key` and `ca.crt` to `/etc/mottainai/pawaanpu` on the machine of the agent. The user of the agent must be able to read them.

## 2. Admit the agent on the node

Add it to `/etc/mottainai-pawaanpu/config.yml` and restart the daemon:

```yaml
transports:
  tcp:
    enabled: true
    access:
      allowed: [alice, mottainai-agent]
```

## 3. Configure the agent

Describe the node in `/etc/mottainai/pawaanpu/config.yml`:

```yaml
default-runtime: build1
tls:
  cert: mottainai-agent.crt
  key: mottainai-agent.key
  ca: ca.crt
runtimes:
  build1:
    endpoint: tcp:build1.example.org
```

Add the executor and a queue to the configuration of the agent, then restart it:

```yaml
agent:
  executor: [pawaanpu]
  pawaanpu_config_dir: /etc/mottainai/pawaanpu
  queues:
    builds: 2
```

The node appears in **Agent remotes** on the dashboard.

## 4. Run a task

Save this task as `task.yaml`:

```yaml
name: hello
type: pawaanpu
remote: build1
queue: builds
script:
  - mkdir -p "$MOTTAINAI_ARTEFACT_PATH"
  - echo "Built on $(hostname) by $(id -un)" > "$MOTTAINAI_ARTEFACT_PATH/hello.txt"
```

Submit it, follow its log and download the artefact:

```console
$> mottainai-cli task create --project acme/web --yaml task.yaml
$> mottainai-cli task attach TASK_ID
$> mottainai-cli task download TASK_ID ./out
```

The scheduler gives the task only to an agent that supports the type `pawaanpu` and serves the queue `builds`.

## 5. Use a new virtual machine for each task

With the type `pawaanpu-vm`, the agent creates the certificates, the disk and the machine, runs the task in a workspace and removes everything.

{{< flow "The life of a pawaanpu-vm task" >}}
- title: Prepare
  detail: The agent creates a CA, the certificates and a temporary disk.
- title: Start
  detail: QEMU starts the machine. The agent waits for the daemon.
- title: Run
  detail: The task runs in a workspace, as on any node.
- title: Remove
  detail: The machine and its disk disappear, even if the task fails.
{{< /flow >}}

[Prepare an image](../virtual-machines.md#prepare-an-image) and copy it to the machine of the agent. Add a runtime with `vm` to `/etc/mottainai/pawaanpu/config.yml`:

```yaml
runtimes:
  sandbox:
    vm:
      image: /var/lib/mottainai/images/pawaanpu.qcow2
      cpus: 2
      memory: 2048
```

Enable virtual machines on the agent and restart it:

```yaml
agent:
  executor: [pawaanpu, pawaanpu-vm]
  pawaanpu_config_dir: /etc/mottainai/pawaanpu
  queues:
    builds: 2
    vms: 1
```

Then change the type, the runtime and the queue of the task:

```yaml
type: pawaanpu-vm
remote: sandbox
queue: vms
script:
  - make test
```

## 6. Take the machines from another host

The agent can also ask [`pawaanpu-hostd`](vm-flavors.md) for the machine. The agent then needs neither QEMU nor `/dev/kvm`, and several agents can share a host and its limits.

{{< modules "The agent and the hypervisor on two computers" >}}
columns: 3
nodes:
  - {id: a, title: mottainai-agent, detail: [Certificate, mottainai-agent], at: [1, 1]}
  - {id: h, title: pawaanpu-hostd, detail: [Flavor ci, "Limits, expiration"], at: [2, 1], main: true}
  - {id: v, title: New machine, detail: [Only for, this task], at: [3, 1]}
edges:
  - {from: a, to: h, text: TLS}
  - {from: h, to: v, text: QEMU}
{{< /modules >}}

On the host, define the flavor and let the agent create it:

```yaml
flavors:
  ci:
    type: qemu
    qemu:
      image: /var/lib/pawaanpu-hostd/images/pawaanpu.qcow2
      cpus: 4
      memory: 4096
      disk: 40G
      network: user
vms: {max: 8, max_per_user: 8}
manage:
  address: 0.0.0.0:8446
  cert: /etc/mottainai-pawaanpu/tls/host1.crt
  key: /etc/mottainai-pawaanpu/tls/host1.key
  client_ca: /etc/mottainai-pawaanpu/tls/ca.crt
  access:
    - {users: [mottainai-agent], flavors: [ci]}
```

On the agent, replace the options of QEMU in `/etc/mottainai/pawaanpu/config.yml` with the host and the default flavor:

```yaml
runtimes:
  sandbox:
    tls: {cert: agent.crt, key: agent.key, ca: ca.crt}
    vm:
      host: host1.example.org:8446
      flavor: ci
```

`agent.crt` is a client certificate with the name `mottainai-agent`. The tasks don't change: they still use `type: pawaanpu-vm` and `remote: sandbox`.

A task can choose another flavor with the field `image`. The flavor already contains the disk, the CPUs and the memory:

```yaml
type: pawaanpu-vm
remote: sandbox
image: ci-large
queue: vms
script:
  - make test
```

Without `image`, the task gets the `flavor` of the runtime. If you remove it from the configuration of the agent, every task must write its own. The host accepts only the flavors that `access` permits to the certificate of the agent: all its tasks can use them, so give different agents to the projects that need different flavors.

The images must be ready on the host, otherwise the task fails with `FLAVOR_NOT_READY`: [prepare them first](image-remotes.md#4-wait-for-the-image).

The agent renews the machine while the task runs and destroys it at the end. If the agent disappears, the host removes the machine after 10 minutes. Set `ttl` next to `flavor` for another duration.

## 7. Use the machines that are already on a host

If an operator keeps [persistent machines](persistent-vms.md) on a host, the agent can find them by itself:

```yaml
runtimes:
  builders:
    host: host1.example.org:8446
    select: {flavor: builder}
    tls: {cert: agent.crt, key: agent.key, ca: ca.crt}
```

The tasks use `type: pawaanpu` and `remote: builders`. For each task, the agent takes the machine that is running fewer of its tasks, and leaves out those in drain or off.

| | `vm` with `host` and `flavor` | `host` with `select` |
| --- | --- | --- |
| Type of the task | `pawaanpu-vm` | `pawaanpu` |
| Machine | New for each task, then destroyed | Already exists and stays |
| Between two tasks | Nothing remains | The workspace is removed. The rest of the machine stays as it is. |

## Next steps

- See [all the options](../../setup/agents/pawaanpu.md) of the runtimes and the [virtual machines](../../setup/agents/pawaanpu-vm.md).
- [Separate the tasks of a node](../isolation.md) with an isolation profile.
- [Write tasks and pipelines](../../usage/tasksandpipelines.md).
