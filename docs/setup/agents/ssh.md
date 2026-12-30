---
title: "Agent setup for SSH tasks"
linkTitle: "SSH"
---

Tasks of type `ssh` run in a directory of an existing machine, through its SSH server. The machine needs no Mottainai software. The agent connects with its own library, so the `ssh` program isn't required on its host.

{{< sequence "A task over SSH" >}}
actors:
  - {id: srv, title: Mottainai Server, detail: Queues and results}
  - {id: a, title: Agent, detail: Remotes and private keys}
  - {id: m, title: builder1, detail: sshd}
steps:
  - {from: srv, to: a, text: "Task with remote: builder1", reply: true}
  - {from: a, to: m, text: Connect and check the host key}
  - {from: a, to: m, text: "Create the task directory, copy the files (SFTP)"}
  - {from: a, to: m, text: Send the script to /bin/sh}
  - {from: m, to: a, text: Output and exit code, reply: true}
  - {from: m, to: a, text: Artefacts (SFTP), reply: true}
  - {from: a, to: m, text: Remove the task directory}
  - {from: a, to: srv, text: "Status, log and artefacts"}
{{< /sequence >}}

Before you start, [register an agent and a scheduler](../agent-ephemeral.md#register-an-agent) in the organization `acme`.

## 1. Prepare the machine

On `builder1`, create a user for the tasks and the base directory:

```console
$> useradd -m mottainai
$> install -d -o mottainai -m 0700 /srv/mottainai/tasks
```

The machine needs an SSH server with SFTP, a POSIX shell, Bash, `ps` and `pkill`. Tasks run their script with `/bin/bash -c` unless they set `entrypoint`, for example `[/bin/sh, -c]`. `ps` and `pkill` are used to stop a task. Network devices such as Cisco are refused.

## 2. Create a key for the agent

On the host of the agent:

```console
$> install -d -o mottainai-agent -m 0700 /etc/mottainai/ssh
$> sudo -u mottainai-agent ssh-keygen -t ed25519 -N '' -f /etc/mottainai/ssh/id_ed25519
$> ssh-copy-id -f -i /etc/mottainai/ssh/id_ed25519.pub mottainai@builder1.example.org
```

## 3. Record the key of the machine

Read the host key and save it in a `known_hosts` file for the agent:

```console
$> ssh-keyscan -t ed25519 builder1.example.org | tee /etc/mottainai/ssh/known_hosts
$> ssh-keygen -lf /etc/mottainai/ssh/known_hosts
```

Compare the fingerprint with the one shown on `builder1` itself:

```console
$> ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

## 4. Describe the remote

Save this file as `/etc/mottainai/ssh/config.yml`:

```yaml
default-remote: builder1
host_key_check: strict
known_hosts: /etc/mottainai/ssh/known_hosts
remotes:
  builder1:
    host: builder1.example.org
    port: 22
    user: mottainai
    auth_type: publickey
    privatekey_file: /etc/mottainai/ssh/id_ed25519
    options:
      mottainai_remote_tpath: /srv/mottainai/tasks
```

## 5. Configure the agent

```yaml
web:
  application_url: https://ci.example.org
agent:
  token_file: /etc/mottainai/agent-token
  node_id_file: /var/lib/mottainai/builder-01.id
  build_path: /srv/mottainai/build
  executor: [ssh]
  concurrency: 1
  queues:
    ssh-builds: 1
  ssh_config_dir: /etc/mottainai/ssh/
```

Restart the agent. It appears under **Nodes** with its executors and queues.
The remote appears under **Agent remotes**, without its credentials:

```console
$> mottainai-cli org nodes remotes acme --name builder1
```

## 6. Run a task

```yaml
name: Check remote builder
type: ssh
remote: builder1
queue: ssh-builds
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
>> Connecting to ssh remote builder1 (builder1.example.org:22)...
Remote builder1 task directory: /srv/mottainai/tasks/6b34c0990a97619c57b43800
Built on x86_64
========> Execution Exit with value (0)
Upload of artifacts starts
```

## Check the host key

`host_key_check` decides what the agent does with the key that the machine presents. Set it at the top of `config.yml`, or in a remote to change it only there.

| Value | Unknown machine | Changed key |
| --- | --- | --- |
| `insecure` (default) | Accepted | Accepted |
| `accept-new` | Accepted, and its key is saved in `known_hosts` | Refused |
| `strict` | Refused | Refused |

**Warning:** with `insecure`, someone who controls the network can impersonate the machine and receive the files and secrets of the task. Use `strict`, or `accept-new` when you can trust the first connection.

With `accept-new`, the user of the agent must be able to write the `known_hosts` file. To admit fixed keys without that file, list them in the remote:

```yaml
remotes:
  builder1:
    host_key_check: strict
    host_keys:
      - ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA...
```

If the key changes, the task fails before anything is copied:

```text
>> Connecting to ssh remote builder1 (builder1.example.org:22)...
error on connect to ssh remote builder1: ssh: handshake failed: host key verification failed for builder1.example.org:22 (ssh-ed25519 SHA256:2VqxRVNQuU/4eUchNIT7Tj5xtFpiQeFvALov80KJev8): THE KEY IS CHANGED, ...
```

If you reinstalled the machine, repeat step 3. Otherwise, find out why it changed before you continue.

## What to expect

- **Directory:** each task uses `<base>/<task-id>`. The base is `mottainai_remote_tpath` of the remote, or `agent.ssh_build_path`, by default `/var/tmp/mottainai`. The agent removes the directory at the end.
- **Isolation:** there is none. All the tasks of a remote run as the same user on the same system, so one task can read the files of another. Use a [Pawaanpu node](pawaanpu.md) or a virtual machine for code that you don't trust.
- **Secrets:** environment secrets travel with the script. File secrets are written in the task directory with mode `0600` and removed at the end, even when the directory is kept.
- **Stop and timeout:** the agent sends SIGTERM, then SIGKILL after three seconds.
- **Lost connection:** the task fails. Its processes can remain on the machine.

| Option | Meaning |
| --- | --- |
| `ssh_default_remote` | Remote for the tasks without `remote`. Otherwise, `default-remote` of the file is used. |
| `ssh_shell` | Shell that receives the script. Default: `/bin/sh`. |
| `ssh_keep_workdir` | Keep the task directory for debugging. Default: `false`. |
| `ssh_config_key` | Key to read a `config.yml` encrypted with ssh-compose. |

The file has the format of ssh-compose, including the connection through other hosts. For a machine of another architecture, see [Test on real ARM hardware](../mixed-fleet.md#test-on-real-arm-hardware-through-ssh).
