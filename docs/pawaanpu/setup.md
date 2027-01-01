---
title: "Install a runtime"
---

For a complete example with its output, follow [Your first node](getting-started/first-node.md). To install several nodes with one command, use [lxd-compose or ssh-compose](getting-started/compose.md).

## Install the programs

Each program has its own package and its own binary, with the same name. Install only those that a machine needs:

| Program and package | Install it on |
| --- | --- |
| `dev-util/mottainai-pawaanpu` | Every node: the daemon that runs the commands |
| `dev-util/pawaanpuctl` | Every machine from which you use a node, and where you create certificates |
| `dev-util/pawaanpu-mcp` | The computer of an [AI client](mcp.md), or a shared MCP server |
| `dev-util/pawaanpu-gateway` | The machine of the [REST gateway](gateway.md) |
| `dev-util/pawaanpu-events` | The machine that [forwards the events](events.md) |
| `dev-util/pawaanpu-relay`, `dev-util/pawaanpu-hostd`, `dev-util/pawaanpu-tunnel` | The machines of a [remote connection](remote.md) |

### With Anise

On Macaroni OS, enable the [Mottainai package repository](../setup/_index.md#install-with-anise), then install the packages. For a node:

```console
$> sudo anise repo update
$> sudo anise install dev-util/mottainai-pawaanpu dev-util/pawaanpuctl
```

### With the binaries

Each release contains a binary for every program, called `<program>-<version>-linux-<architecture>`, and a file with the checksums. The binaries have no dependencies. Copy them to `/usr/bin` without the version and architecture in the name:

```console
$> sudo install -m 0755 pawaanpuctl-<version>-linux-amd64 /usr/bin/pawaanpuctl
```

For the daemon, also copy the service for your init system from `contrib` in the Pawaanpu repository.

### From source

With Go 1.26 or newer, in the Pawaanpu repository:

```console
$> make build
$> sudo make install install-systemd     # or install-openrc
```

`make` without arguments builds all the programs. [Build from source](build.md) explains the requirements, the target of each program, the optional programs and other architectures.

### Create the user of the commands

The `mottainai-pawaanpu` user runs the commands sent by the clients. Create it if it doesn't exist:

```console
$> id mottainai-pawaanpu 2> /dev/null || sudo useradd --system --shell /sbin/nologin mottainai-pawaanpu
```

## Create the certificates

vsock and TCP use mutual TLS. The common name of a client certificate is the identity of the client.

```console
$> pawaanpuctl pki -d pki ca
$> pawaanpuctl pki -d pki server server build1.example.org 192.0.2.10
$> pawaanpuctl pki -d pki client alice
```

Copy `ca.crt`, `server.crt` and `server.key` to `/etc/mottainai-pawaanpu/tls` on the machine of the runtime. Keep `ca.key` off that machine: whoever holds it can create a client.

A certificate lasts a year. The daemon writes a warning 30 days before the end: [renew it](lifetimes.md#renew-a-certificate) with `pki renew`.

## Configure the daemon

The daemon reads `/etc/mottainai-pawaanpu/config.yml`. Without a file it uses the default values, with vsock and the Unix sockets enabled and TCP disabled. `make install` writes a sample with every option to `config.yml.example`.

```yaml
agent:
  name: build1
transports:
  vsock:
    enabled: false
  tcp:
    enabled: true
    bind_address: 192.0.2.10
    access:
      allowed: [alice, ci]
execution:
  user: mottainai-pawaanpu
```

| Section | Purpose |
| --- | --- |
| `agent` | Name, state and runtime directories, behavior after a listener failure. |
| `transports`, `listeners` | Addresses, TLS profile and access rules. See [Access and listeners](access.md). |
| `tls_profiles` | Certificate, key and client CA of the listeners. |
| `policies` | Named sets of permitted operations. |
| `isolation_profiles` | Files, network and limits available to the commands of a workspace. See [Workspace isolation](isolation.md). |
| `isolation_profiles_dir`, `isolation_management` | One file for each profile, and the permission to [change them without a restart](isolation.md#change-the-profiles-without-a-restart). |
| `isolation_revisions` | Previous rootfs to keep for each profile, to [return to them](getting-started/update-profiles.md#4-return-to-the-previous-system). Default 2. |
| `isolation_proxy` | The [company proxy](company-proxy.md) that the node uses for the profiles with `network: proxy`. |
| `planes`, `transfers` | Concurrency, bandwidth and size limits. |
| `execution` | User, IDs for the isolated workspaces, search path, grace period and resource limits of the commands. |
| `secrets` | Duration, size and number of the [secrets](secrets.md#how-long-it-lasts). |
| `hooks` | [Scripts at start and stop](#run-scripts-at-start-and-stop). |
| `metrics`, `tracing`, `logging` | Prometheus metrics, OTLP traces, daemon log and audit log. |

Environment variables override the file. Use the prefix `MOTTAINAI_PAWAANPU_` and two underscores between levels, for example `MOTTAINAI_PAWAANPU_AGENT__NAME`.

Check the result, then start the service:

```console
$> mottainai-pawaanpu print
$> sudo systemctl enable --now mottainai-pawaanpu     # or, with OpenRC:
$> sudo rc-update add mottainai-pawaanpu default && sudo rc-service mottainai-pawaanpu start
```

### Run scripts at start and stop

The daemon can run your scripts, for example to [create the networks of the workspaces](getting-started/network-nat.md#5-create-the-networks-at-boot) or to mount a rootfs:

```yaml
hooks:
  timeout: 1m
  start:
    - path: /usr/local/sbin/pawaanpu-net
    - path: /usr/local/sbin/prepare-cache
      timeout: 5m
      on_error: continue
  stop:
    - path: /usr/local/sbin/pawaanpu-net
```

{{< flow "When they run" >}}
- title: Check
  detail: The daemon reads the configuration and verifies the scripts.
- title: Start
  detail: It runs the start scripts, one at a time.
- title: Work
  detail: It reads the profiles, opens the listeners and accepts clients.
- title: Stop
  detail: It ends the executions, closes the listeners and runs the stop scripts.
{{< /flow >}}

| Option | Meaning |
| --- | --- |
| `path` | Absolute path of an executable file, without arguments. The owner must be root or the user of the daemon, and nobody else can have the permission to modify it. |
| `timeout` | After this time the script and its processes are killed. The general value applies to the scripts without their own. |
| `on_error` | Only for `start`. `fail`, the default, prevents the start of the daemon. `continue` writes the error in the log and goes on. |

The first argument is `start` or `stop`. The script also receives these variables:

| Variable | Content |
| --- | --- |
| `PAWAANPU_ACTION` | `start` or `stop` |
| `PAWAANPU_CONFIG` | Configuration file of the daemon that runs the script. Empty if there's no file. |
| `PAWAANPU_STATE_DIR`, `PAWAANPU_RUNTIME_DIR` | The directories of `agent` |
| `PAWAANPU_NETWORKS` | Names of the [networks](isolation.md#a-network-that-you-prepare) used by the profiles, separated by spaces, such as `ai build` |

`PAWAANPU_CONFIG` lets several daemons, each with its own file, share one script. The other variables of the daemon aren't passed, because they can contain its options.

- **`start` runs again after a crash**, so a script must work also when its work is already done.
- **`stop` doesn't run after `kill -9`** or if a start script failed. Its errors don't prevent the daemon from stopping. systemd and OpenRC wait 60 seconds for the whole stop, including the end of the executions: keep these scripts short.
- **Processes left in the background aren't managed.** Give a DNS server, for example, its own service.
- **`agent.state_dir` is already in use** when the scripts run: don't mount a filesystem on it.
- **The output goes to the log of the daemon**, up to 4 KiB for each script.

The hooks are only in the configuration file. No client can change or run them. `mottainai-pawaanpu print` verifies them without running them.

## Verify the runtime

```console
$> export PAWAANPU_ENDPOINT=tcp:build1.example.org PAWAANPU_CERT=pki/alice.crt \
  PAWAANPU_KEY=pki/alice.key PAWAANPU_CA=pki/ca.crt
$> pawaanpuctl health
$> pawaanpuctl run --workspace-from ./sources -- make
```

To save this connection and use more nodes, create a [profile](profiles.md).

## Install it in a virtual machine image

In an image used by several machines, don't install the certificates. Enable `pawaanpu-provision` instead, which receives them from the host at each boot. See [Prepare an image](virtual-machines.md#prepare-an-image).

## Monitor it

- Set `metrics.enabled: true` to expose Prometheus metrics on `127.0.0.1:9464`. Another address requires a TLS profile. See [the list](#metrics-for-prometheus).
- Set `tracing.endpoint` to send traces to an OTLP collector over gRPC.
- Set `logging.audit` to a file to record operations as JSON lines, with the client, listener and result.

None of them contains commands, paths or secret values.

### Metrics for Prometheus

They're at `http://127.0.0.1:9464/metrics`. The current values are read at each request of Prometheus, except the space of the workspaces.

| Metric | Labels | Meaning |
| --- | --- | --- |
| `pawaanpu_active_sessions`, `pawaanpu_workspaces` | – | Sessions open, and workspaces |
| `pawaanpu_active_executions`, `pawaanpu_active_terminals` | – | Commands running, and terminals attached |
| `pawaanpu_active_transfers`, `pawaanpu_active_event_subscribers` | – | Transfers in progress, and clients that follow events and logs |
| `pawaanpu_staging_bytes`, `pawaanpu_log_spool_bytes` | – | Disk used by the uploads in progress, and by the logs of the commands |
| `pawaanpu_workspace_disk_usage_bytes` | – | Disk used by all the workspaces, updated every 5 minutes |
| `pawaanpu_transfer_bytes_total` | `direction` | Bytes received and sent |
| `pawaanpu_control_request_duration_seconds` | `method`, `code` | Number and duration of the requests |
| `pawaanpu_execution_duration_seconds`, `pawaanpu_transfer_duration_seconds` | `state` | Number and duration of the commands and of the transfers, by result |
| `pawaanpu_event_delivery_delay_seconds` | – | Delay of the events |
| `pawaanpu_dropped_events_total` | – | Events lost by slow clients |
| `pawaanpu_authentication_failures_total` | `plane`, `transport`, `code` | Requests refused, for the credentials or for the permissions |
| `go_*`, `process_*` | – | Memory, CPU and open files of the daemon |

They describe the daemon, not the computer. For its CPU, disks and network use `node_exporter`.

### Rotate the logs

The daemons can write their logs in files and open them again on SIGHUP. See [Logs and rotation](logs.md) for the options and the logrotate files.
