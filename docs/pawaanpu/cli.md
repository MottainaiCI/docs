---
title: "pawaanpuctl"
---

`pawaanpuctl` controls one runtime. Set the connection with flags, environment variables or a [profile](profiles.md).

| Flag | Variable | Value |
| --- | --- | --- |
| `--endpoint`, `-e` | `PAWAANPU_ENDPOINT` | `vsock:<cid>`, `tcp:<host>`, `unix:<directory>` or `unix-tls:<directory>`. Defaults to the local Unix sockets. |
| `--cert`, `--key`, `--ca` | `PAWAANPU_CERT`, `PAWAANPU_KEY`, `PAWAANPU_CA` | Client certificate, its key and the CA of the runtime. |
| `--ports` | `PAWAANPU_PORTS` | `<control>,<data>,<events>`, for a listener on other ports. |
| `--host`, `--guest` | `PAWAANPU_HOST`, `PAWAANPU_GUEST` | Management address of `pawaanpu-hostd`, and a machine created there to use in place of `--endpoint`. |
| `--server-name` | `PAWAANPU_SERVER_NAME` | Name on the runtime certificate, when it differs from the host. |
| `--profile`, `-p` | `PAWAANPU_PROFILE` | Name of a saved connection. |

If you use several nodes, save each connection in a profile and select it by name. See [Connection profiles](profiles.md).

```console
$> pawaanpuctl -p build1 health
```

## Run a build

```console
$> ws=$(pawaanpuctl workspace create build)
$> pawaanpuctl upload $ws ./sources sources
$> pawaanpuctl run $ws -- make -C sources
$> pawaanpuctl fetch $ws sources/dist ./dist
$> pawaanpuctl workspace remove $ws
```

