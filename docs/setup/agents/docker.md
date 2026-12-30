---
title: "Agent setup for Docker tasks"
linkTitle: "Docker"
---

Tasks of type `docker` run in a new container on the host of the agent. The agent removes the container at the end.

Before you start, [register an agent and a scheduler](../agent-ephemeral.md#register-an-agent) in the organization `acme`.

## 1. Give the agent access to Docker

Install Docker on the host. The user of the agent must be able to open its socket:

```console
$> usermod -aG docker mottainai-agent
$> sudo -u mottainai-agent docker info
```

**Warning:** access to the Docker socket is equivalent to root access on the host. Dedicate the host to builds.

## 2. Configure the agent

Save this file as `/etc/mottainai/mottainai-agent.yaml`:

```yaml
web:
  application_url: https://ci.example.org
agent:
  token_file: /etc/mottainai/agent-token
  node_id_file: /var/lib/mottainai/builder-01.id
  build_path: /srv/mottainai/build
  executor: [docker]
  concurrency: 2
  queues:
    docker: 2
  docker_endpoint: unix:///var/run/docker.sock
  docker_keepimg: true
```

Restart the agent. It appears under **Nodes** with its executors and queues.

## 3. Run a task

Save this file as `task.yaml`:

```yaml
name: Package release
type: docker
image: alpine:3.21
queue: docker
entrypoint: [/bin/sh, -c]
script:
  - mkdir -p artefacts
  - cat /etc/alpine-release | tee artefacts/release.txt
```

Submit it and follow the log:

```console
$> mottainai-cli task create --project acme/web --yaml task.yaml
$> mottainai-cli task attach TASK_ID
$> mottainai-cli task download TASK_ID ./out
```

The agent downloads the image, starts the container with the task directory mounted, runs the script and uploads `artefacts/`.

## Options

| Option | Meaning |
| --- | --- |
| `docker_keepimg` | Keep the images for the next tasks. Default: `true`. |
| `docker_privileged` | Start privileged containers. Default: `false`. |
| `docker_caps`, `docker_caps_drop` | Capabilities to add and remove. `SYS_PTRACE` is added by default. |
| `docker_in_docker`, `docker_in_docker_endpoint` | Mount the Docker socket in the containers, for tasks that build images. |
| `cache_registry` | Registry for the images saved with `cache_image`. |

**Warning:** with `docker_privileged` or `docker_in_docker`, a task can control the host. Enable them only on agents whose token is limited to trusted projects.
