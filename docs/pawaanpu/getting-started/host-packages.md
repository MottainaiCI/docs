---
title: "Install packages on the node"
linkTitle: "Install packages on the node"
---

Let a client administer the machine itself, for example install packages that remain for everybody. If only your builds need them, [install them in a workspace](install-packages.md) instead: the node doesn't change.

You need the [node](first-node.md) of the first guide. The commands are for Debian and Ubuntu. On another distribution, change the package manager.

Without an [isolation profile](../isolation.md), the commands already run on the real system of the node. The workspace is only their directory. What they lack are the permissions, because they run as the normal user of `execution.user`. There are two ways to give them:

| Choice | What runs as root |
| --- | --- |
| [`sudo`](#1-permit-sudo-to-the-user) | Only the commands that you start with `sudo`, and that its rules permit |
| [`allow_root`](#run-everything-as-root) | Everything |

**Who can install packages can become `root` on the node**, because a package can contain any program and run its scripts. A rule limited to `apt-get` prevents mistakes, but doesn't stop who wants more. Do this only for clients that you trust with the whole machine.

{{< modules "The same node, two clients" >}}
columns: 3
zones:
  - {title: Node, at: [2, 1, 3, 2]}
nodes:
  - {id: a, title: alice, detail: [Administers the node], at: [1, 1]}
  - {id: c, title: ci, detail: [Builds the projects], at: [1, 2]}
  - {id: h, title: System of the node, detail: ["User mottainai-pawaanpu,", with sudo], at: [2, 1], main: true}
  - {id: i, title: Isolated workspace, detail: ["Read-only system,", sudo refused], at: [2, 2]}
edges:
  - {from: a, to: h}
  - {from: c, to: i}
{{< /modules >}}

## 1. Permit sudo to the user

On the node, `/etc/mottainai-pawaanpu/config.yml` contains the user of the commands:

```yaml
execution:
  user: mottainai-pawaanpu
```

Permit it to run `apt-get` as root, without a password because nobody could write it:

```console
$> echo 'mottainai-pawaanpu ALL=(root) NOPASSWD: /usr/bin/apt-get' | \
     sudo tee /etc/sudoers.d/mottainai-pawaanpu
$> sudo chmod 440 /etc/sudoers.d/mottainai-pawaanpu
$> sudo visudo -cf /etc/sudoers.d/mottainai-pawaanpu
/etc/sudoers.d/mottainai-pawaanpu: parsed OK
```

Add more commands with a comma, always with their absolute path: `/usr/bin/apt-get, /usr/bin/systemctl`. To permit all of them, write `NOPASSWD: ALL`. The rule is active immediately, without a restart of the daemon.

## 2. Choose who can use it

The user is the same for all the clients of the daemon. Admit only the certificates that you need, and give an isolation profile to those that must not touch the node:

```yaml
isolation_profiles:
  closed: {mode: workspace, network: none}

transports:
  tcp:
    enabled: true
    access:
      allowed: [alice, ci]
      identities:
        - {name: ci, isolation: closed}
```

With an empty `allowed`, every certificate of your CA enters and can use `sudo`. The other listeners, such as `unix` and `vsock`, have their own `access`: [check them too](../access.md).

Restart the daemon to apply the configuration:

```console
$> mottainai-pawaanpu print
$> sudo systemctl restart mottainai-pawaanpu     # or rc-service mottainai-pawaanpu restart
```

## 3. Install a package

From the computer of `alice`:

```console
$> ws=$(pawaanpuctl workspace create admin)
$> pawaanpuctl run $ws -- sudo -n -l
User mottainai-pawaanpu may run the following commands on build1:
    (root) NOPASSWD: /usr/bin/apt-get
$> pawaanpuctl run $ws -- sudo apt-get update
$> pawaanpuctl run $ws -- sudo apt-get install -y hello
$> pawaanpuctl run $ws -- hello
Hello, world!
```

The package is on the node: it remains after the workspace and after a restart, and all the clients see it.

## 4. Verify the limits

`alice` is root only with `sudo`, and only for `apt-get`:

```console
$> pawaanpuctl run $ws -- apt-get install -y sl
E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)
E: Unable to acquire the dpkg frontend lock (/var/lib/dpkg/lock-frontend), are you root?
$> pawaanpuctl run $ws -- sudo -n cat /etc/shadow
sudo: I'm sorry mottainai-pawaanpu. I'm afraid I can't do that
```

`ci` uses the installed programs, but can't become root:

```console
$> pawaanpuctl run --workspace-from ./hello -- hello
Hello, world!
$> pawaanpuctl run --workspace-from ./hello -- sudo -n apt-get install -y sl
sudo: The "no new privileges" flag is set, which prevents sudo from running as root.
```

The text of the errors changes with the version of `sudo`.

## 5. Administer and isolate on the same node

The steps above separate `ci` from the files and from `sudo`, but don't limit its memory. This configuration is complete: `alice` administers the node, and **every other client is isolated and limited, also if you forget its name**.

| Client | Profile | System | Limits |
| --- | --- | --- | --- |
| `alice` | `node` | That of the node, with `sudo` | 1 GiB for each workspace, so a mistake doesn't block the node |
| Everyone else | `ai` | Isolated, without `sudo` | 256 MiB, one CPU, 64 processes |

```yaml
execution:
  user: mottainai-pawaanpu
  # With OpenRC: /sys/fs/cgroup/mottainai-pawaanpu
  cgroup_parent: /sys/fs/cgroup/system.slice/mottainai-pawaanpu.service/executions

isolation_profiles:
  node:
    mode: none
    limits: {memory: 1GiB}
  ai:
    mode: workspace
    network: none
    limits: {memory: 256MiB, cpu_millis: 1000, pids: 64}

transports:
  tcp:
    enabled: true
    access:
      allowed: [alice, bob]
      isolation: ai
      identities:
        - {name: alice, isolation: node}
```

- `isolation: ai` is the default of the listener. Only the names in `identities` have another profile.
- `mode: none` leaves the commands on the system of the node and applies only the limits. **It needs `limits`**: without them the daemon refuses the configuration, with `isolation_profiles.node: no limits defined`.
- [`cgroup_parent`](../isolation.md#turn-on-the-limits) depends on the init system.
- `alice` can use `sudo` with the rule of step 1. The commands below need more than `apt-get`: they were tested with `NOPASSWD: ALL`.
- The other listeners, such as `unix`, have their own `access`: repeat the rules there.

`alice` manages the services and the kernel modules of the node:

```console
$> pawaanpuctl run --workspace-from ./hello -- sh -c 'id -un; sudo id -un'
mottainai-pawaanpu
root
$> pawaanpuctl run --workspace-from ./hello -- sudo modprobe dummy
$> pawaanpuctl run --workspace-from ./hello -- sudo systemctl start my-service
$> pawaanpuctl run --workspace-from ./hello -- systemctl is-active my-service
active
```

The service continues after the command. A process started in the background doesn't, also with `setsid` and `sudo`: with `cgroup_parent` it ends with its command. **Start with `systemctl` or `rc-service` what must remain.**

`bob` can't do any of this, and can't choose the other profile:

```console
$> pawaanpuctl run --workspace-from ./hello -- id -u
1900000000
$> pawaanpuctl run --workspace-from ./hello -- sudo -n id
sudo: The "no new privileges" flag is set, which prevents sudo from running as root.
$> pawaanpuctl run --workspace-from ./hello -- /usr/sbin/modprobe dummy
modprobe: ERROR: could not insert 'dummy': Operation not permitted
$> pawaanpuctl run --workspace-from ./hello -- cat /etc/mottainai-pawaanpu/tls/server.key
cat: /etc/mottainai-pawaanpu/tls/server.key: No such file or directory
$> pawaanpuctl run --workspace-from ./hello --isolation node -- id
ERROR: the isolation profile "node" isn't permitted: available ""
$> pawaanpuctl run --workspace-from ./hello -- sh -c 'a=x; while :; do a=$a$a; done'
$> echo $?
137
```

This needs the daemon started by `root`, as the services of the project do. [Without `root`](../security/execution.md#daemon-without-root) there's only one user for everything, and the profiles aren't available.

## Run everything as root

On a machine that you use only for administration, or that you throw away, you can avoid `sudo`:

```yaml
execution:
  user: root
  allow_root: true
```

Both options are necessary. With only the first, the daemon doesn't start:

```text
Error: execution.user is root but execution.allow_root is false
```

Every command of the clients without an isolation profile is now root, also a wrong `rm`. Those with a profile keep their own normal user.

## If it doesn't work

| Error | Solution |
| --- | --- |
| `sudo` asks for a password | The rule doesn't correspond to the command. Compare the path with `sudo -n -l`. |
| `no new privileges` | The client has an isolation profile. See its rule in `identities`. |
| `Read-only file system` with `sudo` | The service of the daemon has a sandbox, such as `ProtectSystem`. It applies also to the commands: remove it from the unit. |

## Next steps

- [Install packages in a workspace](install-packages.md), without changing the node.
- [Limit what a client can reach](../isolation.md) with an isolation profile.
- [Control who can enter](../access.md) on each listener.
