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
