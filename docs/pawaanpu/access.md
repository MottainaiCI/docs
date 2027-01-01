---
title: "Access and listeners"
---

These settings control what a client can do on a listener.

| Setting | Question | Default |
| --- | --- | --- |
| `access.allowed` | Who can connect? | Every certificate of the client CA. On Unix sockets, root and the user of the daemon. |
| `access.policy`, `identities`, `delegated_policy` | Which operations can they run? | All |
| `access.isolation`, `identities`, `delegated_isolation` | What can their commands reach on the node? | Everything the execution user can. See [Workspace isolation](isolation.md). |
| `access.admins` | Who can use resources created by others? | Nobody. On Unix sockets, UID 0. |

A workspace, execution or secret belongs to the identity that created it. Other clients can't see it. See [Secrets](secrets.md#who-can-use-them) for what each `secrets` permission allows.

**Warning:** with an empty `allowed`, every certificate signed by the client CA can enter. If several machines share a CA, list the clients in each one.

## Who checks the user

| Path | Who checks | Setting |
| --- | --- | --- |
| Direct, or through [`pawaanpu-tunnel`](remote.md#access-through-ssh) with TLS | The runtime | `access` of its listener |
| Through a relay or `pawaanpu-hostd` | The runtime. These two only forward the encrypted connection. | `access` of its listener |
| Through the gateway | The gateway, then the runtime | `access` of the gateway, `delegated_policy` of the runtime |
| Start and stop with `pawaanpu-hostd` | `pawaanpu-hostd` | [`manage.access`](remote.md#start-and-stop-the-guests) |

For rules in one place, use the gateway and let the runtimes admit only `delegated:*`. The guide [Control who can do what on your machines](getting-started/gateway-hostd.md) builds this setup and checks each rule.

There's no list of revoked certificates. To exclude a client, remove it from `allowed`, or from the rules of the gateway.

## Policies

```yaml
policies:
  build:
    allow: [workspace.*, execution.*, archive.*, filesystem.*]
    deny: [execution.attach]
  viewer:
    allow: [runtime.read, workspace.read, execution.read, execution.logs]

transports:
  tcp:
    enabled: true
    access:
      allowed: [alice, bob, monitor]
      admins: [root]
      policy: build
      identities:
        - {name: monitor, policy: viewer}
```

A `deny` entry wins over `allow`. These permissions are available:

| Group | Permissions |
| --- | --- |
| Runtime | `runtime.read`, `runtime.logs`, `session.list`, `events.subscribe` |
| Workspace | `workspace.create`, `workspace.read`, `workspace.update`, `workspace.destroy` |
| Execution | `execution.start`, `execution.read`, `execution.cancel`, `execution.signal`, `execution.logs`, `execution.attach` |
| Files | `filesystem.read`, `filesystem.write`, `archive.upload`, `archive.fetch` |
| Isolation profiles | `isolation.read`, `isolation.rootfs`, `isolation.write`, `isolation.drain`. Only the first is included in `*`: see [Who can change a profile](isolation.md#who-can-change-a-profile). |
| Secrets | `secrets.inject`, `secrets.attach`, `secrets.read`, `secrets.revoke` |

A policy limits the API, not the processes. A client with `execution.start` can run any command as the execution user, so it can read and write files and use the network even without the `filesystem` permissions. To limit the processes, assign an [isolation profile](isolation.md).

## Limits for each client

The node has limits for everyone together, such as 16 commands at the same time. Without others, one client can use them all. `limits` gives each client its own part:

```yaml
limits:
  per_identity:
    max_sessions: 16
    max_executions: 8      # Running
    max_transfers: 2       # Prepared or in progress
    max_workspaces: 10
    max_secrets: 32        # Active
  per_connection:
    handshake_timeout: 10s # By default 20s
    idle_timeout: 5m       # By default 0: never closed

workspaces:
  max_workspaces: 200      # Of all the clients

policies:
  ci:
    allow: [workspace.*, execution.*, archive.*]
    limits: {max_workspaces: 50, max_executions: 16}
```

These values are an example. A limit that you don't write, or `0`, doesn't exist. The limits of a policy replace only the values that they contain: the clients of `ci` still have `max_sessions: 16`.

Over a limit, the request is refused and the answer says which one:

```console
$> pawaanpuctl workspace create
ERROR: limit of the identity reached: max_workspaces is 10
```

What is already active isn't stopped, also if you lower a limit and restart the daemon.

| Limit | How to choose it |
| --- | --- |
| `max_sessions` | Each open client has one. A client that is interrupted without closing leaves it until `sessions.default_ttl`, an hour: don't use a low value. |
| `max_transfers` | Lower than `planes.data.max_concurrent_transfers`, by default 4. Otherwise one client can still use them all. |
| `max_executions` | Lower than `execution.max_concurrent`, by default 16. |
| `idle_timeout` | The clients connect again by themselves at the next request. |

- **Who counts as one client:** the name of the certificate, the user of a Unix socket, or each user of a [gateway](gateway.md). If many jobs share a certificate, they also share the limits: give them a policy with higher ones.
- **Who doesn't have them:** the administrators of the whole node, so they can always intervene. An administrator of a [namespace](#separate-clients-with-a-namespace) has them.
- **What they don't do:** they don't stop who opens connections without a certificate. For that, use `handshake_timeout`, `access.max_connections` and a firewall. For the memory and the CPU of the commands, use the [limits of an isolation profile](isolation.md).

## One listener for each integration

`transports` provides one listener each for vsock, TCP and Unix sockets. Add entries under `listeners` when integrations need different addresses, CAs or permissions on the same runtime. Each entry opens all three planes.

```yaml
tls_profiles:
  default-mtls:
    delegation_ca: /etc/mottainai-pawaanpu/tls/delegation-ca.crt
  partner:
    mutual_auth: true
    cert: /etc/mottainai-pawaanpu/tls/server.crt
    key: /etc/mottainai-pawaanpu/tls/server.key
    client_ca: /etc/mottainai-pawaanpu/tls/partner-ca.crt

isolation_profiles:
  closed: {mode: workspace, network: none}

listeners:
  - name: gateway
    transport: tcp
    bind_address: 10.0.0.5
    ports: {control: 9443, data: 9444, events: 9445}
    access: {allowed: ["delegated:*"], delegated_policy: build, delegated_isolation: closed}
  - name: partner
    transport: tcp
    ports: {control: 10443, data: 10444, events: 10445}
    tls_profile: partner
    namespace: partner
    access: {policy: viewer, max_connections: 8}
  - name: ci
    transport: unix
    directory: /run/pawaanpu-ci
    owner: root:ci
    access: {allowed: ["1001"], policy: build}
```

| Integration | Suggested listener |
| --- | --- |
| `pawaanpuctl` on the same machine | The default Unix sockets |
| Mottainai CI agent | vsock or TCP with a certificate for the agent and a build policy |
| [Gateway](gateway.md) or remote [MCP server](mcp.md) | TCP that admits only `delegated:*`, with a `delegated_policy` and a `delegated_isolation` |
| Container published by [`pawaanpu-hostd`](remote.md#guests-of-a-hypervisor) | Unix sockets with a `tls_profile` |
| AI clients | Any of the above with an [isolation profile](isolation.md), on a dedicated virtual machine |
| Clients with another CA | TCP with a dedicated TLS profile and `namespace` |

### Separate clients with a namespace

Without a namespace, the same identity is the same client on every listener and finds the same workspaces. With `namespace: partner`, the client `alice` becomes `partner/cert:alice`. It shares no resources or sessions with other listeners, and the administrators of that listener manage only its namespace.

The daemon requires a namespace when a listener uses a different client CA. Otherwise two CAs could issue certificates for the same name to different people. Write names without the namespace in `allowed`, `admins` and `identities`.

A namespace separates the clients, not their processes. Add `isolation` to the listener to separate those too.

## Trust boundaries

[Who connects, and how](security/connections.md) compares the solutions, with their pros and cons.

| Component | What it can access |
| --- | --- |
| Relay, `pawaanpu-hostd` | Runtime names, addresses and traffic size. TLS continues to the runtime. With `hooks`, `pawaanpu-hostd` can also stop the guests. |
| Gateway, remote MCP server | Decrypted requests of its users, within the `delegated_policy` of each runtime. |
| Client CA key | Any client identity. Keep it offline. |
| Delegation CA key | Any delegated identity. Use a CA other than the client CA. |
