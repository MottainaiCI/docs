---
title: "Agent setup for repository tools"
linkTitle: "Repository tools"
---

The types `opentofu`, `lxd-compose`, `ssh-compose`, `gitlab` and `argo` serve the [repository workflows](../../usage/repositories.md). You don't write their tasks by hand: a workflow creates them.

| Type | What runs on the agent | What the agent needs |
| --- | --- | --- |
| `opentofu` | The tool, in a Docker container | Docker and access to the provider |
| `lxd-compose` | The tool, in a Docker container | Docker and the LXD remotes in `lxd_config_dir` |
| `ssh-compose` | The tool, in a Docker container | Docker and the SSH remotes in `ssh_config_dir` |
| `gitlab` | Calls to the GitLab API, and a runner container if requested | Access to GitLab, and Docker for the runner |
| `argo` | Calls to the Argo API | Access to the Argo Server |

Before you start, [register an agent and a scheduler](../agent-ephemeral.md#register-an-agent) in the organization `acme`.

## 1. Configure the agent

This agent runs infrastructure tools on one queue and external CI on another. [Give it access to Docker](docker.md#1-give-the-agent-access-to-docker) first:

```yaml
web:
  application_url: https://ci.example.org
agent:
  token_file: /etc/mottainai/agent-token
  node_id_file: /var/lib/mottainai/infra-01.id
  build_path: /srv/mottainai/build
  executor: [opentofu, ssh-compose, gitlab, argo]
  concurrency: 3
  queues:
    iac: 1
    external-ci: 2
  docker_endpoint: unix:///var/run/docker.sock
  ssh_config_dir: /etc/mottainai/ssh/
```

Limit `iac` to one task, so two changes of the infrastructure don't run together on this agent. The limit is per agent: with two agents on the same queue, two tasks can run.

For `ssh-compose`, define the remotes as in the [SSH setup](ssh.md#4-describe-the-remote). For `lxd-compose`, define HTTPS remotes in `lxd_config_dir`: the container of the tool can't use the local socket.

Restart the agent. It appears under **Nodes** with its executors and queues.

## 2. Protect the credentials

The hooks of a repository can read the credentials mounted in the tool container. On the agent token, use **Edit projects** to admit only the infrastructure projects.

## 3. Add a workflow

In the repository connected to the project, add this entry to the [Mottainai file](../../usage/repositories.md):

```yaml
iac:
  network:
    tool: opentofu
    directory: environments/network
    queue: iac
```

Run it from **Repositories** in the project, or from the CLI:

```console
$> mottainai-cli repository run acme ops infra --workflow network --action plan
$> mottainai-cli repository reports acme ops infra
```

The [repository guide](../../usage/repositories.md#supported-tools) lists the actions and properties of each tool.
