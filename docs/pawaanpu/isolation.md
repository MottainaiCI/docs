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

Isolation is off until you assign a profile. If the node can't apply the profile, it refuses to run the command.

## Define the profiles

```yaml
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

| Option | Meaning |
| --- | --- |
| `mode` | `workspace` (default) applies the full isolation. `none` applies only the limits. |
| `network` | See [Choose the network](#choose-the-network). Default: `none`. |
| `read_only`, `writable` | More paths of the node to show at the same position. Everyone who uses the profile shares the writable ones, and the permissions of the files still apply. |
| `limits` | Total for the commands of a workspace. Requires cgroups v2 and `execution.cgroup_parent`. |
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

`delegated:oidc:8f3a…` is one user of the gateway, signed in with OIDC. Different users can therefore share a listener and still have different profiles. Use separate listeners when they also need different addresses, CAs or firewall rules. [Choose who connects](getting-started/_index.md#choose-who-connects) lists the name of each kind of client.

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

Without `--isolation`, the workspace gets the profile assigned to the client. A request for any other profile is refused. The gateway and the MCP server accept the same `isolation` field, and in a Mottainai task it's the `image` field. [Let an AI client use several isolation profiles](getting-started/ai-client/profiles.md) has a complete example, also for ARM64.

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

## Requirements

- The daemon runs as root on Linux, on `amd64` or `arm64`.
- Limits require cgroups v2 with the `memory`, `cpu` and `pids` controllers.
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