The [example session](#example-session) shows the output of each command.

`run` prints the output and exits with the code of the command. To use a temporary workspace filled from a local directory, run:

```console
$> pawaanpuctl run --workspace-from ./sources -- make
```

Add `-d` to leave the command running and print its ID. Then use `logs`, `wait` or `cancel` with that ID.

## Example session

This session uses the main commands on a node, with their output. `alice` is a normal client. The `sources` directory contains a `Makefile` that creates `dist/app`.

### Prepare a workspace

```console
$> ws=$(pawaanpuctl workspace create build --label project=web)
$> pawaanpuctl workspace list
ID                       NAME   OWNER       ISOLATION  CREATED
ws-a0aa227709cf3fe19102  build  cert:alice  -          2026-12-30 09:22:52
$> pawaanpuctl upload $ws ./sources sources
```

`workspace create` prints only the ID, so you can save it in a variable. `upload` prints nothing if it succeeds.

### Run a command and take the result

```console
$> pawaanpuctl run $ws -- make -C sources
make: Entering directory '/var/lib/mottainai-pawaanpu/workspaces/ws-a0aa227709cf3fe19102/data/sources'
mkdir -p dist
Compiling 3 files
echo hello > dist/app
make: Leaving directory '/var/lib/mottainai-pawaanpu/workspaces/ws-a0aa227709cf3fe19102/data/sources'
$> pawaanpuctl workspace files $ws sources
MODE  TYPE       UID    GID    SIZE  MODIFIED             PATH
0644  regular    65534  65534  70    2026-12-30 09:22:50  sources/Makefile
0755  directory  65534  65534  60    2026-12-30 09:22:52  sources/dist
$> pawaanpuctl fetch $ws sources/dist ./dist
$> ls dist
app
$> pawaanpuctl transfers
ID                        WORKSPACE                DIRECTION  STATE      BYTES  PATH          ERROR
trf-0612236fbee69b54be1a  ws-a0aa227709cf3fe19102  fetch      completed  6      sources/dist
trf-543ba9c82575527c2512  ws-a0aa227709cf3fe19102  upload     completed  70     sources
```

### Leave a command running

With `-d`, `run` prints the ID of the execution and returns immediately:

```console
$> ex=$(pawaanpuctl run -d --name nightly $ws -- sh -c 'echo start; sleep 2; echo end; exit 3')
$> pawaanpuctl ps
ID                        WORKSPACE                NAME     STATE    EXIT  STARTED
exe-82913585e413c60ddfcc  ws-a0aa227709cf3fe19102  nightly  running  0     2026-12-30 09:22:52
$> pawaanpuctl logs $ex
start
end
$> pawaanpuctl wait $ex; echo $?
3
```

`logs` shows the output from the beginning and follows it until the end. `wait` returns the exit code of the command. To stop a command, use `cancel`:

```console
$> ex=$(pawaanpuctl run -d --name long $ws -- sleep 60)
$> pawaanpuctl cancel $ex
$> pawaanpuctl ps -a
ID                        WORKSPACE                NAME     STATE      EXIT  STARTED
exe-00b1efae2c1b4f666588  ws-a0aa227709cf3fe19102  long     cancelled  143   2026-12-30 09:22:54
exe-82913585e413c60ddfcc  ws-a0aa227709cf3fe19102  nightly  exited     3     2026-12-30 09:22:52
exe-fb5387cd42df3e183672  ws-a0aa227709cf3fe19102           exited     0     2026-12-30 09:22:52
```

`ps` shows only the running executions; `-a` adds those that have ended.

### Store a secret

```console
$> pawaanpuctl secret inject deploy-token ./token
sec-13301fb930d78e1455ea
$> pawaanpuctl secret list
ID                        NAME          STATE   WORKSPACE  EXPIRES
sec-13301fb930d78e1455ea  deploy-token  active             2026-12-30 09:52:54
```

### See what happened

`events` prints one JSON object for each line. With `--replay`, it shows the events that the node still has:

```console
$> pawaanpuctl events --replay --type 'execution.*' \
     | jq -r '.event | [.timestamp[11:19], .type, .execution_id, .severity] | @tsv'
09:22:52  execution.started  exe-fb5387cd42df3e183672  SEVERITY_INFO
09:22:52  execution.exited   exe-fb5387cd42df3e183672  SEVERITY_INFO
09:22:52  execution.started  exe-82913585e413c60ddfcc  SEVERITY_INFO
09:22:54  execution.exited   exe-82913585e413c60ddfcc  SEVERITY_WARNING
$> pawaanpuctl metrics
{"sessions":2,"workspaces":1,"subscribers":1,"log_bytes":"313","events_published":"54",…}
```

The execution that ended with code 3 has the severity `WARNING`.

### Remove the workspace

```console
$> pawaanpuctl workspace remove $ws
$> pawaanpuctl run $ws -- true
ERROR: workspace ws-a0aa227709cf3fe19102 not found
```

## Read the daemon log with runtime-logs

`runtime-logs` shows the log of the `mottainai-pawaanpu` daemon through the same connection as the other commands. You don't need a shell on the machine, so it's useful when:

- the node is a virtual machine reached over vsock, without SSH or network
- the node is behind a relay or a tunnel
- a client receives an error and you want the reason seen by the node

It's different from the other commands with a similar purpose:

| Command | What it shows | Who can use it |
| --- | --- | --- |
| `logs <execution>` | Output of a command | Its owner |
| `events` | What happens to workspaces, executions and transfers | Each client, for its own resources |
| `runtime-logs` | Messages of the daemon: listeners, refused requests, errors, start and stop | Only administrators |

### Permit it

The client must be in `access.admins` of the listener. If the listener uses a [policy](access.md), the policy must also permit `runtime.logs`:

```yaml
transports:
  tcp:
    enabled: true
    access:
      allowed: [alice, root]
      admins: [root]
```

On the local Unix sockets, root is already an administrator. An administrator of a listener with a `namespace` can't read this log, because it contains messages about all clients. For other clients, the command fails:

```console
$> pawaanpuctl -p alice runtime-logs
ERROR: only for the administrators
```

### Find why a client is refused

`bob` has a valid certificate, but isn't in `allowed`. The client receives only a short message:

```console
$> pawaanpuctl -p bob health
ERROR: client not authorized
```

The administrator filters the warnings and errors of the node:

```console
$> pawaanpuctl -p root runtime-logs | jq -c 'select(.level != "info")'
{"code":"PermissionDenied","duration":"23.224µs","level":"warning","listener":"tcp","method":"/mottainai.pawaanpu.v1.control.SessionService/OpenSession","msg":"request refused","plane":"control","time":"2026-12-30T09:22:54Z","transport":"tcp"}
```

The refused method is `OpenSession` on the `tcp` listener: the client can't open any session there, so check `allowed`. If the certificate belongs to another CA, the connection ends before any request. The client reports `unknown certificate authority` and this log contains nothing.

### Follow it while you reproduce a problem

`-f` shows the lines already available, then waits for the new ones:

```console
$> pawaanpuctl -p root runtime-logs -f
{"address":"127.0.0.1:28443","level":"info","listener":"tcp","msg":"listening","plane":"control","time":"2026-12-30T09:22:50Z","transport":"tcp"}
{"address":"127.0.0.1:28444","level":"info","listener":"tcp","msg":"listening","plane":"data","time":"2026-12-30T09:22:50Z","transport":"tcp"}
{"instance":"run-4bffde61d1b5096a136a","level":"info","msg":"runtime started","time":"2026-12-30T09:22:50Z","version":"0.1.0"}
{"level":"info","msg":"runtime stopping","time":"2026-12-30T09:22:57Z"}
ERROR: session closed or expired
```

At the default `info` level, requests that succeed aren't in the log. To see every request with its client, duration and result, set `logging.level: debug` and restart the node:

```console
$> pawaanpuctl -p root runtime-logs | jq -r 'select(.msg == "request") | [.client, .method, .code, .duration] | @tsv'
cert:alice  /mottainai.pawaanpu.v1.control.WorkspaceService/CreateWorkspace     OK  521.865µs
cert:alice  /mottainai.pawaanpu.v1.data.ArchiveTransferService/UploadArchive    OK  3.348762ms
cert:alice  /mottainai.pawaanpu.v1.control.ExecutionService/Start               OK  6.719726ms
cert:alice  /mottainai.pawaanpu.v1.control.WorkspaceService/DestroyWorkspace    OK  332.657µs
```

### Limits

- The node keeps the last 2000 lines in memory. They are lost when the daemon restarts, so this command can't explain why a daemon stopped earlier.
- It works with or without `logging.file`, and a rotation doesn't change what it shows.
- It doesn't contain the audit log or the output of the commands.

To keep the log after a restart, write it in a file: see [Logs and rotation](logs.md).

## Choose the system of the workspace

If the node allows you to choose an [isolation profile](isolation.md#let-clients-choose), request it when you create the workspace. The profile can have its own network, limits, system and architecture:

```console
$> pawaanpuctl workspace create --isolation debian-arm64
$> pawaanpuctl run --workspace-from ./sources --isolation debian-arm64 -- make
$> pawaanpuctl shell --isolation debian-arm64
```

`pawaanpuctl workspace list` shows the profile, the network and the architecture in use. The profile of an existing workspace can't change.

`pawaanpuctl isolation list` shows the profiles that you can use. One in the state `drain` doesn't accept new workspaces. Administrators can also [change them](isolation.md#change-the-profiles-without-a-restart).

## Open a shell

```console
$> pawaanpuctl shell          # Temporary workspace
$> pawaanpuctl shell $ws      # Existing workspace
```

Press `Ctrl-]` to leave the shell running and return to it with `pawaanpuctl attach`. The shell doesn't use SSH. It follows the same identity, policy and audit rules as other operations.

## Pass secrets

```console
$> pawaanpuctl run --secret-env DEPLOY_TOKEN=./token $ws -- ./deploy.sh
$> pawaanpuctl run --secret-file id_ed25519=./key $ws -- sh -c 'ssh -i "$PAWAANPU_SECRETS_DIR/id_ed25519" host.example.org'
```

The values come from local files, so they don't appear in the arguments. The runtime keeps them in memory and exposes them only to the executions that reference them. A command that receives a secret can still print it. See [Secrets](secrets.md) for their duration and limits.

## Command reference

| Command | Use |
| --- | --- |
| `workspace create`, `list`, `files`, `usage`, `remove` | Manage workspaces |
| `upload`, `fetch`, `transfers` | Copy files and directories, list transfers |
| `run`, `shell`, `attach` | Start commands and use terminals |
| `ps`, `logs`, `wait`, `cancel` | Follow and stop executions |
| `tui` | [Browse everything](tui.md) from an interactive terminal |
| `secret inject`, `list`, `revoke` | Manage secrets. The values are never returned. `inject --workspace` [binds one to a workspace](secrets.md#bind-a-secret-to-a-workspace), and `--replace` updates it. |
| `health`, `info`, `metrics`, `events` | Inspect the runtime |
| `runtime-logs` | [Read the daemon log](#read-the-daemon-log-with-runtime-logs) as an administrator |
| `guest flavors`, `create`, `renew`, `share`, `unshare`, `destroy` | [Create machines on a host](getting-started/vm-flavors.md) and remove them. `unshare` [waits until the machine confirms](getting-started/vm-flavors.md#if-the-machine-doesnt-confirm), up to `--wait`. With `create --persistent`, [they stay](getting-started/persistent-vms.md). |
| `guest list`, `start`, `stop`, `reboot`, `pause`, `resume` | [Control the machines of a host](remote.md#start-and-stop-the-guests) with `pawaanpu-hostd` |
| `guest drain`, `undrain` | [Reboot or maintain a machine](getting-started/persistent-vms.md#5-reboot-without-breaking-the-tasks) without interrupting the work |
| `guest events` | [Follow what happens](getting-started/persistent-vms.md#8-follow-what-happens) to the machines |
| `profile create`, `list`, `remove` | [Save the connections](profiles.md) |
| `remote add`, `list`, `remove` | [Servers of the images](getting-started/image-remotes.md) |
| `image list`, `show`, `flavor` | [Find an image for the virtual machines](getting-started/image-remotes.md#2-choose-the-image) and write its flavor |
| `pki ca`, `server`, `client` | Create certificates |
| `pki renew` | [Extend certificates](lifetimes.md#renew-a-certificate), with the same key and names |

Use `--json` for machine-readable output where available, and `pawaanpuctl <command> --help` for all the options.
