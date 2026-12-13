---
title: "Agents and schedulers"
---

Open **Organizations**, choose an organization and use **Infrastructure** in its sidebar to reach **Agent tokens**, **Nodes**, **Queues** and **Schedulers**. Members can see registered nodes. Managers of the organization and superadmins manage its infrastructure.

## Register an agent

1. Open **Agent tokens** in the organization or under **API tokens → Agent tokens**.
2. Create a token and copy its key. The console displays the full key on creation.
3. Save the key in a private file and configure the agent to read it. Use a URL reachable from the agent.

```yaml
web:
  application_url: https://ci.example.org
agent:
  token_file: /etc/mottainai/agent-token
  node_id_file: /var/lib/mottainai/builder-01.id
  executor: [docker]
  concurrency: 1
```

Start the process with `mottainai-agent --config ./mottainai-agent.yaml agent`. An alternative to `token_file` is `MOTTAINAI_AGENT__TOKEN`. The agent registers itself and appears in **Nodes**. Persist the node ID file across restarts for a stable registration. Use a separate ID file for each agent on the same host. For ephemeral containers, mount a token file and choose whether to persist the node ID with the agent.

The new server authenticates agents with organization tokens. Replace legacy `agent.api_key` and `agent.agent_key` credentials when migrating. Agent tokens are separate from user and scheduler API tokens. Revoke a token to stop it authenticating on the next request, or delete it to remove its node registrations as well.

## Queues, concurrency and projects

An organization owns its queues. During dispatch, the scheduler matches the task's organization, project and queue to eligible nodes.

- Open **Queues** to create, inspect, reset or delete a queue. Deletion requires that no agent configuration or override references it and no work is waiting or in progress.
- Use **Nodes** or **Agent tokens** to set queue limits and maximum concurrency. The effective precedence is node override, then token override, then agent configuration. Changes apply on the next keepalive.
- On an agent token, use **Edit projects** to limit its nodes to selected projects. **Clear project override** allows all projects in the organization again.

## Register a scheduler

An organization manager creates a read-write API token scoped to the organization:

```bash
mottainai-cli token create --org acme --name scheduler --expires 90d
```

Set `scheduler.api_key` in the scheduler config or pass it as `MOTTAINAI_SCHED__SCHEDULER__API_KEY`. Configure `web.application_url` and start `mottainai-scheduler --config ./mottainai-scheduler.yaml daemon`. The scheduler takes its organization from the token. Set a distinct `scheduler.id` for each process if they share a hostname.

In **Schedulers**, inspect configured and monitored queues and agent counts. Managers can override monitored and excluded queues or restore the configuration. The scheduler applies changes at its next heartbeat, normally every 30 seconds.

## Executors

| Task type | Agent setup |
| --- | --- |
| `docker` | Enable Docker and configure `agent.docker_endpoint`. The task's image selects the container image. |
| `lxd` | Use the LXD 6 backend. Configure the local socket or remotes, profiles and image caching as needed. |
| `incus` | Use the Incus backend. The agent uses the same `lxd_*` configuration keys for endpoints, client config, profiles and caching. |
| `ssh` | Enable SSH, set `agent.ssh_config_dir` and define remotes in its `config.yml` using the ssh-compose format. The task's **SSH remote** field maps to `remote`. If omitted, the agent uses `ssh_default_remote` or the file's `default-remote`. |
| `opentofu`, `lxd-compose`, `ssh-compose`, `gitlab`, `argo` | Use these executors for [repository workflows](../usage/repositories.md). Enable the executor on workers that can reach its backend and configure the required tooling and credentials. |

