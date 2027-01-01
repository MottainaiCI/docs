---
title: "AI clients with MCP"
---

`pawaanpu-mcp` is a Model Context Protocol server. It lets an AI client create workspaces, run commands, read logs and work with files on the runtimes you choose.

On Macaroni OS, install it with `sudo anise install dev-util/pawaanpu-mcp`. For another distribution, see [Install the programs](setup.md#install-the-programs).

For a complete example, follow [Let an AI client build your project](getting-started/ai-client/_index.md).

{{< modules "Local and remote AI clients" >}}
columns: 3
nodes:
  - {id: local, title: Local AI client, detail: [Starts the MCP server], at: [1, 1]}
  - {id: stdio, title: pawaanpu-mcp stdio, detail: [Your client certificate], at: [2, 1]}
  - {id: node, title: Node, detail: [Profile for AI clients], at: [3, 1], main: true}
  - {id: remote, title: Remote AI client, detail: [Token or OIDC], at: [1, 2]}
  - {id: http, title: pawaanpu-mcp http, detail: ["Delegated certificate", for each user], at: [2, 2]}
edges:
  - {from: local, to: stdio, text: stdio}
  - {from: stdio, to: node, text: TLS}
  - {from: remote, to: http, text: HTTPS}
  - {from: http, to: node}
{{< /modules >}}

## Local client

Create `mcp.yml` with a client certificate and the local directories that the client can upload from or download to:

```yaml
runtime_ca: /home/alice/.config/pawaanpu/ca.crt
runtimes:
  - id: build-1
    endpoint: {transport: tcp, host: build1.example.org, server_name: build1.example.org}
tools: ["runtime_*", "workspace_*", "exec_*", "file_*", "archive_*"]
local:
  cert: /home/alice/.config/pawaanpu/alice.crt
  key: /home/alice/.config/pawaanpu/alice.key
  roots:
    - {name: project, path: /home/alice/project}
```

`server_name` is the name on the runtime certificate. It defaults to the `id`.

Then add the server to the configuration of the AI client:

```json
{
  "mcpServers": {
    "pawaanpu": {
      "command": "pawaanpu-mcp",
      "args": ["stdio", "-c", "/home/alice/.config/pawaanpu/mcp.yml"]
    }
  }
}
```

The links that go outside of the directories of `roots` are refused, also if another process creates them during a transfer. The links with an absolute path are always refused.

For the editor, follow [Use Pawaanpu from VS Code](vscode.md).

## Remote clients

`pawaanpu-mcp http` serves Streamable HTTP on `/mcp`. It uses the same authentication, delegation and `access` rules as the [REST gateway](gateway.md#authenticate-users). With OIDC, clients discover the identity provider from the server metadata. A request in progress ends when the credentials expire; the commands already started continue until their timeout.

## Virtual machines for AI clients

An AI client can create a machine for its work and destroy it at the end. Add one or more hosts with [`pawaanpu-hostd` and its flavors](remote.md#create-virtual-machines):

```yaml
hosts:
  - name: host1
    address: host1.example.org:8446
tools: ["vm_*", "runtime_*", "workspace_*", "exec_*", "file_*", "archive_*"]
```

The new machine is a runtime of that user: `workspace_create` and the other tools use its `runtime_id`. The host decides which flavors each user can create, how many machines and for how long.

With `pawaanpu-mcp http`, each user has their own machines. Let the host recognize them through the delegation CA, and write a rule for them:

```yaml
manage:
  delegation_ca: /etc/mottainai-pawaanpu/tls/delegation-ca.crt
  access:
    - users: ["delegated:oidc:*"]
      flavors: [small]
```

The `access` rules of the MCP server still apply. For machines, use patterns such as `runtimes: ["small-*"]` or `labels: {flavor: small}`. `vm_create` and `vm_renew` need the permission `workspace.create`, `vm_destroy` needs `workspace.destroy`.

There's no tool to share a machine: an AI client can't decide who enters. The owner of the certificate can do it with [`pawaanpuctl guest share`](getting-started/vm-flavors.md#8-share-a-machine). The tools show the machines of the user and those that others shared with them, with `shared_by`.

By default an AI client creates only temporary machines. It can work in the [persistent ones](getting-started/persistent-vms.md#7-let-an-ai-client-use-a-machine) of its user, but not remove them, turn them off or put them in drain. To permit it, set `persistent_vms: true` here and a rule with `persistent` on the host. `vm_create` then accepts `persistent`, and the tools `vm_drain`, `vm_undrain` and `vm_power` appear.

During a drain, `workspace_create` answers `FAILED_PRECONDITION`, so the AI client can choose another machine. When a machine disappears, `vm_status` says why for an hour.

Follow the complete example in [Create virtual machines on request](getting-started/vm-flavors.md#9-give-the-machines-to-an-ai-client).

## Tools

| Group | Tools |
| --- | --- |
| Virtual machines, with `hosts` | `vm_flavors`, `vm_create`, `vm_list`, `vm_status`, `vm_renew`, `vm_destroy`. With `persistent_vms: true`, also `vm_drain`, `vm_undrain`, `vm_power`. |
| Runtime | `runtime_list`, `runtime_info`, `runtime_health`, `runtime_capabilities` |
| Workspace | `isolation_list`, `workspace_create`, `workspace_list`, `workspace_info`, `workspace_usage`, `workspace_destroy` |
| Execution | `exec_start`, `exec_status`, `exec_wait`, `exec_list`, `exec_logs`, `exec_cancel`, `exec_signal` |
| Files | `file_list`, `file_search`, `file_stat`, `file_checksum`, `file_read`, `file_write`, `file_patch`, `file_remove` |
| Transfers | `archive_upload`, `archive_fetch`, `transfer_status`, `transfer_cancel` |
| Secrets | `secret_list_references`, `secret_status`, `secret_attach`, `secret_detach`, `secret_revoke` |

`workspace_create` accepts an `isolation` argument, for one of the [profiles that the node allows](isolation.md#let-clients-choose). `isolation_list` shows them. A profile in drain refuses the new workspaces and the answer says why. An AI client can't change the profiles.

A client sees only the tools permitted by the `tools` option and its rules.

## Limit the consequences

Command output can contain text written by others that tries to instruct the AI client. Give AI clients an [isolation profile](isolation.md), so that a command can reach only its workspace and the hosts you allow:

```yaml
isolation_profiles:
  ai:
    mode: workspace
    network: proxy
    proxy: {allow: [proxy.golang.org, pypi.org, files.pythonhosted.org]}
listeners:
  - name: ai
    transport: tcp
    ports: {control: 9443, data: 9444, events: 9445}
    access:
      allowed: ["delegated:*"]
      delegated_policy: build
      delegated_isolation: ai
```

For a local client, use `isolation: ai` for its certificate in `access.identities`. The transport doesn't change what a command can reach: vsock, TCP and Unix sockets all need a profile.

Also use a virtual machine dedicated to AI clients, enable only the tools they need and keep confirmation on for tools that change something.

Secret tools return references, not values. See [how to store a secret for an AI client](secrets.md#store-it-once-use-it-many-times). A client that can run commands with a secret can still print it, so use short-lived credentials with few permissions.
