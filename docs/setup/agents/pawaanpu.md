---
title: "Agent setup for Pawaanpu nodes"
linkTitle: "Pawaanpu nodes"
---

Tasks of type `pawaanpu` run on an existing machine where the [Pawaanpu](../../pawaanpu/_index.md) daemon is installed. In the configuration of the agent, such a machine is a *runtime*. The connection uses mutual TLS over TCP or vsock, or a Unix socket, and needs no SSH access.

Before you start, [register an agent and a scheduler](../agent-ephemeral.md#register-an-agent) in the organization `acme`.
You also need a [node](../../pawaanpu/getting-started/first-node.md), here `build1.example.org`, and the `pki` directory used to create it.

## 1. Create a certificate for the agent

```console
$> pawaanpuctl pki -d pki client mottainai-agent
```

Copy `mottainai-agent.crt`, `mottainai-agent.key` and `ca.crt` to `/etc/mottainai/pawaanpu` on the host of the agent. The user of the agent must be able to read them.

## 2. Admit the agent on the node

In `/etc/mottainai-pawaanpu/config.yml` on `build1`, then restart the daemon:

```yaml
transports:
  tcp:
    enabled: true
    access:
      allowed: [mottainai-agent]
```

## 3. Describe the runtimes

Save this file as `/etc/mottainai/pawaanpu/config.yml`:

```yaml
default-runtime: build1
tls:
  cert: mottainai-agent.crt
  key: mottainai-agent.key
  ca: ca.crt
runtimes:
  build1:
    endpoint: tcp:build1.example.org
  vm1:
    endpoint: vsock:105
    labels:
      arch: amd64
```

Relative certificate paths start from the directory of the file. The top-level `tls` applies to every runtime that doesn't have its own. If the node uses other ports, add `ports: {control: 8443, data: 8444, events: 8445}`. Labels are only descriptive.

## 4. Configure the agent

```yaml
web:
  application_url: https://ci.example.org
agent:
  token_file: /etc/mottainai/agent-token
  node_id_file: /var/lib/mottainai/builder-01.id
  build_path: /srv/mottainai/build
  executor: [pawaanpu]
  concurrency: 2
  queues:
    builds: 2
  pawaanpu_config_dir: /etc/mottainai/pawaanpu/
```

Restart the agent. It appears under **Nodes** with its executors and queues.
The runtimes appear under **Agent remotes**, without certificate paths. When the file changes, the agent updates them by itself.

## 5. Run a task

```yaml
name: Build on the node
type: pawaanpu
remote: build1
queue: builds
script:
  - mkdir -p "$MOTTAINAI_ARTEFACT_PATH"
  - echo "Built on $(uname -m)" | tee "$MOTTAINAI_ARTEFACT_PATH/result.txt"
```

Submit it and follow the log:

```console
$> mottainai-cli task create --project acme/web --yaml task.yaml
$> mottainai-cli task attach TASK_ID
$> mottainai-cli task download TASK_ID ./out
```

The log contains, among other lines:

```text
>> Connecting to pawaanpu runtime build1 (tcp:build1.example.org)...
Runtime build1 workspace: ws-0c85e9a24da653a081c1
Built on x86_64
========> Execution Exit with value (0)
Upload of artifacts starts
```

`queue` chooses the agent, and `remote` one of its runtimes. If the agent that takes the task doesn't know the runtime, the task fails:

```text
pawaanpu runtime build9 not defined on the agent
```

[Queues and remotes](../agent-ephemeral.md#queues-and-remotes) explains how to avoid it.

## Find the machines of a host

If the machines are on a host with [`pawaanpu-hostd`](../../pawaanpu/getting-started/persistent-vms.md), one runtime is enough for all of them. In place of `endpoint`, write the management address of the host and the labels of the machines:

```yaml
runtimes:
  builders:
    host: host1.example.org:8446
    select: {flavor: builder}
    wait: 30m
```

| Option | Meaning |
| --- | --- |
| `host` | Name and port of the `manage` section of the host. The name must be in its certificate. |
| `select` | Labels that the machine must have, all of them. Mandatory. |
| `wait` | How long a task waits if all the machines are rebooting. Default `30m`. |
| `tls` | Certificate of the agent. The owner of each machine must share it with this user, here `mottainai-agent`. |

For each task, the agent asks the host for the list and leaves out the machines that are off, in drain or don't answer. Then it takes the one that is running fewer of **its own** tasks: it doesn't know the load of the other agents. The log of the task has the name:

```text
>> Selecting a virtual machine of the runtime builders on the host host1.example.org:8446...
Using the virtual machine builder-46f89d74
```

If some machines are in `drain-reboot` or starting and no other is free, the task waits for the first that returns. If all are off or in `drain`, it fails immediately, because nobody knows when they will return. The time spent waiting isn't part of the task timeout, but you can stop the task.

**Agent remotes** shows the machines of the runtime and their state.

The host can also publish guests with `guests` or `discovery`, such as machines of libvirt. For these, `select` uses their labels, the certificate of each guest must contain its ID as name, and the agent must be [admitted on the guest](#2-admit-the-agent-on-the-node). If the host doesn't use the ports 8443, 8444 and 8445, add `ports`.

## What to expect

Tasks run their script with `/bin/bash -c` unless they set `entrypoint`, so the node needs Bash or a task with `entrypoint: [/bin/sh, -c]`.

Each task gets its own workspace on the runtime. The agent uploads the source, artefacts and storages, injects the secrets, follows the output and downloads the artefacts. It then revokes the secrets and removes the workspace, including when the task fails. Set `agent.pawaanpu_keep_workspace: true` to retain the workspace for debugging, including the [decrypted storage](../../usage/storage.md#storage-in-pawaanpu-tasks).

- The runtime chooses the workspace path. In scripts, use relative paths or `$MOTTAINAI_ARTEFACT_PATH`, `$MOTTAINAI_STORAGE_PATH` and `$MOTTAINAI_SECRETS_DIR`. An absolute `artefact_path` is taken relative to the workspace.
- Secret files stay on the tmpfs of the runtime. Set a task timeout longer than the expected run: without one, secret files are removed after 24 hours.
- Stopping a task sends SIGTERM, then SIGKILL after the runtime's grace period.
- The agent restores interrupted connections for up to `reconnect_timeout` (default `2m`). If the runtime restarts, the task fails because its execution is lost.
- By default, all tasks on a runtime run as the same user. Assign an [isolation profile](../../pawaanpu/isolation.md) to the certificate of the agent to separate them, and use separate virtual machines for hostile code.

To run a task with one of the [isolation profiles that the runtime allows](../../pawaanpu/isolation.md#let-clients-choose), for example a Debian system, set its name in the `isolation` field. The field `image` isn't used: a task that still has the profile there is refused. If the profile is in drain, the task fails immediately and its log says why.

Without `remote`, the agent uses `agent.pawaanpu_default_runtime`, or `default-runtime` of the file. The [Pawaanpu guide](../../pawaanpu/getting-started/mottainai-ci.md) follows the same example from the side of the node.
