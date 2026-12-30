---
title: "Architecture"
---

Only the daemon is required. The other modules are optional and connect to it like any client, so you can add them when you need them.

## Modules

{{< modules "The modules and how they connect" >}}
columns: 4
zones:
  - {title: Clients, at: [1, 1, 4, 1]}
  - {title: Services, at: [1, 2, 4, 2]}
  - {title: Node, at: [1, 3, 4, 3]}
nodes:
  - {id: ctl, title: pawaanpuctl, detail: [Go SDK, Mottainai agent], at: [1, 1]}
  - {id: ai, title: AI clients, detail: [Model Context Protocol], at: [2, 1]}
  - {id: http, title: Scripts and services, detail: [HTTPS], at: [3, 1]}
  - {id: sink, title: Event receivers, detail: ["Webhook, OTLP, NATS,", "MQTT, Kafka"], at: [4, 1]}
  - {id: net, title: Relay and hostd, detail: ["NAT, SSH and guests"], at: [1, 2]}
  - {id: mcp, title: pawaanpu-mcp, detail: [Tools for AI clients], at: [2, 2]}
  - {id: gw, title: pawaanpu-gateway, detail: ["REST, SSE, WebSocket"], at: [3, 2]}
  - {id: ev, title: pawaanpu-events, detail: [Event forwarding], at: [4, 2]}
  - {id: d, title: mottainai-pawaanpu, detail: ["The daemon: sessions, workspaces, executions, transfers, events", "Control, data and events planes over vsock, TCP or Unix sockets"], at: [1, 3], span: 4, main: true}
edges:
  - {from: ctl, to: net}
  - {from: ai, to: mcp}
  - {from: http, to: gw}
  - {from: ev, to: sink}
  - {from: net, to: d}
  - {from: mcp, to: d}
  - {from: gw, to: d}
  - {from: ev, to: d}
{{< /modules >}}

Everything in the middle row is optional. If a client can reach the node directly, it doesn't need the relay or `pawaanpu-hostd`.

