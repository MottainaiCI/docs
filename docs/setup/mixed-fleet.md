---
title: "ARM and AMD64 fleet examples"
---

One organization can route builds, tests and packaging across multiple architectures. The queue names below express a routing policy that you configure. The scheduler already skips agents that [don't support the type of a task](agent-ephemeral.md#choose-what-an-agent-supports), so queues only need to express choices such as the architecture. Keep names consistent between the task definition, the scheduler's monitored queues and the agents' effective queue configuration.

## Native builds and distribution checks

Use a native ARM64 Docker agent for ARM64 builds and an AMD64 Docker agent for x86-64 builds. A separate ARM64 LXD agent can run distribution checks using a locally available ARM64 image. Place Docker and LXD on different hosts or run separate agent processes with distinct node IDs when they share a host.

{{< flow "One organization with native execution on two architectures" >}}
- title: Project and scheduler
  detail: The project submits tasks to named queues. The scheduler and agents poll the API independently over HTTPS.
- title: Organization queues
  nodes:
    - "docker-arm64 → ARM64 single-board computer or VM with Docker."
    - "lxd-arm64 → ARM64 host with LXD and a matching test image."
    - "docker-amd64 → AMD64 server with Docker."
- title: Published output
  nodes:
    - Keep native binaries in separate artefact paths.
    - Publish after the architecture-specific checks pass.
{{< /flow >}}

Use the same server base URL in each worker. Apply one of these `agent` blocks per process and set a token file and persistent node ID file as in [Register an agent](agent-ephemeral.md#register-an-agent). Create the queues in the organization and include them in the scheduler's monitored list, or leave that list unrestricted.

**ARM64 Docker worker**

```yaml
agent:
  executor: [docker]
  queues:
    docker-arm64: 1
  concurrency: 1
```

**ARM64 LXD worker**

```yaml
agent:
  executor: [lxd]
  queues:
    lxd-arm64: 1
  concurrency: 1
```

**AMD64 Docker worker**

```yaml
agent:
  executor: [docker]
  queues:
    docker-amd64: 2
  concurrency: 2
```

A DAG can exercise all three workers. Replace the repository URL and package command with your project's Go module and entry point. The Docker image must be available for each target architecture. The LXD image alias must resolve to an ARM64 image on the agent's remotes.

```yaml
pipeline_name: Native builds and environment check
project_id: acme/web
dag:
  build_arm64: []
  build_amd64: []
  check_arm64_environment: [build_arm64]
tasks:
  build_arm64:
    name: Build ARM64
    type: docker
    queue: docker-arm64
    image: golang:1.26
    source: https://github.com/acme/widget.git
    script:
      - test "$(go env GOARCH)" = arm64
      - mkdir -p artefacts/arm64
      - go build -o artefacts/arm64/widget ./cmd/widget
  build_amd64:
    name: Build AMD64
    type: docker
    queue: docker-amd64
    image: golang:1.26
    source: https://github.com/acme/widget.git
    script:
      - test "$(go env GOARCH)" = amd64
      - mkdir -p artefacts/amd64
      - go build -o artefacts/amd64/widget ./cmd/widget
  check_arm64_environment:
    name: Verify the ARM64 environment
    type: lxd
    queue: lxd-arm64
    image: ubuntu/24.04
    script:
      - test "$(uname -m)" = aarch64
      - test -s /etc/os-release
```

The example verifies the LXD environment after the build succeeds. To test the binary itself, publish it from the Docker task to a [namespace](../usage/namespace.md) and add that namespace as an input of the LXD task. Use distinct versioned paths or namespaces when concurrent release runs share the project.

### Route the ARM64 check to Incus

An ARM64 Incus host can take the distribution check while the ARM64 and AMD64 Docker agents keep their build queues. Configure the Incus worker with a separate node ID and its own client configuration.

```yaml
agent:
  executor: [incus]
  lxd_config_dir: /etc/mottainai/incus
  queues:
    incus-arm64: 1
  concurrency: 1
```

In the DAG, set `tasks.check_arm64_environment.type` to `incus` and its queue to `incus-arm64`. Set `image` to an alias available for ARM64 through that worker's Incus remotes, such as `images:debian/12` when the `images:` remote provides it. The dependency on `build_arm64` stays in the DAG.

## Test on real ARM hardware through SSH

An agent running on an AMD64 management host can execute a task on an ARM64 device. Configure an SSH remote named `arm-lab` on that agent and listen on a dedicated queue such as `arm-hardware`. The SSH remote determines the task's execution architecture regardless of the agent host's architecture.

Configure the AMD64 SSH agent with a dedicated token and node ID. Its SSH configuration directory contains the remote definition.

```yaml
agent:
  executor: [ssh]
  queues:
    arm-hardware: 1
  concurrency: 1
  ssh_config_dir: /etc/mottainai/ssh
```

In `/etc/mottainai/ssh/config.yml`, use the hostname and dedicated execution account of your lab device. Give that account write access to the configured remote workspace base. The [SSH setup](agents/ssh.md) explains each step, including how to record the key of the host.

```yaml
host_key_check: strict
known_hosts: /etc/mottainai/ssh/known_hosts
remotes:
  arm-lab:
    host: arm-lab.example.org
    port: 22
    user: mottainai
    auth_type: publickey
    privatekey_file: /etc/mottainai/ssh/id_ed25519
    options:
      mottainai_remote_tpath: /srv/mottainai/tasks
```

{{< flow "Cross-build and hardware verification" >}}
- title: AMD64 Docker builder
  detail: Builds a native AMD64 package or explicitly cross-compiles an ARM64 binary.
- title: Mottainai Server
  detail: Stores the output. A later task selects it as a namespace input.
- title: AMD64 SSH agent
  detail: Polls the API over HTTPS, stages inputs over SFTP and starts the hardware check over SSH.
- title: ARM64 lab device
  detail: Runs the check in its task workspace. The agent pulls outputs over SFTP and sends logs and artefacts to the server over HTTPS.
{{< /flow >}}

For Go code that can build without CGO, set `GOOS=linux GOARCH=arm64 CGO_ENABLED=0` on the AMD64 build task when targeting ARM64. Native builds are useful when dependencies need the target's compiler, libraries or peripherals. Use the actual target architecture for image selection and checks.

```yaml
name: Inspect ARM lab device
project_id: acme/web
type: ssh
queue: arm-hardware
remote: arm-lab
script:
  - test "$(uname -m)" = aarch64
  - mkdir -p artefacts
  - uname -a > artefacts/arm-lab.txt
```

The agent's remote configuration and network access determine which device can receive the task. Restrict its agent token to the projects that should use the lab hardware. See [Executor setup](agent-ephemeral.md#executors) for SSH configuration and [task definitions](../usage/tasksandpipelines.md) for more examples.
