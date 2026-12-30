---
title: "Project repositories and workflows"
---

A project repository records a Git URL, a branch and the workflows or infrastructure actions your team can run from it. In the console, open **Organizations → your organization → your project → Repositories**. The project controls which users can read the repository, run its workflows or edit its configuration.

| Project permission | Operations |
| --- | --- |
| Read | View the repository, workflow definitions, state, events and reports. |
| Write | Run a workflow with your own identity and resource permissions. |
| Admin | Add, edit or remove a repository. Organization managers can also administer their projects. |

A repository workflow runs with the identity of the caller. A [launcher](launchers.md) runs its stored definition with the launcher's owner identity. [SCM integrations](integrations.md#scm-integrations) map incoming forge events to projects and run the definitions checked in at the event ref.

{{< flow "A repository workflow run" >}}
- title: Project repository
  detail: Choose a workflow and action in the console or CLI. The server checks project permissions and creates the run.
- title: Queue and agent
  detail: The scheduler assigns the run's tasks. The agent checks out the source and executes the workflow with the configured executor.
- title: Workflow results
  detail: Open the task log to follow execution. Tool executors also send events, reports and workflow state back to the repository.
{{< /flow >}}

## Add a repository and run a workflow

1. Open **Repositories → New repository** and enter a name, **Git URL** and **Branch**. The default branch is `main`.
2. For private repositories, set **Clone secret name** to a project-accessible credential. Use a [secret](secrets.md) containing an SSH private key or `auth:<user>:<token>` for HTTPS. **SCM integration** can record the related `provider/id` for reference.
3. Enter **Workflows, IaC and properties (YAML)**. Define native and external CI workflows under `workflows` and infrastructure tools under `iac`.
4. Open the saved repository and choose **Run** next to a workflow. Select **Action** and optionally provide a commit SHA and environment overrides. An empty commit uses the configured branch head for the checkout.

The CLI accepts a full repository definition. Save this example as `infra.yaml`. For the console form, put the top-level repository fields in their individual inputs and paste the `workflows`, `iac` and `properties` sections in the YAML field.

```yaml
name: infra
url: https://git.example.org/acme/infra.git
branch: main
workflows:
  check:
    tool: task
    queue: docker
    task:
      name: Check the infrastructure checkout
      type: docker
      image: alpine:3.21
      entrypoint: [/bin/sh, -c]
      script: ['test -d environments']
iac:
  network:
    tool: opentofu
    directory: environments/network
    queue: iac
    properties:
      workspace: staging
      var_file: staging.tfvars
```

```console
$> mottainai-cli repository create acme ops infra -f infra.yaml
$> mottainai-cli repository run acme ops infra --workflow network --action plan
$> mottainai-cli repository state acme ops infra
$> mottainai-cli repository events acme ops infra --workflow network
$> mottainai-cli repository reports acme ops infra
$> mottainai-cli repository report acme ops infra REPORT_ID
```

Workflow properties override matching repository properties. Workflow configuration can supply `description`, `directory`, `service`, `image`, `queue`, `remote`, `environment` and `secrets` where supported by the tool. A run's tasks receive `MOTTAINAI_REPOSITORY`, `MOTTAINAI_WORKFLOW`, `MOTTAINAI_ACTION` and `MOTTAINAI_BRANCH`.

## Supported tools

The first action listed is the default when you leave **Action** unset.

| Tool | YAML section | Actions | Executor and properties |
| --- | --- | --- | --- |
| `task`, `pipeline` | `workflows` | `run` | Supply a native `task` or `pipeline` definition. Use the executor declared by each task. |
| `gitlab` | `workflows` | `pipeline` | Enable the `gitlab` executor. Configure `url`, `project`, `ref`, `api_token_env` and, for the optional runner container, `runner_token_env`. |
| `argo` | `workflows` | `submit`, `event` | Enable the `argo` executor. Configure `url`, `namespace`, `token_env` and `template` for submit or `discriminator` for event delivery. |
| `opentofu` | `iac` | `plan`, `apply`, `destroy`, `output` | Enable `opentofu`. Use `workspace`, `var_file` and `vars`. Pass provider credentials through workflow secrets. |
| `lxd-compose` | `iac` | `apply`, `deploy`, `destroy`, `validate` | Enable `lxd-compose`. Use `project`, `group`, `environment` and `config`. Configure LXD remote access on the agent. |
| `ssh-compose` | `iac` | `apply`, `validate` | Enable `ssh-compose`. Use `project`, `group`, `environment` and `config`, and select an available SSH `remote`. |

### Infrastructure executors

OpenTofu, LXD Compose and SSH Compose run their CLIs in Docker containers on the agent. Configure `agent.docker_endpoint` and add the needed executor to `agent.executor`, for example `executor: [opentofu]` on a worker serving the `iac` queue. The agent mounts the repository and uses the workflow's `directory` as its working directory. Override the tool image with the workflow's `image` field. Compose configuration and environment paths are relative to the workflow directory and must stay inside the checkout.

LXD Compose gets the configured LXD remote directory as a read-only mount. Its container does not have the agent host's local LXD Unix socket. SSH Compose gets the configured remotes directory and any referenced absolute private-key files as read-only mounts. Repository hooks running in these containers can access the mounted credentials, so dedicate agents and queues to workloads with the appropriate trust and access.

### GitLab and Argo execution

The `gitlab` executor can start a pipeline through the GitLab API and follow its status. The API token defaults to a secret injected into `GITLAB_TOKEN`. When `runner` is enabled, the agent starts `gitlab-runner run-single` in Docker with a runner token from `GITLAB_RUNNER_TOKEN` by default. Choose `runner: "false"` to use an existing GitLab runner. The external pipeline runs at the head of its GitLab `ref`.

The `argo` executor calls the Argo Server REST API. It uses a bearer token from `ARGO_TOKEN` by default. The `submit` action starts a WorkflowTemplate. The `event` action sends an event to a WorkflowEventBinding. Connect the resulting workflow to the Mottainai task using the `mottainai.io/task-id` label from the payload, or configure a `label_selector`. Both executors record the external run ID and poll for completion.

Add these entries to the repository's `workflows` mapping to use an existing GitLab runner and an Argo template. Create the named secrets in Mottainai first and allow the project to read them.

```yaml
workflows:
  gitlab-build:
    tool: gitlab
    queue: external-ci
    properties:
      url: https://gitlab.example.org
      project: acme/infra
      ref: main
      runner: "false"
    secrets:
      - name: gitlab-ci-token
        env: GITLAB_TOKEN
  argo-build:
    tool: argo
    queue: external-ci
    properties:
      url: https://argo.example.org
      namespace: ci
      template: build
    secrets:
      - name: argo-ci-token
        env: ARGO_TOKEN
```

In this example, either enable both executors on workers serving `external-ci` or give each workflow its own queue. On task stop or timeout the executors try to cancel the GitLab pipeline or terminate the Argo workflow by default. Control this with the `cancel_on_stop` and `terminate_on_stop` properties.

## Follow state, events and reports

- **State** shows the last action, result and commit for each workflow, plus infrastructure outputs and resources where the executor provides them.
- **Events** tracks queued, started, progress, completed and failed actions. Filter by workflow, task ID or event type.
- **Reports** lists stored output from the tools, such as a plan or external CI result. Open a row to read its content. Individual reports are limited to 4 MiB.

Use the [REST API reference](../setup/api.md#project-repositories) for repository and agent reporting routes.