| Module | Runs on | Role |
| --- | --- | --- |
| `mottainai-pawaanpu` | The node, the machine that runs the commands | [Daemon](setup.md) |
| `pawaanpuctl` | Your computer or a CI job | [Command line](cli.md) |
| [Go SDK](sdk.md) | Your application | Library, also used by the Mottainai agent |
| `pawaanpu-gateway` | A reachable server | [REST API](gateway.md) for several nodes, with tokens and OIDC |
| `pawaanpu-mcp` | Your computer or a server | [Tools for AI clients](mcp.md) |
| `pawaanpu-relay` | A reachable server | Forwards encrypted connections to [nodes behind NAT](remote.md#runtimes-behind-nat) |
| `pawaanpu-tunnel` | A node or your computer | Connects a node to the relay, or your computer to a node [through SSH](remote.md#access-through-ssh) |
| `pawaanpu-hostd` | The host of virtual machines and containers | Publishes the [guests](remote.md#guests-of-a-hypervisor) under stable names |
| `pawaanpu-events` | Any server | [Forwards the events](events.md) |

## Three planes

The client opens a separate connection for each plane. Each plane has its own token and limits, so a large transfer or a flood of logs doesn't hold up a cancellation.

{{< modules "One client, three connections" >}}
columns: 3
zones:
  - {title: Daemon, at: [1, 2, 3, 3]}
nodes:
  - {id: client, title: Client, detail: ["Opens a session, receives one token for each plane"], at: [1, 1], span: 3}
  - {id: control, title: Control, detail: [Decides what to do], at: [1, 2]}
  - {id: data, title: Data, detail: [Moves the content], at: [2, 2]}
  - {id: events, title: Events, detail: [Reports what happens], at: [3, 2]}
  - {id: run, title: Executions, detail: ["Processes, secrets"], at: [1, 3]}
  - {id: ws, title: Workspace, detail: [Files], at: [2, 3], main: true}
  - {id: logs, title: Logs and events, detail: [Kept for reconnections], at: [3, 3]}
edges:
  - {from: client, to: control, text: Requests}
  - {from: client, to: data, text: "Archives, files"}
  - {from: events, to: client}
  - {from: control, to: run}
  - {from: data, to: ws}
  - {from: run, to: ws}
  - {from: logs, to: events}
{{< /modules >}}

| Plane | Carries | vsock | TCP | Unix socket |
| --- | --- | --- | --- | --- |
| Control | Sessions, workspaces, executions, secrets and transfer authorization | 5000 | 8443 | `control.sock` |
| Data | Contents of archives and files | 5001 | 8444 | `data.sock` |
| Events | Events, logs and terminals | 5002 | 8445 | `events.sock` |

Use vsock for virtual machines, which need no network for it, TCP for remote hosts and Unix sockets for local clients and containers. Every operation is available on all three.

## The life of a run

{{< sequence "From the connection to the result" >}}
actors:
  - {id: client, title: Client, detail: pawaanpuctl or SDK}
  - {id: control, title: Control plane, detail: Port 8443}
  - {id: data, title: Data plane, detail: Port 8444}
  - {id: events, title: Events plane, detail: Port 8445}
steps:
  - {section: Session}
  - {from: client, to: control, text: Certificate}
  - {from: control, to: client, text: One token for each plane, reply: true}
  - {section: Upload}
  - {from: client, to: control, text: Prepare an upload}
  - {from: control, to: client, text: Authorization valid once, reply: true}
  - {from: client, to: data, text: Archive and checksum}
  - {from: data, to: data, text: "Verify, then publish"}
  - {section: Execution}
  - {from: client, to: control, text: Start a command}
  - {from: control, to: client, text: Execution ID, reply: true}
  - {from: events, to: client, text: "Output, events and exit code", reply: true}
  - {section: Result}
  - {from: data, to: client, text: Files of the workspace, reply: true}
  - {from: client, to: control, text: Remove the workspace}
{{< /sequence >}}

- An upload arrives in a staging area. The daemon checks its checksum, paths, links and size, then publishes it. An interrupted upload leaves no partial files.
- A command starts without waiting for its output. The daemon stores the output, so a client that loses the connection continues from where it stopped.
- A command ends as `exited`, `cancelled`, `timed out` or `failed`, when a limit of the node stops it.

## From the client to its commands

Every request goes through the same checks, whatever the transport:

{{< modules "What the daemon checks" >}}
columns: 4
nodes:
  - {id: listener, title: Listener, detail: [Who can connect?, access.allowed], at: [1, 1]}
  - {id: identity, title: Identity, detail: ["cert:alice, uid:1001,", "delegated:token:ci"], at: [2, 1]}
  - {id: policy, title: Policy, detail: [Which operations?, policies], at: [3, 1]}
  - {id: owner, title: Owner, detail: [Whose workspace?], at: [4, 1]}
  - {id: profile, title: Isolation profile, detail: ["What can the commands reach?", isolation_profiles], at: [1, 2], span: 4, main: true}
  - {id: host, title: No profile, detail: ["System, user and", network of the node], at: [1, 3]}
  - {id: sandbox, title: Isolated workspace, detail: ["Own files, user,", processes and network], at: [2, 3]}
  - {id: rootfs, title: With a rootfs, detail: [Own system too], at: [3, 3]}
  - {id: arch, title: Other architecture, detail: [Own system with QEMU], at: [4, 3]}
edges:
  - {from: listener, to: identity}
  - {from: identity, to: policy}
  - {from: policy, to: owner}
  - {from: owner, to: profile}
  - {from: profile, to: host}
  - {from: profile, to: sandbox}
  - {from: profile, to: rootfs}
  - {from: profile, to: arch}
{{< /modules >}}

- The [listener and the policy](access.md) limit the requests of a client.
- The [isolation profile](isolation.md) limits the processes that it starts.
- A [secret](secrets.md) reaches only the commands that request it.
- Every resource belongs to the identity that created it. For the others, it doesn't exist.

## Where TLS ends

| Path | Can read the traffic |
| --- | --- |
| Client → node | Only the client and the node |
| Client → relay or `pawaanpu-hostd` → node | Only the client and the node. The service in the middle sees the name of the node. |
| Client → gateway or remote MCP server → node | The gateway or the MCP server too. It opens its own connection to the node for each user. |

See [Trust boundaries](access.md#trust-boundaries) for the consequences.
