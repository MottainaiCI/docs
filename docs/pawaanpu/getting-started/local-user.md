---
title: "Connect a program on the node"
linkTitle: "A local program"
---

Let a program that already runs on the node use Pawaanpu, for example a deploy service. A Unix socket recognizes the user of the process, so there's no credential to create.

You need the [node](first-node.md) of the first guide and a Linux user on it, here `deploy` with UID 1001.

{{< flow "A local client" >}}
- title: Process of deploy
  detail: Opens the sockets in /run/pawaanpu-local.
- title: Kernel
  detail: Tells the daemon that the process has UID 1001.
- title: Listener local
  detail: Admits 1001 and applies the build policy.
- title: Workspace
  detail: Belongs to uid:1001. Other clients can't see it.
{{< /flow >}}

## 1. Add a listener

Add a policy and a listener for this user to `/etc/mottainai-pawaanpu/config.yml`:

```yaml
policies:
  build:
    allow: [runtime.read, workspace.*, execution.*, archive.*, filesystem.*]
listeners:
  - name: local
    transport: unix
    directory: /run/pawaanpu-local
    owner: root:deploy
    access: {allowed: ["1001"], policy: build}
```

`owner` lets the group `deploy` open the socket, `allowed` admits the user. Restart the daemon.

## 2. Connect

As `deploy`, use the directory of the sockets as the endpoint:

```console
$> pawaanpuctl -e unix:/run/pawaanpu-local workspace create local-build
ws-0b8157a4bfc89ef10ce5
$> pawaanpuctl -e unix:/run/pawaanpu-local workspace list
ID                       NAME         OWNER     ISOLATION  CREATED
ws-0b8157a4bfc89ef10ce5  local-build  uid:1001  -          2026-12-29 17:20:27
```

## 3. Run a command

All the other commands work in the same way:

```console
$> export PAWAANPU_ENDPOINT=unix:/run/pawaanpu-local
$> pawaanpuctl run --workspace-from ./hello -- make
```

The commands run as `mottainai-pawaanpu`, not as `deploy`. To hide the files of the node from them, assign an [isolation profile](../isolation.md) to the listener.

## Next step

Read how to [create one listener for each integration](../access.md#one-listener-for-each-integration).
