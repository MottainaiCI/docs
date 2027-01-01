---
title: "Workspace isolation"
---

By default, every command on a node runs as the same user and sees the same files, processes and network. An isolation profile gives each workspace its own view of the machine, for AI agents and for clients that shouldn't reach each other.

| Resource | Inside an isolated workspace |
| --- | --- |
| Files | The workspace is `/workspace`, with a private `/tmp` and home. System directories such as `/usr` and `/etc` are read-only. Other workspaces, the daemon state, its configuration and its sockets don't exist. |
| User | A different UID for each workspace, without capabilities. `sudo` and setuid programs don't gain privileges. |
| Processes | Only those of the same command. When it ends, everything it started ends too. |
| Network | None, a filtering proxy, a network that you prepare, or that of the host. |
| System calls | Mounts, new namespaces, kernel modules, BPF, io_uring and vsock are refused. |
| Resources | Optional limits on memory, CPU and processes for the whole workspace. |

{{< modules "Choose how much to separate" >}}
columns: 4
nodes:
  - {id: a, title: Default, detail: ["System, user and network", of the node], at: [1, 1]}
  - {id: b, title: Isolation profile, detail: ["Own files, user,", processes and network], at: [2, 1], main: true}
  - {id: c, title: Profile with rootfs, detail: ["Own system too, even of", another architecture], at: [3, 1]}
  - {id: d, title: Virtual machine, detail: [Own kernel], at: [4, 1]}
edges:
  - {from: a, to: b}
  - {from: b, to: c}
  - {from: c, to: d}
{{< /modules >}}

