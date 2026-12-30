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

Start the process with `mottainai-agent --config ./mottainai-agent.yaml agent`. An alternative to `token_file` is the variable `MOTTAINAI_AGENT__TOKEN`. The agent registers itself and appears in **Nodes**. Persist the node ID file across restarts for a stable registration. Use a separate ID file for each agent on the same host. For ephemeral containers, mount a token file and choose whether to persist the node ID with the agent.

The new server authenticates agents with organization tokens. Replace legacy `agent.api_key` and `agent.agent_key` credentials when migrating. Agent tokens are separate from user and scheduler API tokens. Revoke a token to stop it authenticating on the next request, or delete it to remove its node registrations as well.

## Queues, concurrency and projects

An organization owns its queues. During dispatch, the scheduler matches the task's organization, project and queue to eligible nodes.

- Open **Queues** to create, inspect, reset or delete a queue. Deletion requires that no agent configuration or override references it and no work is waiting or in progress.
- Use **Nodes** or **Agent tokens** to set queue limits and maximum concurrency. The effective precedence is node override, then token override, then agent configuration. Changes apply on the next keepalive.
- On an agent token, use **Edit projects** to limit its nodes to selected projects. **Clear project override** allows all projects in the organization again.

A queue is created with its first task, or in advance from **Queues**. Give agents that do the same work the same queue names.

## Queues and remotes

A task can name both a queue and a remote. They answer different questions:

- **`queue`** chooses the agent. The scheduler gives the task to an agent that serves the queue and has a free slot.
- **`remote`** chooses the machine that this agent uses. For `pawaanpu` and `pawaanpu-vm` tasks it's a runtime, and for `ssh` tasks an SSH remote. The name is defined in the files of the agent.

{{< flow "From the task to the machine" >}}
- title: "Task"
  detail: "queue: builds, remote: build1"
- title: "Scheduler → queue"
  detail: Looks for a free agent.
  nodes:
    - "It checks organization, project, task type and free slots."
    - "It doesn't read remote."
- title: "Agent → remote"
  detail: Looks for build1 in its own files.
  nodes:
    - "Found: it connects to the machine."
    - "Not found: the task fails."
{{< /flow >}}

The scheduler doesn't compare the remote with the agents, and a task that fails for this reason isn't given to another agent. For example, here two agents serve the same queue but know different runtimes:

| Agent | Queues | Runtimes |
| --- | --- | --- |
| `builder-01` | `builds: 2` | `build1` |
| `builder-02` | `builds: 2` | `build2` |

Four tasks with `queue: builds` and `remote: build1` can end like this:

| Task | Agent | Result |
| --- | --- | --- |
| Unit tests 1 | `builder-02` | `pawaanpu runtime build1 not defined on the agent` |
| Unit tests 2 | `builder-02` | `pawaanpu runtime build1 not defined on the agent` |
| Unit tests 3 | `builder-01` | `Built on x86_64` |
| Unit tests 4 | `builder-01` | `Built on x86_64` |

There are two ways to avoid it:

- **Same queue, same remotes.** All the agents that serve `builds` define `build1`. Use this to share the load between agents.
- **One queue for each group of machines.** `builder-01` serves `build1-tasks` and `builder-02` serves `build2-tasks`. Use this when each agent reaches different machines.

Two more points to plan for:

- **Limits belong to the agent, not to the machine.** With `builds: 2` on two agents that both define `build1`, that machine can receive four tasks together. Two queues that lead to the same remote also add up, within the `concurrency` of the agent.
- **Without `remote`,** the agent uses its own default. The same task can then run on different machines, according to the agent that takes it.

**Agent remotes** in the dashboard shows which agent knows each remote. It's only informative.

## Register a scheduler

An organization manager creates a read-write API token scoped to the organization:

```console
$> mottainai-cli token create --org acme --name scheduler --expires 90d
```

Set `scheduler.api_key` in the scheduler config or pass it as `MOTTAINAI_SCHEDULER__API_KEY`. Configure `web.application_url` and start `mottainai-scheduler --config ./mottainai-scheduler.yaml daemon`. The scheduler takes its organization from the token. Set a distinct `scheduler.id` for each process if they share a hostname.

