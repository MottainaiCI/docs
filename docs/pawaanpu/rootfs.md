---
title: "How a rootfs works"
---

Workspaces with a [rootfs](isolation.md#use-another-system) can install packages and change system files, but the rootfs stays the same. Pawaanpu does this with **OverlayFS**, a Linux filesystem that shows several directories as one. This page explains the layers and how to look at them when something isn't as you expect.

{{< modules "One rootfs, one layer of changes for each workspace" >}}
columns: 3
zones:
  - {title: Workspace tools, at: [1, 1, 1, 2]}
  - {title: Workspace clean, at: [3, 1, 3, 2]}
nodes:
  - {id: va, title: What commands see, detail: [/ with make], at: [1, 1]}
  - {id: vb, title: What commands see, detail: [/ without make], at: [3, 1]}
  - {id: a, title: Upper layer, detail: ["Its changes: make"], at: [1, 2]}
  - {id: b, title: Upper layer, detail: [Almost empty], at: [3, 2]}
  - {id: rootfs, title: Lower layer, detail: [/srv/rootfs/alpine, "Shared, read-only"], at: [2, 3], main: true}
edges:
  - {from: a, to: va}
  - {from: b, to: vb}
  - {from: rootfs, to: a}
  - {from: rootfs, to: b}
{{< /modules >}}

## The layers

The kernel looks for each file in the upper layer first, then in the lower one:

| A command | What happens |
| --- | --- |
| Reads a file of the rootfs | It's read from the lower layer. Nothing is copied. |
| Creates a file | It's written in the upper layer. |
| Changes a file of the rootfs, also only its owner or mode | The whole file is copied to the upper layer, then changed there. |
| Deletes a file of the rootfs | The upper layer gets a **whiteout**, a marker that hides the file. The original remains. |

Each workspace has its directories in `<agent.state_dir>/workspaces/<id>`, by default under `/var/lib/mottainai-pawaanpu`:

| Path | Content |
| --- | --- |
| `workspace.json` | The settings of the workspace, with the path of its rootfs |
| `data` | The project, mounted on `/workspace` |
| `rootfs/upper` | The changes to the system |
| `rootfs/tmp` | `/tmp` of the commands |
| `rootfs/work` | Used by the kernel |
| `rootfs/lower`, `rootfs/root` | Mount points, always empty when you look at them from the node |

`/workspace`, `/tmp`, `/run`, `/dev` and `/proc` are separate mounts, so what commands write there isn't in the upper layer.

{{< flow "Life of the layers" >}}
- title: Create
  detail: The daemon mounts the rootfs read-only and adds an empty upper layer.
- title: Run
  detail: All the commands of the workspace use the same layers, so they find the packages already installed.
- title: Restart
  detail: The upper layer is on disk. The first command after a restart of the daemon mounts it again.
- title: Remove
  detail: The upper layer is deleted with the workspace. The rootfs was never changed.
{{< /flow >}}

A workspace with a rootfs has no expiration: it isn't a machine, and it stays until someone removes it, with `workspace remove` or with [a cleaning of its profile](isolation.md#change-the-profiles-without-a-restart). [Compare it with the virtual machines](lifetimes.md#compare-them).

Two protections apply to every overlay:

- **Private mount.** It exists only in a mount namespace that the daemon keeps open. `mount` on the node doesn't list it.
- **Mapped users.** Root inside the workspace is a user without privileges on the node. The rootfs is mounted with the same mapping, so its files belong to root inside the workspace and nothing changes on disk.

The rootfs can be a directory that you prepared, or one [uploaded with `pawaanpuctl isolation`](getting-started/update-profiles.md). In this case it's in `<agent.state_dir>/rootfs/<profile>/<hash>`, where the hash is that of the archive. Two versions can exist together: `workspace.json` says which one a workspace uses.

## Inspect the layers

Run these commands on the node. The example is a workspace with the profile of [Install packages in a workspace](getting-started/install-packages.md), where these commands were executed:

```console
$> pawaanpuctl run ws-9aae51e8892c4edf599c -- apk add --no-progress make
$> pawaanpuctl run ws-9aae51e8892c4edf599c -- sh -c "echo local 10 >> /etc/services; rm /etc/motd"
```

**Only look.** Don't change `upper` or `work`, and don't mount them elsewhere, while the workspace exists: OverlayFS doesn't support it. The files were written by the commands of the client. Don't execute them on the node, and don't follow their symbolic links, that could point to files of the node.

### 1. Find the directories

```console
$> dir=/var/lib/mottainai-pawaanpu/workspaces/ws-9aae51e8892c4edf599c
$> sudo grep -E '"(rootfs|root|arch|base)"' $dir/workspace.json
    "rootfs": "/srv/rootfs/alpine",
    "root": true,
    "arch": "amd64",
    "base": 1900065536
$> root=/srv/rootfs/alpine
$> sudo ls -l $dir/rootfs
total 0
drwxr-xr-x 1 root       root        0 Dec 30 10:30 lower
drwxr-xr-x 1 root       root        0 Dec 30 10:30 root
drwxrwxrwt 1 1900065536 1900065536  0 Dec 30 10:30 tmp
drwxr-xr-x 1 1900065536 1900065536 42 Dec 30 10:30 upper
drwxr-xr-x 1 root       root        8 Dec 30 10:30 work
```

`base` is the UID on the node of the root user of the workspace. For the other users, add their UID: user 100 is 1900065636.

### 2. List what changed

Save this script as `layers.sh`. It compares the upper layer with the rootfs:

```sh
#!/bin/sh
# Usage: layers.sh <workspace directory> <rootfs>
cd "$1/rootfs/upper" || exit 1
find . ! -type d | sort | while IFS= read -r f; do
  if [ -c "$f" ]; then echo "deleted $f"
  elif [ -e "$2/$f" ] || [ -L "$2/$f" ]; then echo "changed $f"
  else echo "added   $f"; fi
done
```

```console
$> sudo sh layers.sh $dir $root
changed ./etc/apk/world
deleted ./etc/motd
added   ./etc/resolv.conf
changed ./etc/services
changed ./lib/apk/db/installed
added   ./lib/apk/db/lock
changed ./lib/apk/db/scripts.tar.gz
changed ./lib/apk/db/triggers
added   ./usr/bin/gmake
added   ./usr/bin/make
added   ./usr/include/gnumake.h
added   ./var/cache/apk/APKINDEX.6473a856.tar.gz
added   ./var/cache/apk/APKINDEX.65472242.tar.gz
added   ./var/log/apk.log
```

The files under `usr` are the package, and those under `lib/apk` are the database of the package manager. The daemon writes `etc/resolv.conf`, so it can be there also if no command changed anything.

To see the changes of a file:

```console
$> sudo diff $root/etc/services $dir/rootfs/upper/etc/services
361a362
> local 10
```

### 3. Look at the deleted files

A whiteout is a character device with the numbers `0, 0`:

```console
$> sudo find $dir/rootfs/upper -type c -exec ls -l {} +
c--------- 2 root root 0, 0 Dec 30 10:30 /var/lib/mottainai-pawaanpu/workspaces/ws-9aae51e8892c4edf599c/rootfs/upper/etc/motd
```

If a command deletes a directory of the rootfs and creates it again, the new directory hides the old content without a whiteout for each file. It's called *opaque* and has an extended attribute, `trusted.overlay.opaque`, or `user.overlay.opaque` [in an unprivileged container](#daemon-in-an-unprivileged-container):

```console
$> sudo getfattr -R -h -d -m overlay.opaque $dir/rootfs/upper
```

No output means that there are no opaque directories.

### 4. Look at the mounted system

The overlay is visible through a process of the workspace. If none is running, start one, then search its PID on the node:

```console
$> pawaanpuctl run -d ws-9aae51e8892c4edf599c -- sleep 300
exe-1a9df94f07de2a875bf7
$> pid=$(pgrep -nx sleep)
$> sudo findmnt -N $pid -o TARGET,FSTYPE
TARGET           FSTYPE
/                overlay
├─/run           tmpfs
│ └─/run/secrets tmpfs
├─/tmp           btrfs
├─/workspace     btrfs
├─/dev           tmpfs
...
└─/proc          proc
  └─/proc/sys    proc
$> sudo findmnt -N $pid -o TARGET,FSTYPE,OPTIONS /
TARGET FSTYPE  OPTIONS
/      overlay rw,nosuid,nodev,relatime,lowerdir=lower,upperdir=upper,workdir=work,...
```

The names of the layers are relative to `$dir/rootfs`. The type of `/tmp` and `/workspace` is that of `agent.state_dir`.

`/proc/$pid/root` is the system as the commands see it. The inode number tells which layer a file comes from:

```console
$> sudo stat -c '%i %n' /proc/$pid/root/usr/bin/make $dir/rootfs/upper/usr/bin/make
22079541 /proc/10054/root/usr/bin/make
22079541 /var/lib/mottainai-pawaanpu/workspaces/ws-9aae51e8892c4edf599c/rootfs/upper/usr/bin/make
$> sudo stat -c '%i %n' /proc/$pid/root/bin/busybox $root/bin/busybox
416 /proc/10054/root/bin/busybox
416 /srv/rootfs/alpine/bin/busybox
```

`make` comes from the upper layer and `busybox` from the rootfs. With some filesystems the kernel shows other numbers: in that case use the script of step 2. To see the mapping of the users:

```console
$> sudo cat /proc/$pid/uid_map
         0 1900065536      65536
```

At the end, stop the command with `pawaanpuctl cancel exe-1a9df94f07de2a875bf7`.

### 5. Check the disk space

```console
$> sudo du -sh $root $dir/rootfs/upper
8.4M	/srv/rootfs/alpine
3.2M	/var/lib/mottainai-pawaanpu/workspaces/ws-9aae51e8892c4edf599c/rootfs/upper
```

`pawaanpuctl workspace usage` counts only the files in `/workspace`. To find the workspaces with the largest changes:

```console
$> sudo sh -c 'du -sh /var/lib/mottainai-pawaanpu/workspaces/*/rootfs/upper' | sort -h
```

## Troubleshooting

| Problem | Check |
| --- | --- |
| A package installed before is missing | It's in the upper layer of one workspace. Compare the ID of the workspace: `run --workspace-from` creates a new one each time. |
| A file of the rootfs is missing | Look for its whiteout, or for an opaque directory above it. |
| A file is different from that of the rootfs | If it's in `upper`, a command changed it. Otherwise the rootfs changed: a directory prepared by hand must be modified only when no workspace uses it. [Upload an archive](getting-started/update-profiles.md) to replace it safely. |
| `overlay on agent.state_dir` when a workspace is created | `agent.state_dir` is on a filesystem that can't contain the upper layer, for example another overlay. Use a volume. |
| `doesn't support the mapping of the users` | The filesystem of the rootfs doesn't support ID-mapped mounts. See the [requirements](isolation.md#requirements). |
| `I/O error` when a directory of the rootfs is deleted and created again | The daemon is in an unprivileged container and its version is old. Update it. See below. |
| The disk is full | The changes aren't limited. Remove the workspaces that you don't need, or add the common packages to the rootfs. |

For the kernel messages, run `sudo dmesg | grep overlayfs`.

### Daemon in an unprivileged container

In a container with its own user namespace, such as an unprivileged Incus or LXD container, the kernel doesn't let OverlayFS write the `trusted.overlay` attributes. Pawaanpu detects it when it mounts the layers and adds the option `userxattr`: the attributes are then named `user.overlay`. The layers work in the same way, and a file that a command marks with these names isn't treated as a marker of the overlay.

On such a node:

- `findmnt` shows `userxattr` in the options of the overlay.
- `dmesg` can show `overlayfs: try mounting with 'userxattr' option`, from the mounts of other programs or of an earlier version of Pawaanpu. That version returned `I/O error` when a command replaced a directory of the rootfs. Restart the daemon after the update: the existing workspaces work too.
- Don't move `agent.state_dir` to a node outside a container: it wouldn't recognize the attributes, and the old content of the replaced directories would appear again. Create new workspaces there.

[Install packages on a node in an Incus container](getting-started/incus-container.md) is a complete example.
