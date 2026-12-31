---
title: "Tasks and pipelines"
---

## Create a task

Open **Tasks → New task** or start from your project's **Tasks** tab. Select the organization, project and executor in **Setup**. Add commands, source and environment in **Commands**, choose data and secret references in **Resources**, then configure **Transfers** and check **Review**. Use **Edit YAML** to paste or edit a definition.

Each example below assumes the `acme/web` project exists and an agent listens on the selected queue. You can also submit a definition with the CLI.

```console
$> mottainai-cli task create --yaml task.yaml
```

Open the run to inspect its **Live log**, **Commands** and **Artefacts**. The artefact section supports individual downloads and **Download archive**.

## Task specification

Set `project_id` for a standalone task, either to its ID or an `org/project` reference. Pipeline tasks inherit the pipeline project. A task definition uses the same fields in YAML and JSON.

| Fields | Purpose |
| --- | --- |
| `name`, `type`, `script` | Display name, executor and ordered shell commands. The task form offers Docker, Incus and LXD (containers or virtual machines), SSH and Pawaanpu. See [Compare the task types](#compare-the-task-types). |
| `image`, `remote` | Container image for Docker, LXD or Incus, or named agent remote for SSH. For Pawaanpu, `remote` is the runtime. With `pawaanpu-vm`, `image` is the [flavor of the machine](../pawaanpu/getting-started/mottainai-ci.md#6-take-the-machines-from-another-host). `pawaanpu` doesn't use `image`. |
| `isolation` | [Isolation profile](../pawaanpu/isolation.md#let-clients-choose) of the workspace, only for `pawaanpu` and `pawaanpu-vm`. |
| `source`, `branch`, `commit`, `directory` | Git URL, branch to check out, optional commit (full or short SHA, or tag) with priority over the branch, and working directory within the checkout. |
| `properties` | Executor-specific options as a list of `key=value` strings. |
| `privkey` | Source checkout credential reference. Use a [secret](secrets.md) for credentials. |
| `environment` | List of shell environment assignments, such as `MODE=release`. |
| `entrypoint`, `binds` | Executor-dependent entrypoint argument list and host mappings. SSH uses the agent's configured shell. |
| `queue`, `eta`, `timeout`, `retry` | Queue, delay in seconds (string), timeout in seconds (number) and retry count (string). |
| `artefact_path`, `storage_path` | Directory names for task artefacts and reusable storage. Defaults are `artefacts` and `storage`. See how each task type handles [storage](storage.md#how-the-agent-handles-storage) and [namespaces](namespace.md#how-the-agent-handles-namespaces). |
| `namespace`, `root_task`, `storage` | Inputs from namespace references, task IDs and storage references. The console accepts comma-separated values. |
| `namespace_merged` | Inputs from namespaces and earlier tasks are merged into the artefact directory by default. Use `"false"` to put each source in a separate subdirectory. |
| `tag_namespace`, `publish_mode` | Publish to an existing namespace on success. Use `tag` to mirror the result or `append` to retain other files. |
| `secrets` | Secret references with an environment variable or relative file destination. |
| `namespace_filters`, `artefact_push_filters` | Regular-expression filters for input and output transfers. |
| `tarstream_input_spec`, `tarstream_output_spec` | Structured filters and renames for each transfer direction. Each spec replaces that direction's regular-expression filters. |
| `cache_image`, `cache_clean`, `prune` | Executor-dependent image reuse, cache refresh and cleanup switches. Use string values where supported. |
| `disable_push_on_failure`, `quota` | Optional suppression of artefact uploads after a failed task and an executor disk-quota field where supported. Server-side [storage quotas](../setup/file-storage.md#quotas) are configured separately. |

The server sets IDs, ownership, timestamps and task status. Tasks created by a [project repository](repositories.md) also carry `repository_id`, `workflow` and `action` to identify the originating workflow run. `authhosts` is a compatibility field in the task model. See [File transfers](transfers.md) for transfer specs.

## Executor examples

### Docker

Use an image available to the agent's Docker runtime. Specify the shell explicitly when the image lacks the default shell for the executor.

```yaml
name: Package release
project_id: acme/web
type: docker
image: alpine:3.21
queue: docker
entrypoint: [/bin/sh, -c]
script:
  - mkdir -p artefacts
  - printf 'release\n' > artefacts/release.txt
```

The agent uploads files produced under `artefacts/`. To publish them automatically, select a namespace in **Resources** or add `tag_namespace: releases` after creating the namespace and granting write permission.

### LXD

Use an image alias or fingerprint available to the agent's configured LXD remotes. Here, `ubuntu/24.04` is an example alias. Use the spelling advertised by your remote.

```yaml
name: Check Ubuntu environment
project_id: acme/web
type: lxd
image: ubuntu/24.04
queue: lxd
entrypoint: [/bin/sh, -c]
script:
  - mkdir -p artefacts
  - cat /etc/os-release > artefacts/os-release.txt
```

The agent configures the LXD endpoint, profiles and remotes. A Linux package test can run in a disposable instance and collect diagnostic output in the task's artefact directory.

### Incus

Submit an Incus definition as YAML or JSON. Set `type: incus` and choose a queue served by an agent configured for Incus. The image alias must resolve through that worker's Incus remotes.

```yaml
name: Check Debian on Incus
project_id: acme/web
type: incus
image: images:debian/12
queue: incus
script:
  - test -s /etc/debian_version
```

```console
$> mottainai-cli task create --yaml incus-check.yaml
```

To run the same task in a disposable virtual machine, set `type: incus-vm`, or `lxd-vm` for LXD, and choose an image of the virtual machine type. The agent must [support virtual machines](../setup/agents/lxd-incus.md#run-tasks-in-virtual-machines).

### Pawaanpu

Set `type: pawaanpu` to run on an existing [Pawaanpu runtime](../setup/agents/pawaanpu.md), or `type: pawaanpu-vm` for a [virtual machine created for the task](../setup/agents/pawaanpu-vm.md):

```yaml
name: Test in a new virtual machine
project_id: acme/web
type: pawaanpu-vm
remote: sandbox
queue: vms
script:
  - mkdir -p artefacts
  - uname -a > artefacts/system.txt
```

### Compare the task types

| Task type | Where it runs | What the agent needs |
| --- | --- | --- |
| `docker`, `lxd`, `incus` | Container for the task | The container service |
| `lxd-vm`, `incus-vm` | Virtual machine for the task | LXD or Incus with virtual machines |
| `pawaanpu` | Workspace on an existing machine | A runtime with an `endpoint` |
| `pawaanpu-vm` | Virtual machine for the task | QEMU, an image with Pawaanpu |
| `ssh` | Directory on an existing machine | An SSH remote |

### SSH

Define a remote named `builder1` in the agent's SSH config. Set `remote: builder1` in YAML or select **SSH remote** in the console. The agent stages inputs and runs the script in the remote task directory. Migrate SSH tasks, pipeline steps, plans and launcher definitions that stored the remote in `image` by moving that value to `remote`.

```yaml
name: Check remote builder
project_id: acme/web
type: ssh
remote: builder1
queue: remote
script:
  - mkdir -p artefacts
  - uname -m > artefacts/architecture.txt
```

See [agent setups by task type](../setup/agents/_index.md) for complete examples of each executor and [project repositories](repositories.md) for OpenTofu, Compose and external CI workflows.

## Create a workflow

Open **Pipelines → New workflow**, select a project and choose a workflow type.

| Type | Definition | Execution |
| --- | --- | --- |
| DAG | `dag` maps each task key to its dependencies. | A step starts after its dependencies succeed. Failed or stopped steps block their dependents, while independent branches can continue. |
| Chain | `chain` lists task keys in order. | Each step waits for the previous one. Failure interrupts the chain. |
| Parallel group | `group` lists task keys. | Steps can run together, subject to agent availability and queue limits. |
| Chord | `group` lists parallel tasks and `chord` lists the ordered follow-up tasks. | The follow-up starts after the group succeeds. |

All definitions include `pipeline_name`, `project_id` and a `tasks` map keyed by the names used in the workflow. Set each task's `queue` for mixed-executor workflows. The pipeline has its own optional `queue`, and omitted task queues use the general task default at creation. The model accepts a `concurrency` string. Control effective scheduling capacity with node and agent-token queue limits.

In the DAG editor, select a task, choose **Connect to task** and choose the destination. Remove a connection from **Depends on** on the destination. Use **Add from plan** to import another task definition. **Edit workflow** loads an existing definition into the editor and submitting creates a new run.

### DAG example across Docker, LXD and SSH {#dag-example}

{{< flow "A mixed-executor dependency graph" >}}
- title: Parallel checks
  nodes:
    - Docker runs the unit check.
    - LXD checks the target distribution.
- title: Remote verification
  detail: The SSH step runs after both checks succeed.
{{< /flow >}}

```yaml
pipeline_name: Cross-executor verification
project_id: acme/web
dag:
  unit: []
  distro: []
  verify_remote: [unit, distro]
tasks:
  unit:
    name: Unit check
    type: docker
    image: alpine:3.21
    queue: docker
    entrypoint: [/bin/sh, -c]
    script: ['test "$((2 + 2))" -eq 4']
  distro:
    name: Distribution check
    type: lxd
    image: ubuntu/24.04
    queue: lxd
    entrypoint: [/bin/sh, -c]
    script: ['test -s /etc/os-release']
  verify_remote:
    name: Remote verification
    type: ssh
    remote: builder1
    queue: remote
    script: ['uname -m']
```

```console
$> mottainai-cli pipeline create --yaml workflow.yaml
```

DAG dependencies reference keys in `tasks`. Cycles and unknown dependencies are rejected. A dependency controls execution order. To pass files between steps, use a [namespace](namespace.md) as an explicit publish-and-read location, or a [root task artefact source](artefacts.md) when you have its task ID. Use a unique namespace or output path per run if concurrent runs would otherwise overwrite each other's output.

### Chain, group and chord examples {#other-yaml-workflow-types}

Keep the same `pipeline_name`, `project_id` and `tasks` definitions and replace the entire `dag` mapping with one of these alternatives.

**Chain**

```yaml
chain: [unit, distro, verify_remote]
```

**Parallel group**

```yaml
group: [unit, distro, verify_remote]
```

**Chord**

```yaml
group: [unit, distro]
chord: [verify_remote]
```

A DAG cannot be combined with `chain`, `group` or `chord` in the same definition.