In **Schedulers**, inspect configured and monitored queues and agent counts. Managers can override monitored and excluded queues or restore the configuration. The scheduler applies changes at its next heartbeat, normally every 30 seconds.

## Executors

An executor runs one type of task. Each has its own setup, with a complete example:

| Task type | Setup |
| --- | --- |
| `docker` | [Docker](agents/docker.md) |
| `lxd`, `incus` | [LXD and Incus containers](agents/lxd-incus.md) |
| `lxd-vm`, `incus-vm` | [LXD and Incus virtual machines](agents/lxd-incus.md#run-tasks-in-virtual-machines) |
| `ssh` | [Existing machines over SSH](agents/ssh.md) |
| `pawaanpu` | [Existing machines with Pawaanpu](agents/pawaanpu.md) |
| `pawaanpu-vm` | [Disposable virtual machines with Pawaanpu](agents/pawaanpu-vm.md) |
| `opentofu`, `lxd-compose`, `ssh-compose`, `gitlab`, `argo` | [Repository tools](agents/repository-tools.md) |

### Choose what an agent supports

`agent.executor` lists the task types that the agent runs. By default it contains all of them, including those that the host may not support, such as virtual machines. List only the types that this agent can run:

```yaml
agent:
  executor: [docker, incus, incus-vm, pawaanpu-vm]
  queues:
    containers: 4
    vms: 1
```

With an empty list, the agent doesn't start. It sends the listed types to the server, and `mottainai-cli org nodes show` displays them. The dashboard shows them under **Nodes**.

The scheduler assigns a task only to an agent that supports its type, serves its queue and allows its project. If no agent does, the task stays in the queue and the scheduler logs the reason. Queues remain the way to choose between agents that support the same type, for example by architecture, and to limit how many tasks run together.

Agents from earlier versions that don't report their types receive every type except those with a virtual machine. Update them, or set their `executor` list.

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

Mottainai persists queues through its metadata database. Operational traffic uses the REST endpoints below. The Docker executor ordinarily uses the Docker API over its Unix socket. LXD and Incus use a local Unix socket or an HTTPS remote. SSH tasks use SSH for commands and SFTP for file copies. Pawaanpu tasks use gRPC on three connections (control, data and events) over vsock, TCP or a Unix socket. External CI executors use the GitLab or Argo API to start and monitor runs. In each case, the agent-to-server connection remains HTTP(S). See the [architecture diagram](../general.md).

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

The scheduler sends a read-write organization-scoped API token in `Authorization: token <key>`. The heartbeat and scheduling cycles are separate. Registration starts with a heartbeat, normally repeated every 30 seconds. The scheduling loop polls for work every five seconds by default. Change these intervals with `scheduler.heartbeat_sec` and `scheduler.schedule_timer_sec`. It reads the list of the agents at startup and then every ten minutes, so a new agent can wait that long before its first task. Lower `scheduler.sync_nodes_sec` to shorten the wait, or restart the scheduler.

{{< flow "Scheduler polling and assignment over HTTP(S)" >}}
- title: Heartbeat
  detail: "Scheduler → API: PUT /api/v1/schedulers/{id} with JSON."
  nodes:
    - "API → scheduler: effective queue selection and default queue."
- title: Inspect work
  detail: "Scheduler → API: GET /api/v1/queues, /api/v1/nodes and /api/v1/nodequeues."
  nodes:
    - Match organization, queue, available capacity, project eligibility and supported task type.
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

When a task remains waiting, compare its organization and project with the node and agent token, then check the scheduler's monitored queues, the effective queue limits and the executors that the agent reports under **Nodes**. See [ARM and AMD64 fleet examples](mixed-fleet.md) for a concrete queue and agent layout, and the [REST API reference](api.md#agent-tokens-nodes-queues-and-schedulers) for the routes operators and workers use.

Tasks without a queue use `system.tasks.default_queue` or `general`. Non-standalone agents can accept work from that default queue using their concurrency as the slot limit. Choose explicit queues when a workload needs a specific architecture or executor.
