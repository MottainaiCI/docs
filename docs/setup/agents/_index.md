---
title: "Agent setups by task type"
linkTitle: "Agent setups"
---

Each page is a complete example: the agent configuration, the backend, a task to submit and what to check. All of them start from a [registered agent and scheduler](../agent-ephemeral.md#register-an-agent).

| Task type | Where the task runs | Setup |
| --- | --- | --- |
| `docker` | A new container | [Docker](docker.md) |
| `lxd`, `incus` | A new system container | [LXD and Incus](lxd-incus.md) |
| `lxd-vm`, `incus-vm` | A new virtual machine of LXD or Incus | [LXD and Incus](lxd-incus.md#run-tasks-in-virtual-machines) |
| `ssh` | A directory on an existing machine | [SSH](ssh.md) |
| `pawaanpu` | A workspace on an existing machine with a Pawaanpu node | [Pawaanpu nodes](pawaanpu.md) |
| `pawaanpu-vm` | A new QEMU virtual machine | [Pawaanpu virtual machines](pawaanpu-vm.md) |
| `opentofu`, `lxd-compose`, `ssh-compose`, `gitlab`, `argo` | A tool container on the agent, or an external CI service | [Repository tools](repository-tools.md) |

One agent can support several types. List them in `executor` and give each kind of work its own queue:

```yaml
agent:
  executor: [docker, ssh, pawaanpu]
  concurrency: 4
  queues:
    docker: 2
    ssh-builds: 1
    builds: 2
```

With this example, the agent runs at most four tasks together, whatever their queue. See [Queues and remotes](../agent-ephemeral.md#queues-and-remotes) for how a task reaches the right machine.
