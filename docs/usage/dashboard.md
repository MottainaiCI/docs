---
title: "Tour of the dashboard"
linkTitle: "Dashboard"
---

The dashboard is the web console of Mottainai CI. From here you create tasks and workflows, follow their logs, manage files and check the machines that run the work. This tour uses an organization named `acme` with a project named `web`. To install the dashboard, see [Deploy the dashboard](../setup/dockercompose.md).

{{< flow "Where to find things" >}}
- title: Organization
  detail: Choose it first. The menu then shows its pages.
- title: Build
  detail: "Projects, tasks, pipelines, plans and launchers."
- title: Resources
  detail: "Namespaces, storage, secrets and webhooks."
- title: Infrastructure
  detail: "Nodes, agent remotes, schedulers and queues."
- title: Organization settings
  detail: "Members, integrations, quotas and audit trail."
{{< /flow >}}

## Start from the overview

{{< doc-image "images/dashboard/overview.png" "Overview page with counters of organizations, projects and tasks." "1280" "800" >}}
**Overview** counts your organizations and projects, and your running, waiting and succeeded tasks.
{{< /doc-image >}}

Open **Organizations** and select one. Its name appears at the top right, and the menu on the left shows the pages that your role permits. An administrator sees more entries than a member. The button at the bottom changes between the light and dark themes.

## Open a project

{{< doc-image "images/dashboard/project.png" "Project web with the list of its tasks and tabs for pipelines, repositories, resources and members." "1280" "800" >}}
A project collects its tasks, pipelines, repositories, resources and members.
{{< /doc-image >}}

**New task** creates a task in this project. See [Organizations and projects](workspace.md) for roles and visibility.

## Create a task

{{< doc-image "images/dashboard/new-task.png" "New task form with organization, project, task name, SSH executor, remote and queue." "1280" "800" >}}
The **Setup** step for a task on an SSH remote.
{{< /doc-image >}}

1. In **Setup**, choose the project, the executor and the queue. The other fields depend on the executor: an image for a container, or a remote for SSH and Pawaanpu.
2. In **Commands**, write the script.
3. In **Resources** and **Transfers**, connect namespaces, storage, secrets and files, if you need them.
4. In **Review**, check the definition and start the task.

**Edit YAML** shows the same definition as text, to paste an example from these pages or to save it for the CLI. [Queues and remotes](../setup/agent-ephemeral.md#queues-and-remotes) explains how the two fields work together.

## Follow a task

{{< doc-image "images/dashboard/tasks.png" "Task list of the organization with project, queue, owner, status and creation time." "1280" "800" >}}
**Tasks** lists the work of the organization. **My tasks** shows only yours.
{{< /doc-image >}}

| Status | Meaning |
| --- | --- |
| `waiting` | In the queue, or assigned to an agent that hasn't started it yet. |
| `setup` | The agent prepares the files and the environment. |
| `running` | The script is running. |
| `done` | Finished. The result says if it succeeded. |
| `stopped` | Stopped by a user. |

Select a task to see its details, log, commands and artefacts:

{{< doc-image "images/dashboard/task-log.png" "Task page with the live log, the commands and the artefacts." "1280" "800" >}}
**Live log** follows the output while the task runs. **Artefacts** contains the files to download.
{{< /doc-image >}}

From **Actions** you can act on the task, for example to stop it or clone it to run it again. **Create plan** starts from the same definition to run it [on a schedule](plans.md). The links at the top open the definition in JSON or YAML and the complete log.

If a task stays in `waiting`, open **Nodes** and check that an agent serves its queue and supports its executor.

## Follow a pipeline

{{< doc-image "images/dashboard/pipeline-flow.png" "Execution flow of a pipeline: lint and test lead to package, then to verify." "1280" "800" >}}
**Execution flow** shows the dependencies and the state of each step. Here `package` starts after `lint` and `test` succeed.
{{< /doc-image >}}

Create one from **Pipelines → New workflow**. Add the tasks and connect them in the editor. Select a step to open its task. See [Create a workflow](tasksandpipelines.md#create-a-workflow) for the workflow types.

**Launchers** contains tasks and pipelines that colleagues can start with one button, without seeing or changing the definition. See [Launchers](launchers.md).

## Find your files

{{< doc-image "images/dashboard/namespaces.png" "Namespace list with the namespace releases of the project web." "1280" "800" >}}
**Namespaces** contains the published artefacts.
{{< /doc-image >}}

Open a namespace to browse, upload and download its files. **Storage** contains the files that tasks reuse, and **Secrets** the credentials, whose values aren't shown in the list. See [Namespaces](namespace.md), [Storage](storage.md) and [Secrets](secrets.md).

## Check the agents

{{< doc-image "images/dashboard/nodes.png" "Two registered agents with their executors, queues, projects and last report." "1280" "800" >}}
**Nodes** shows the executors of each agent, its queues with their limits and the time of its last report.
{{< /doc-image >}}

**Edit queues** changes the queues and limits of an agent without editing its files.

{{< doc-image "images/dashboard/remotes.png" "Agent remotes with two Pawaanpu runtimes and an SSH remote." "1280" "800" >}}
**Agent remotes** shows which agent can reach each SSH remote and Pawaanpu runtime. For a runtime that [takes the machines of a host](../setup/agents/pawaanpu.md#find-the-machines-of-a-host), it also lists the machines with their state.
{{< /doc-image >}}

Managers also find **Schedulers**, **Queues** and **Agent tokens** here. See [Agents and schedulers](../setup/agent-ephemeral.md).

## See what happened

{{< doc-image "images/dashboard/statistics.png" "Statistics page with totals and a chart of the daily activity." "1280" "800" >}}
**Statistics** shows the tasks created and completed each day.
{{< /doc-image >}}

{{< doc-image "images/dashboard/audit.png" "Audit trail with time, action, actor, resource and outcome." "1280" "800" >}}
**Audit trail** shows who changed what in the organization.
{{< /doc-image >}}

The filters search by action, resource, task or user. See [Audit trail](../setup/operations.md#audit-trail).