When `agent.executor` is set, include each backend the worker should run. For example, use `executor: [incus]` and an Incus client configuration directory in `lxd_config_dir` for a dedicated Incus worker. With an empty executor list, the default handler includes both LXD and Incus. See the [Incus task example](../usage/tasksandpipelines.md#incus).

### SSH task workspaces

The agent prepares files locally under `agent.build_path` and uses SFTP to stage them on the remote. The remote workspace is `<base>/<task-id>`. Set `options.mottainai_remote_tpath` on a remote to override `agent.ssh_build_path` for that host. The default remote base is `/var/tmp/mottainai`. Use an absolute path other than `/` where the execution account can create and remove task directories.

```yaml
remotes:
  builder1:
    host: builder1.example.org
    user: mottainai
    auth_type: publickey
    privatekey_file: /etc/mottainai/ssh/id_ed25519
    options:
      mottainai_remote_tpath: /srv/mottainai/tasks
```

The agent sends the script and environment to the shell over SSH and copies artefacts back over SFTP before uploading them to the server. It removes the workspace after execution by default. Set `agent.ssh_keep_workdir: true` to retain the workspace for debugging. The agent still removes staged secret files during cleanup. The SSH configuration can be encrypted with `agent.ssh_config_key`. The bundled SSH library does not verify remote host keys, so use this executor on trusted networks.

An agent with the SSH executor enabled reports its configured remote names and endpoint metadata on registration, including the effective workspace base (`tpath`). Organization members can browse **Agent remotes** or open an individual agent to see its remotes. The inventory excludes credentials. Restart the agent to refresh its entries after changing the SSH configuration. The task form uses the inventory to suggest remote names. Queue and project assignment still control which worker receives the task, so use a queue whose eligible workers can reach the selected remote.

```bash
mottainai-cli org nodes remotes acme --name builder1
```

## Network topology

Agents and schedulers initiate HTTP requests to the server URL in their configuration. Use HTTPS for deployed systems. They can run on separate networks or behind NAT as long as they can reach the API listener or its reverse proxy. The scheduler and agent communicate by updating or reading server state. Executors may open separate connections to Docker, LXD, SSH hosts, image registries or source repositories.

{{< flow "Management and execution traffic" >}}
- title: Agent and scheduler
  nodes:
    - "Agent → HTTP(S) REST with the agent token and node ID."
    - "Scheduler → HTTP(S) REST with an organization API token."
- title: Mottainai Server
  nodes:
    - Validates credentials, organization and project access.
    - Exposes task state, queue state and assignments.
- title: Server backends
  nodes:
    - Metadata and queues → MongoDB or ArangoDB.
    - Files → local directories or S3-compatible HTTPS endpoint.
{{< /flow >}}

Mottainai persists queues through its metadata database. Operational traffic uses the REST endpoints below. The Docker executor ordinarily uses the Docker API over its Unix socket. LXD and Incus use a local Unix socket or an HTTPS remote. SSH tasks use SSH for commands and SFTP for file copies. External CI executors use the GitLab or Argo API to start and monitor runs. In each case, the agent-to-server connection remains HTTP(S). See the [architecture diagram](../general.md).

## Agent to server

The agent sends `Authorization: Agent <token>` and `X-Mottainai-Node-Id: <node-id>`. Keepalive registration sends the node's hostname, configured queues, supported executors and concurrency. The API returns effective limits and indicates whether assignments are present. The keepalive interval adapts to node count, with a five-second minimum and a 70-second upper bound in this implementation.

{{< flow "Agent keepalive and execution over HTTP(S)" >}}
- title: Register and refresh
  detail: "Agent → API: POST /api/v1/nodes/register with JSON."
  nodes:
    - "API → agent: effective queue limits and assignment indicator."
- title: Fetch assigned work
  detail: "Agent → API: GET /api/v1/nodequeues/{id}, using the queue ID from registration."
  nodes:
    - Fetch task definitions and check local executor and concurrency.
- title: Execute and report
  detail: "Agent → API: send state, logs and artefacts as the run progresses."
  nodes:
    - Remove the node queue assignment when the run finishes.
{{< /flow >}}

The API also exposes `GET /api/v1/nodes/self/tasks` to read the calling node's assignments. The assigned agent fetches task metadata with `GET /api/v1/tasks/{id}`. Tasks that require storage or secrets use `POST /api/v1/tasks/{id}/storage-key` to negotiate a per-run ticket. The handshake uses ephemeral X25519 and HKDF-SHA256. Subsequent requests for encrypted storage and sealed secrets use that ticket. See [storage and secrets encryption](operations.md#encryption).

During execution the agent uses task update and log-output endpoints and sends artefacts individually or as an archive. If a node is already at its effective concurrency, an assigned task can stay in its node queue until a later keepalive. The agent checks that it supports the task's executor. Pair executor-specific task queues with agent configuration accordingly.

## Scheduler to server

The scheduler sends a read-write organization-scoped API token in `Authorization: token <key>`. The heartbeat and scheduling cycles are separate. Registration starts with a heartbeat, normally repeated every 30 seconds. The scheduling loop polls for work every five seconds by default. Change these intervals with `scheduler.heartbeat_sec` and `scheduler.schedule_timer_sec`.

{{< flow "Scheduler polling and assignment over HTTP(S)" >}}
- title: Heartbeat
  detail: "Scheduler → API: PUT /api/v1/schedulers/{id} with JSON."
  nodes:
    - "API → scheduler: effective queue selection and default queue."
- title: Inspect work
  detail: "Scheduler → API: GET /api/v1/queues, /api/v1/nodes and /api/v1/nodequeues."
  nodes:
    - Match organization, queue, available capacity and project eligibility.
- title: Assign a task
  detail: "Scheduler → API: PUT /api/v1/nodequeues/tasks/{queue}/{tid}."
  nodes:
    - Remove the waiting entry after assignment. The next agent poll sees the node assignment.
{{< /flow >}}

The scheduler advances pipelines as tasks finish. It releases DAG steps after their dependencies succeed and marks the pipeline complete when applicable. Update monitored queues from **Schedulers** and let the next heartbeat apply the change.

## How queues hand off work

| Record | Purpose |
| --- | --- |
| Organization queue | Holds waiting tasks and tracks tasks and pipelines in progress. A queue name is unique within its organization. |
| Node queue | Holds tasks assigned to a specific agent token and node ID, organized by queue name. |
| Task record | Stores project, executor, queue, assignment, execution state and result. |

{{< flow "A task moving through the queues" >}}
- title: Organization queue
  detail: An eligible task waits in the named queue. With no available node, it stays queued.
- title: Node queue
  detail: The scheduler adds the assignment and removes the waiting entry.
- title: In progress
  detail: The assigned agent runs the task and reports progress to the server.
- title: Finished
  detail: The agent reports the result, uploads output and removes its assignment.
{{< /flow >}}

When a task remains waiting, compare its organization and project with the node and agent token, then check the scheduler's monitored queues, the effective queue limits and the worker's executor settings. See [ARM and AMD64 fleet examples](mixed-fleet.md) for a concrete queue and agent layout, and the [REST API reference](api.md#agent-tokens-nodes-queues-and-schedulers) for the routes operators and workers use.

Tasks without a queue use `system.tasks.default_queue` or `general`. Non-standalone agents can accept work from that default queue using their concurrency as the slot limit. Choose explicit queues when a workload needs a specific architecture or executor.