Isolation is off until you assign a profile. To administer the node itself, [give `sudo` to the user of the commands](getting-started/host-packages.md). You can [administer the node and isolate the others](getting-started/host-packages.md#5-administer-and-isolate-on-the-same-node) together. If the node can't apply the profile, it refuses to run the command.

## Define the profiles

```yaml
execution:
  # Required by the limits of the profile ai. This path is for OpenRC, with systemd:
  # /sys/fs/cgroup/system.slice/mottainai-pawaanpu.service/executions
  cgroup_parent: /sys/fs/cgroup/mottainai-pawaanpu

isolation_profiles:
  closed:
    mode: workspace
    network: none
  build:
    mode: workspace
    network: proxy
    proxy:
      allow: [proxy.golang.org, sum.golang.org, "*.debian.org"]
      allow_private: ["registry.lan:5000"]
  ai:
    mode: workspace
    network: "netns:ai"
    read_only: [/srv/toolchain]
    writable: [/var/cache/ccache]
    limits: {memory: 4GiB, cpu_millis: 2000, pids: 256}
```

> **`limits` needs `execution.cgroup_parent`.** It's empty by default, and without it the daemon refuses this configuration. The path depends on the init system: see [Turn on the limits](#turn-on-the-limits).

The profile `ai` also needs its network and its two directories on the node. For a first test:

```console
$> sudo ip netns add ai
$> sudo install -d /srv/toolchain
$> sudo install -d -m 1777 /var/cache/ccache
```

This namespace has no connection yet: the commands can't reach anything until you add one.

### The three profiles of the example

`closed`, `build` and `ai` are names chosen for this example, without a special meaning for the daemon: only their options count. In all three the commands run as a user without privileges, see the system of the node read-only and write in their own workspace.

| | `closed` | `build` | `ai` |
| --- | --- | --- | --- |
| Purpose | Run code that needs nothing from outside: tests, checks, conversions | Compile projects that download their dependencies | Work of an AI client, with its own tools and a limit on the resources |
| Network | None. Only the commands of the same workspace talk to each other. | Only HTTP and HTTPS, through the proxy: the Go modules, the sites of Debian and the internal registry `registry.lan`, only on the port 5000 | What you permit in the network namespace `ai`, that you must prepare |
| Additional paths of the node | None | None | `/srv/toolchain` to read, `/var/cache/ccache` also to write |
| Limits | None | None | 4 GiB of memory, 2 CPUs and 256 processes for each workspace |
| Pros | The safest: data can't leave through the network | A short list, and the refused sites are in the log | Any protocol, and a command can't use all the resources of the node |
| Cons | The dependencies must be in the workspace or on the node | A permitted site can also receive data | The filter is in your firewall rules. The cache is shared: a workspace can damage it for the others with the same profile. |

- **`build` can't install packages**, also if it reaches the sites of Debian: its user isn't `root`. For this, [add a rootfs](#use-another-system).
- **`ai` doesn't work until you create the namespace.** To limit an AI client by the names of the sites, use `network: proxy` as in `build`.
- **To define a profile isn't enough:** nobody uses it until you [assign it](#assign-a-profile).

[Where commands run](security/execution.md) compares the isolation and its networks with the other solutions.

### The options

| Option | Meaning |
| --- | --- |
| `mode` | `workspace` (default) applies the full isolation. `none` applies only the limits, and requires them. |
| `network` | See [Choose the network](#choose-the-network). Default: `none`. |
| `read_only`, `writable` | More paths of the node to show at the same position. Everyone who uses the profile shares the writable ones, and the permissions of the files still apply. |
| `limits` | Total for the commands of a workspace. Requires cgroups v2 and [`execution.cgroup_parent`](#turn-on-the-limits). |
| `rootfs`, `root`, `arch` | Another system for the commands. See [Use another system](#use-another-system). |

You can also write one file for each profile, `/etc/mottainai-pawaanpu/profiles/<name>.yml`, with the same options at the first level. A file replaces the profile with the same name in `config.yml`. `isolation_profiles_dir` changes the directory.

## Assign a profile

The node chooses the profile from the listener and the identity of the client. A client can read the profile of its workspace but can't change it. It can choose another profile only if you [allow it](#let-clients-choose).

```yaml
listeners:
  - name: gateway
    transport: tcp
    ports: {control: 9443, data: 9444, events: 9445}
    access:
      allowed: ["delegated:*"]
      delegated_policy: build
      delegated_isolation: closed
      identities:
        - name: "delegated:oidc:8f3a52c1-6d0e-4b7a-9f21-3c5de8a47b90"
          policy: build
          isolation: ai
```

The first value defined wins:

1. `isolation` of the client in `access.identities`;
2. `access.delegated_isolation`, for users who arrive through the gateway or the remote MCP server;
3. `access.isolation`, for everyone else on the listener.

`delegated:oidc:8f3a…` is one user of the gateway, signed in with OIDC. Different users can therefore share a listener and still have different profiles. Use separate listeners when they also need different addresses, CAs or firewall rules. [Choose who connects](getting-started/_index.md#choose-who-connects) lists the name of each kind of client. [Give each user of the gateway its own isolation](getting-started/delegated-isolation.md) is a complete example, with the attempts to go around the rules.

{{< flow "From the client to its network" >}}
- title: Identity
  detail: The listener authenticates the client, for example as delegated:oidc:8f3a….
- title: Profile
  detail: The access rules select the profile, here ai.
- title: Workspace
  detail: The profile is saved with the new workspace and receives a UID.
- title: Network
  detail: Every command of that workspace runs in the ai network.
{{< /flow >}}

A workspace keeps the settings it was created with, even after a change to the configuration or when it's used from another listener. Create a new workspace to apply a new profile. If a client now requires a profile that an old workspace doesn't have, the node refuses to run commands in it.

The administrator can see the mapping at any time:

```console
$> sudo pawaanpuctl workspace list
ID                       NAME         OWNER                                                ISOLATION              CREATED
ws-0b8157a4bfc89ef10ce5  local-build  uid:1001                                             -                      2026-12-29 17:20:27
ws-c8686469cc5d242ac0b5               delegated:oidc:8f3a52c1-6d0e-4b7a-9f21-3c5de8a47b90  ai (network netns:ai)  2026-12-29 17:20:28
ws-da206a3df1bd350d2386               delegated:token:ci                                   closed (network none)  2026-12-29 17:20:27
```

The audit log and the `workspace.created` event contain the same information.

## Change the profiles without a restart

With `isolation_management: true`, administrators can modify, create and remove the profiles while the node works. [Update a rootfs while the node works](getting-started/update-profiles.md) is a complete example.

| Command | What it does |
| --- | --- |
| `isolation list`, `isolation show <profile>` | Shows the profiles, their state and who uses them. A normal user sees only those it can use. |
| `isolation update <profile>` | Changes the options, or the system with `--rootfs <tar>`. |
| `isolation revisions <profile>` | Shows the uploaded systems that are available. |
| `isolation rollback <profile>` | [Returns to a previous system](getting-started/update-profiles.md#4-return-to-the-previous-system), or to the one chosen with `--to`. |
| `isolation create <profile>` | Creates a profile, also as a copy with `--from`. |
| `isolation drain <profile>` | Refuses the new workspaces. With `--clean`, also removes the existing ones when they're idle. |
| `isolation undrain <profile>` | Accepts them again and stops a cleaning or a removal. |
| `isolation remove <profile>` | Removes a profile without workspaces. With `--clean`, waits for them and removes them. |
| `isolation reload` | Applies the files edited by hand. |

{{< modules "Where a profile is written" >}}
columns: 3
nodes:
  - {id: conf, title: config.yml, detail: [Written only by you, Applied with a restart], at: [1, 2]}
  - {id: ctl, title: pawaanpuctl isolation, detail: [Applied immediately], at: [3, 1]}
  - {id: dir, title: "profiles/<name>.yml", detail: ["Prevails on config.yml"], at: [3, 2], main: true}
  - {id: ws, title: New workspaces, detail: [Keep what they receive], at: [2, 3]}
edges:
  - {from: conf, to: ws}
  - {from: ctl, to: dir}
  - {from: dir, to: ws}
{{< /modules >}}

- **Existing workspaces don't change.** They keep their settings and their rootfs.
- **Profiles of `config.yml`** can be modified but not removed. To return to the original definition, delete the file and run `isolation reload`.
- **A drain survives a restart**, like a cleaning or a removal in progress.
- **Uploaded systems** are in `<agent.state_dir>/rootfs`. For each profile the daemon keeps the one in use and the last `isolation_revisions`, by default 2. It deletes the others when no workspace uses them. A directory that you prepared, such as `/srv/rootfs/debian`, isn't a revision and the daemon never touches it.

### Who can change a profile

An administrator without a policy can do everything. Other clients need a policy that names the permissions, because `*` doesn't include them:

```yaml
policies:
  images:
    allow: [isolation.read, isolation.rootfs]
```

| Permission | Allows |
| --- | --- |
| `isolation.read` | See the profiles that the client can use. Included in `*`. |
| `isolation.rootfs` | Replace the system of an existing profile, or return to a previous one |
| `isolation.write` | Change the options and the number of revisions, create, remove and reload |
| `isolation.drain` | Drain, undrain and `--clean` |

This client, for example the job that builds the images, can publish a new rootfs and nothing else.

Some changes are never possible from the API:

- `isolation` and `isolation_allowed`, that decide who uses a profile, need `config.yml` and a restart.
- `network: host`, `netns:<name>`, `allow_private`, `read_only`, `writable` and `mode: none` open the node to the commands. Write them in the file. A profile that has them can't be copied.
- The clients of a listener with a `namespace` can't manage the profiles, also as administrators.

## Use another system

By default, commands see the system directories of the node, read-only. Set `rootfs` to give them another system that they can modify, for example to [install packages](getting-started/install-packages.md):

```yaml
isolation_profiles:
  debian:
    network: proxy
    proxy: {allow: ["*.debian.org"]}
    rootfs: /srv/rootfs/debian
    root: true
```

| Option | Meaning |
| --- | --- |
| `rootfs` | Directory with the system. All workspaces share it and none modifies it. |
| `root` | Runs the commands as the root user of the rootfs. Default: `false`, a normal user. |
| `arch` | Expected architecture: `amd64`, `386`, `arm64`, `arm`, `riscv64` or `ppc64le`. Default: detected from the rootfs. |

Each workspace stores its own changes. They remain for the next commands and after a restart of the daemon, and disappear with the workspace. All other protections stay the same: `root` can install packages and change owners inside the workspace, but on the node it's a user without privileges.

[How a rootfs works](rootfs.md) explains the layers and the commands to inspect them.

Create the directory with the tools of your distribution, for example `debootstrap`, or extract a rootfs archive as root. Don't put secrets in it, and change it only when no workspace uses it. To replace the system while the node works, [upload an archive](#change-the-profiles-without-a-restart) instead.

### Another architecture

If the rootfs is for another architecture, the daemon runs its programs with QEMU. Install the static user-mode binary on the node, such as `qemu-aarch64` or `qemu-aarch64-static`. You don't need to register it: each command has its own registration, and the node is unchanged.

The daemon refuses to create the workspace if `arch` differs from the rootfs or QEMU is missing. `pawaanpuctl workspace list` shows the architecture in use:

```console
ID                       NAME  OWNER  ISOLATION                  CREATED
ws-776e22456340ddf9547d        uid:0  sys (network none, amd64)  2026-12-29 18:41:19
ws-d58bf2f9b068d30d2dd7        uid:0  arm (network none, arm64)  2026-12-29 18:41:20
```

Emulated programs are much slower, and some don't work. For a full system of another architecture, use a [virtual machine](virtual-machines.md). [Build for another architecture](getting-started/another-architecture.md) has a complete example.

### Let clients choose

List the other profiles that a client can request in `isolation_allowed`, on the listener or on an identity. The list of an identity replaces that of the listener:

```yaml
transports:
  vsock:
    access:
      isolation: closed
      isolation_allowed: [debian, debian-arm64]
```

```console
$> pawaanpuctl workspace create --isolation debian-arm64
$> pawaanpuctl run --workspace-from . --isolation debian -- make test
```

In `identities`, the absence of the option and an empty list are different:

| `isolation_allowed` of an identity | Other profiles that the client can request |
| --- | --- |
| Absent | Those of the listener |
| `[]` | None: only its own profile |
| `[debian]` | Only `debian`, also if the listener has others |

```yaml
      identities:
        - {name: bob, isolation: closed, isolation_allowed: []}
```

Without `--isolation`, the workspace gets the profile assigned to the client. A request for any other profile is refused. The gateway and the MCP server accept the same `isolation` field, and in a Mottainai task it's the `isolation` field. [Let an AI client use several isolation profiles](getting-started/ai-client/profiles.md) has a complete example, also for ARM64.

## Choose the network

| Value | What commands can reach |
| --- | --- |
| `none` | Only a private loopback. Commands of the same workspace can talk to each other. |
| `proxy` | Only the hosts in the `proxy` section, through an HTTP proxy inside the workspace. |
| `netns:<name>` | Whatever you allow in a network namespace that you prepare. |
| `host` | Everything the node can reach, including services on its loopback. |

### Proxy

The daemon sets `HTTP_PROXY` and `HTTPS_PROXY`. No other route exists, so programs that ignore these variables have no network. Entries are `host[:port]` or `*.domain[:port]`. Without a port, 80 and 443 are allowed.

The proxy checks the address after resolving the name. Hosts in `allow` must have a public address. Use `allow_private` for hosts on your internal network. Loopback and link-local addresses, which include cloud metadata services, are always refused. For HTTPS, the proxy sees the host name and not the content.

If the node reaches the internet only through another proxy, see [A node behind a company proxy](company-proxy.md).

[How the network proxy works](proxy.md) explains the checks, the programs that need an option, how to find what was refused and when to prefer NAT.

### A network that you prepare

Use a named network namespace when you need your own routes, VPN or firewall rules. Pawaanpu enters it but never creates or changes it.

[Give the workspaces a network with NAT](getting-started/network-nat.md) has the script and the rules for the common cases: Internet without the internal network, only one internal service, workspaces that talk to each other, a service published on a port of the node, and a WireGuard VPN.

If `/etc/netns/<name>/resolv.conf` exists, the commands use it for the DNS. Filter also the traffic to the node itself: its services are reachable on the address that it has in that network.

Namespaces disappear at a restart, so create them from a service that starts before the daemon. While the namespace is missing, commands are refused. All the workspaces that use the same name share the network and can connect to each other. Define one profile for each group that must stay separate.

## Turn on the limits

The kernel applies the limits with *cgroups*: directories under `/sys/fs/cgroup`, each with a group of processes and its maximum of memory, CPU and processes. `execution.cgroup_parent` is the directory where the daemon creates one group for each workspace and, inside it, one for each command.

**It's empty by default: no cgroup is used, and nothing limits the commands.** The rest of the isolation (files, user, network) works also without it.

| Init system | Group of the daemon | `cgroup_parent` |
| --- | --- | --- |
| systemd, 254 or later | `system.slice/mottainai-pawaanpu.service/daemon` | `/sys/fs/cgroup/system.slice/mottainai-pawaanpu.service/executions` |
| OpenRC | `openrc.mottainai-pawaanpu` | `/sys/fs/cgroup/mottainai-pawaanpu` |

In both cases the commands are **beside** the daemon, not inside its group: the kernel doesn't let a group that contains processes divide its memory among other groups. The daemon creates the directory and turns on the controllers.

First check that the node has cgroups v2, with `cpu`, `memory` and `pids` in the list:

```console
$> stat -fc %T /sys/fs/cgroup
cgroup2fs
$> cat /sys/fs/cgroup/cgroup.controllers
cpuset cpu io memory hugetlb pids rdma misc
```

### With systemd

```yaml
execution:
  cgroup_parent: /sys/fs/cgroup/system.slice/mottainai-pawaanpu.service/executions
```

The service of the project already has the two necessary options, `Delegate=yes` and `DelegateSubgroup=daemon`: systemd leaves that part of the tree to Pawaanpu, and puts the daemon in the group `daemon`. If you wrote your own service, add them. If its name isn't `mottainai-pawaanpu`, change the path too.

```console
$> mottainai-pawaanpu print > /dev/null && sudo systemctl restart mottainai-pawaanpu
$> cat /proc/$(pgrep -fo 'mottainai-pawaanpu daemon')/cgroup
0::/system.slice/mottainai-pawaanpu.service/daemon
```

### With OpenRC

```yaml
execution:
  cgroup_parent: /sys/fs/cgroup/mottainai-pawaanpu
```

OpenRC puts the daemon in `openrc.mottainai-pawaanpu`, so this directory is outside, at the first level. The init script needs no change. `rc_cgroup_mode` in `/etc/rc.conf` must be `unified`, the default: with `hybrid` and `legacy` the limits don't work.

```console
$> mottainai-pawaanpu print > /dev/null && sudo rc-service mottainai-pawaanpu restart
$> cat /proc/$(pgrep -fo 'mottainai-pawaanpu daemon')/cgroup
0::/openrc.mottainai-pawaanpu
```

### See the limits at work

While a command with the profile `ai` runs, read its group on the node. This is with OpenRC, the files are the same with systemd:

```console
$> cd /sys/fs/cgroup/mottainai-pawaanpu
$> grep . ws-*/memory.max ws-*/cpu.max ws-*/pids.max
ws-fa492c34e412cdfbf1d4/memory.max:4294967296
ws-fa492c34e412cdfbf1d4/cpu.max:200000 100000
ws-fa492c34e412cdfbf1d4/pids.max:256
```

They are 4 GiB, 200 ms of CPU every 100 ms (2 CPUs) and 256 processes. To see what happens beyond a limit, use a small profile, that the client [must be allowed to choose](#let-clients-choose):

```yaml
isolation_profiles:
  small:
    network: none
    limits: {memory: 128MiB, cpu_millis: 500, pids: 40}
```

A command that uses too much memory is killed, without a message. The exit code is 137:

```console
$> pawaanpuctl run --workspace-from ./hello --isolation small -- sh -c 'a=x; while :; do a=$a$a; done'
$> echo $?
137
```

With too many processes, the command can't start others. The text depends on the shell:

```console
$> pawaanpuctl run --workspace-from ./hello --isolation small -- sh -c 'for i in $(seq 60); do sleep 2 & done; wait'
sh: fork: retry: Resource temporarily unavailable
```

In both cases the event `execution.resource_limit` says which resource ended.

With `cgroup_parent`, the processes that a command leaves in the background are also terminated when it ends, even if started with `setsid`. This applies to all the workspaces, also those without a profile. To restart the daemon itself from a command, use a service or a timer of the node.

### If the limits don't work

**A profile has `limits`, but `cgroup_parent` is empty.** The configuration is refused:

```console
$> mottainai-pawaanpu print
Error: isolation_profiles.ai.limits: execution.cgroup_parent is mandatory
```

The daemon doesn't start. OpenRC says it immediately:

```console
$> sudo rc-service mottainai-pawaanpu restart
 * Stopping mottainai-pawaanpu ... [ ok ]
Error: isolation_profiles.ai.limits: execution.cgroup_parent is mandatory
 * ERROR: mottainai-pawaanpu failed to start
```

With systemd **`restart` reports no error**, and the reason is only in the log:

```console
$> sudo systemctl restart mottainai-pawaanpu
$> journalctl -u mottainai-pawaanpu -n 3 -o cat
Error: isolation_profiles.ai.limits: execution.cgroup_parent is mandatory
mottainai-pawaanpu.service: Main process exited, code=exited, status=1/FAILURE
mottainai-pawaanpu.service: Failed with result 'exit-code'.
```

For this reason run `mottainai-pawaanpu print` before each restart.

**`execution.memory_limit`, `cpu_limit_millis` or `pids_limit` are set, but `cgroup_parent` is empty.** They are the limits of each single command. Here `print` finds no error and the daemon starts, but it refuses every command:

```console
$> pawaanpuctl run --workspace-from ./hello -- true
ERROR: the limits require execution.cgroup_parent
```

**`cgroup_parent` is inside the group of the daemon**, for example `/sys/fs/cgroup/openrc.mottainai-pawaanpu/executions`. The daemon starts, but every command fails, with or without limits:

```console
$> pawaanpuctl run --workspace-from ./hello --isolation small -- true
ERROR: limit memory.max not available: open /sys/fs/cgroup/openrc.mottainai-pawaanpu/executions/ws-6cc06d43f75c59491038/memory.max: permission denied
$> pawaanpuctl run --workspace-from ./hello -- true
ERROR: error on start the command: fork/exec /bin/true: operation not supported
```

Use the path of the table.

## Requirements

- The daemon runs as root on Linux, on `amd64` or `arm64`. [Without root](security/execution.md#daemon-without-root) the commands have the user of the daemon.
- Limits require cgroups v2 with the `memory`, `cpu` and `pids` controllers, and [`execution.cgroup_parent`](#turn-on-the-limits).
- Each workspace uses a UID from `execution.isolation_uid_start`, by default 65,536 IDs from 1,900,000,000. Make sure that no account or `/etc/subuid` entry uses them.
- A profile with a `rootfs` requires Linux 5.19 or later, and 6.7 or later for another architecture. Each of its workspaces uses 65,536 more IDs, after the previous range. `execution.isolation_rootfs_max` sets the maximum number of these workspaces, by default 1,024.
- With a `rootfs`, `agent.state_dir` can't be on an overlay filesystem, such as the root of a Docker container. Use a volume.
- The filesystem of the rootfs must support ID-mapped mounts, such as ext4, XFS, Btrfs, or tmpfs from Linux 6.3. In a container, it must be mounted by the container itself.
- In a container, the range must exist in its user namespace and the container must be allowed to create mounts and namespaces. [A node in an Incus container](getting-started/incus-container.md) is a complete example.

`pawaanpuctl info` lists the `isolation` feature when the node supports it. Otherwise the log of the daemon explains why.

## Limits

- The kernel is shared. For hostile code, use a dedicated [virtual machine](virtual-machines.md) and add isolation inside it.
- Commands that need root, such as package installation, work only with a `rootfs` and `root: true`. Docker doesn't work in an isolated workspace.
- On `amd64`, 32-bit programs are terminated, except with a `386` rootfs.
- Files readable by everyone in `/usr`, `/etc` and `/opt` remain readable. Don't keep secrets there.
- The disk space used by commands, including the changes to a rootfs, isn't limited.
- The `pids` limit of a single execution doesn't count up to 16 threads that the isolation uses.
- A transfer or a file operation is performed by the daemon, not inside the isolation. The files belong to the UID of the workspace.
