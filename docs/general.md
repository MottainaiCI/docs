---
title: "Architecture"
---

Mottainai CI separates the dashboard, server, scheduler and execution agents. The scheduler and agents initiate HTTP(S) requests to the server. Each agent connects separately to the systems it uses to execute a task.

| Component | Role |
| --- | --- |
| Dashboard | Browser console for project activity, workflow editors and infrastructure management. Its proxy serves the UI and forwards API and file requests. |
| Server | REST API under `/api/v1`, authentication and file delivery. Forge webhooks can use the same listener or a dedicated server process. |
| Scheduler | Dispatches tasks from organization queues, advances pipelines and schedules recurring plans. |
| Agent | Registers in one organization, polls for assignments and reports task results. Runs tasks via Docker, LXD 6, Incus, SSH or [Pawaanpu](pawaanpu/_index.md), runs IaC tools in Docker, or follows external CI runs. |
| CLI and TUI | Use the server API from scripts or an interactive terminal. |

A task belongs to a project in an organization. A pipeline coordinates tasks in that project, a plan repeats a task on a schedule, and a launcher stores a task or pipeline definition for permitted users to run on demand. A [project repository](usage/repositories.md) defines native or external CI workflows and infrastructure actions tied to a Git source and branch.

{{< doc-image "images/architecture.svg" "The dashboard proxy, CLI, forge webhooks, scheduler and execution agents connect to Mottainai Server. The server uses MongoDB or ArangoDB for metadata and uses default or named file backends on directories or S3. The agent connects to container runtimes, SSH hosts over SSH and SFTP, and GitLab or Argo over HTTP(S)." "1038" "390" >}}
Arrows show who initiates each connection. The diagram shows webhooks on the main server listener.
{{< /doc-image >}}

## Network and data flows

| Connection | What passes between components |
| --- | --- |
| Dashboard proxy or CLI → server | API requests and file downloads over HTTP(S). The browser uses the dashboard proxy. The CLI and TUI can address the server directly. |
| Forge → webhook listener | Signed repository events over HTTPS. For a separate listener, see [Server operations](setup/operations.md#instances). |
| Scheduler → server | The scheduler polls organization queues, writes node assignments and advances pipelines through the REST API. |
| Agent → server | The agent registers and polls for assignments, fetches inputs and sends status, logs, artefacts and workflow results through the REST API. |
| Agent → execution target | Container APIs for Docker, LXD 6 and Incus, SSH for remote commands and SFTP for file copies, gRPC for Pawaanpu runtimes, or the GitLab and Argo APIs to start and follow external runs. |
| Server → database and file backends | MongoDB or ArangoDB stores runs, queues and audit events. Artefacts and reusable storage use the default backend. Namespaces can use a separate directory or S3 backend. Build logs use the server filesystem. |

See [Agents and schedulers](setup/agent-ephemeral.md#network-topology) for credentials, polling and queue handoffs.

The diagram shows the request to Mottainai. For [redirected S3 downloads](setup/file-storage.md#publish-behind-a-cdn), the client then fetches the object from S3 or the configured CDN.

[Artefacts](usage/artefacts.md) are files produced by a run. [Namespaces](usage/namespace.md) publish files under a stable reference. [Storage](usage/storage.md) provides reusable input for tasks, and [secrets](usage/secrets.md) supply credentials with separate access rules. [Server operations](setup/operations.md) covers the metadata database, file backends and service monitoring.

## Resource hierarchy

Organizations are the boundary for agent registration, queues and management. Projects give teams a scope for workload definitions, permissions and shared resources. User accounts can belong to more than one project or organization.

{{< flow "From organization to build output" >}}
- title: Organization
  nodes:
    - Members and managers
    - Agent tokens, nodes, schedulers and queues
    - Launchers and integrations
- title: Project
  nodes:
    - Project membership and resource access
    - Tasks, pipelines and recurring plans
    - Repositories with workflows, state, events and reports
    - Project namespaces, storage and linked secret or webhook resources
- title: Task run
  nodes:
    - Build log and per-run artefacts
    - Published files in a namespace
{{< /flow >}}

Organization storage can span projects, and personal storage belongs to its owner. A pipeline schedules tasks that inherit its project. A plan creates runs on a schedule, and a launcher runs a stored definition with its owner's permissions.

## Workload lifecycle

{{< flow "From trigger to execution" >}}
- title: Submit
  nodes:
    - Console, CLI or API
    - Webhook, plan, launcher or repository workflow
- title: Route
  detail: The server stores the run and its project. The scheduler matches the organization's queue to eligible agents.
- title: Execute
  detail: An agent polls for work and fetches inputs. It runs commands, executes infrastructure tooling or follows an external CI run, according to the executor.
- title: Record and publish
  detail: The agent returns status, logs and artefacts. Successful tasks can also publish to a namespace.
{{< /flow >}}

The server stores run records in the [metadata database](setup/configuration.md#metadata-database) and uploads in the configured [file backend](setup/file-storage.md). Namespace and storage permissions apply when tasks fetch inputs or publish output.
