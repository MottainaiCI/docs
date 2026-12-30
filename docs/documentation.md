---
title: "Mottainai CI Tools"
---

Run builds and releases across distributed agents. Use the console to manage organizations, projects, workflows and the files your builds produce.

{{< home-links "actions" >}}
- [Open the workspace guide](usage/workspace.md)
- [Install Mottainai CI](setup/_index.md)
{{< /home-links >}}

## Work with Mottainai CI

{{< home-links "cards" >}}

- **[Tour of the dashboard](usage/dashboard.md)**

    See the pages of the console, with screenshots.

- **[Organizations and projects](usage/workspace.md)**

    Find your projects, scope activity and manage access to shared resources.

- **[Tasks and pipelines](usage/tasksandpipelines.md)**

    Create a task, connect steps in a DAG and inspect logs and build output.

- **[Plans and launchers](usage/plans.md)**

    Schedule recurring work or publish a [launcher](usage/launchers.md) for your team to run on demand.

- **[Build data](usage/namespace.md)**

    Publish artefacts in namespaces and configure reusable storage and secrets.

- **[Webhooks and integrations](usage/integrations.md)**

    Connect repositories to projects and run builds from forge events.

- **[Project repositories and workflows](usage/repositories.md)**

    Run native workflows, delegate to GitLab or Argo, and track infrastructure actions and reports.

- **[CLI and TUI](usage/cli.md)**

    Submit definitions, transfer files and monitor workloads from a terminal.

{{< /home-links >}}

## Operate an installation

- [Server installation](setup/_index.md) and [configuration reference](setup/configuration.md), including MongoDB and ArangoDB.
- [Dashboard and proxy](setup/dockercompose.md) and [authentication setup](setup/authentication.md).
- [Agents and schedulers](setup/agent-ephemeral.md), [agent setups by task type](setup/agents/_index.md), [server operations](setup/operations.md) and the [audit trail](setup/operations.md#audit-trail).
- [File storage, quotas and CDN](setup/file-storage.md).
- [REST API reference](setup/api.md).
- [ARM and AMD64 fleet examples](setup/mixed-fleet.md).

## Run commands with Pawaanpu

Pawaanpu is a separate component: a daemon that runs commands inside virtual machines, containers and hosts without SSH. Use it on its own or as an executor of Mottainai CI. It has its own documentation:

{{< home-links "cards" >}}

- **[What is Pawaanpu](pawaanpu/_index.md)**

    Learn what it does and which tools it includes.

- **[Getting started](pawaanpu/getting-started/_index.md)**

    Choose a use case and follow it step by step.

- **[Architecture](pawaanpu/architecture.md)**

    See the modules and how they connect.

- **[Use it from Mottainai CI](pawaanpu/getting-started/mottainai-ci.md)**

    Run tasks on a node or in a new virtual machine.

{{< /home-links >}}
