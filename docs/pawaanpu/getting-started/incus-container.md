---
title: "Install packages on a node in an Incus container"
linkTitle: "A node in an Incus container"
---

Run the node in an unprivileged Incus or LXD container and let each workspace install its own packages. The steps are complete: you don't need the other guides.

{{< modules "Two levels of separation" >}}
columns: 3
zones:
  - {title: Incus host, at: [1, 1, 3, 2]}
  - {title: Container builder, at: [2, 1, 3, 2]}
nodes:
  - {id: inc, title: Incus, detail: [Runs the container], at: [1, 1]}
  - {id: node, title: mottainai-pawaanpu, detail: [Root of the container], at: [2, 1], main: true}
  - {id: rootfs, title: Rootfs, detail: [/srv/rootfs/alpine, "In memory, shared"], at: [2, 2]}
  - {id: ws, title: Workspace, detail: [Its packages and users], at: [3, 1]}
edges:
  - {from: inc, to: node}
  - {from: node, to: ws}
  - {from: rootfs, to: ws}
{{< /modules >}}

An unprivileged container differs from a normal node in three ways:

| In the container | What to do |
| --- | --- |
| It has only part of the user IDs, so the default ones of Pawaanpu don't exist. | Choose a range that exists, in step 3. |
| The kernel can't map the users of files on the disk of the container, because the host mounted it. | Put the rootfs in a tmpfs mounted by the container, in step 2. |
| OverlayFS can't use its normal attributes. | Nothing: Pawaanpu detects it and uses others. |

## 1. Create the container

On the host, create a container and open a shell in it. With LXD, replace `incus` with `lxc`:

```console
$> incus launch images:debian/13 builder -c security.nesting=true
$> incus exec builder -- bash
```

`security.nesting` permits the mounts and the namespaces that isolate the commands. The container remains unprivileged: don't set `security.privileged`.

All the next commands run as root in this shell. Install [the programs](../setup.md#install-the-programs) `mottainai-pawaanpu` and `pawaanpuctl`, with the service file, then create the user of the commands without isolation:

```console
$> useradd --system --shell /sbin/nologin mottainai-pawaanpu
```

Look at the user IDs of the container:

```console
$> cat /proc/self/uid_map
         0    1000000 1000000000
```

The last number is how many it has: here, from 0 to 999,999,999.

## 2. Prepare the rootfs

Download the "mini root filesystem" of [Alpine Linux](https://alpinelinux.org/downloads/) to a directory that remains after a restart:

```console
$> mkdir -p /var/lib/pawaanpu-rootfs
$> cd /var/lib/pawaanpu-rootfs
$> curl -fLO https://dl-cdn.alpinelinux.org/alpine/v3.25/releases/x86_64/alpine-minirootfs-3.25.1-x86_64.tar.gz
$> curl -fLO https://dl-cdn.alpinelinux.org/alpine/v3.25/releases/x86_64/alpine-minirootfs-3.25.1-x86_64.tar.gz.sha256
$> sha256sum -c alpine-minirootfs-3.25.1-x86_64.tar.gz.sha256
alpine-minirootfs-3.25.1-x86_64.tar.gz: OK
```

A tmpfs is empty after each restart. Save this script as `/usr/local/sbin/pawaanpu-rootfs`: it mounts the tmpfs and extracts the archive, only if needed.

```sh
#!/bin/sh
set -e
archive=/var/lib/pawaanpu-rootfs/alpine-minirootfs-3.25.1-x86_64.tar.gz
root=/srv/rootfs

mkdir -p $root
mountpoint -q $root || mount -t tmpfs -o size=1g,mode=0755 pawaanpu-rootfs $root
[ ! -d $root/alpine ] || exit 0
rm -rf $root/.new
mkdir $root/.new
tar -C $root/.new -xzf $archive
mv $root/.new $root/alpine
```

```console
$> chmod 0755 /usr/local/sbin/pawaanpu-rootfs
$> /usr/local/sbin/pawaanpu-rootfs
$> findmnt /srv/rootfs
TARGET      SOURCE          FSTYPE OPTIONS
/srv/rootfs pawaanpu-rootfs tmpfs  rw,relatime,size=1048576k,mode=755,uid=1000000,gid=1000000
```

The rootfs uses memory of the container, about 8 MB for this one. The packages installed by the workspaces don't: they are on disk, in `/var/lib/mottainai-pawaanpu`.

Run the script before the daemon at each start. The simplest way is a [hook of the daemon](../setup.md#run-scripts-at-start-and-stop), in the file `config.yml` of the next step:

```yaml
hooks:
  start:
    - path: /usr/local/sbin/pawaanpu-rootfs
```

Or, as an alternative, use the init system. With systemd:

```console
$> mkdir -p /etc/systemd/system/mottainai-pawaanpu.service.d
$> printf '[Service]\nExecStartPre=/usr/local/sbin/pawaanpu-rootfs\n' > /etc/systemd/system/mottainai-pawaanpu.service.d/rootfs.conf
$> systemctl daemon-reload
```

With OpenRC, save this as `/etc/init.d/pawaanpu-rootfs`, make it executable and run `rc-update add pawaanpu-rootfs default`:

```sh
#!/sbin/openrc-run
description="Rootfs of the Pawaanpu workspaces"

depend() {
	need localmount
	before mottainai-pawaanpu
}

start() {
	/usr/local/sbin/pawaanpu-rootfs
}
```

## 3. Configure the node

Write `/etc/mottainai-pawaanpu/config.yml`. `isolation_uid_start` is the first ID of the workspaces. Pawaanpu needs 67,174,400 IDs from there, so 100,000,000 is a good choice for this container:

```yaml
agent:
  name: builder
transports:
  vsock:
    enabled: false
  unix:
    enabled: true
    access:
      isolation_allowed: [alpine]
execution:
  user: mottainai-pawaanpu
  isolation_uid_start: 100000000
isolation_profiles:
  alpine:
    rootfs: /srv/rootfs/alpine
    root: true
    network: proxy
    proxy: {allow: [cdn.alpinelinux.org]}
```

Start the daemon, with OpenRC using `rc-service mottainai-pawaanpu start`:

```console
$> systemctl enable --now mottainai-pawaanpu
$> pawaanpuctl info | grep -o '"isolation"'
"isolation"
```

If `"isolation"` is missing, the log of the daemon says why.

If the container has fewer IDs, for example 65,536 with `security.idmap.isolated`, ask the administrator of the host for more with `security.idmap.size`. You can also reduce the number of workspaces with a rootfs: with `isolation_uid_count: 1000` and `isolation_rootfs_max: 4`, 263,144 IDs are enough.

## 4. Install packages in a workspace

Root uses the node through its local socket, without certificates:

```console
$> ws=$(pawaanpuctl workspace create --isolation alpine tools)
$> pawaanpuctl run $ws -- apk add --no-progress make
(1/1) Installing make (4.4.1-r4)
Executing busybox-1.38.0-r9.trigger
OK: 8466 KiB in 17 packages
$> pawaanpuctl run $ws -- make --version
GNU Make 4.4.1
...
```

Commands can also replace a directory of the system, as some packages do when they are updated:

```console
$> pawaanpuctl run $ws -- ls /etc/profile.d
20locale.sh
README
color_prompt.sh.disabled
$> pawaanpuctl run $ws -- sh -c 'rm -r /etc/profile.d; mkdir /etc/profile.d; touch /etc/profile.d/mine.sh'
$> pawaanpuctl run $ws -- ls /etc/profile.d
mine.sh
```

The rootfs still has its files, for this and for the next workspaces:

```console
$> ls /srv/rootfs/alpine/etc/profile.d
20locale.sh
README
color_prompt.sh.disabled
```

## 5. See what is different

The attributes of the new directory start with `user.overlay` instead of the usual `trusted.overlay`. `getfattr` is in the package `attr`:

```console
$> dir=/var/lib/mottainai-pawaanpu/workspaces/$ws
$> getfattr -R -h --absolute-names -d -m overlay.opaque $dir/rootfs/upper
# file: /var/lib/mottainai-pawaanpu/workspaces/ws-13291a13195bdfa71cc5/rootfs/upper/etc/profile.d
user.overlay.opaque="y"
```

The mount of a running command has the option `userxattr`:

```console
$> pawaanpuctl run -d $ws -- sleep 300
exe-a3e94a3eb6177a00a297
$> findmnt -N $(pgrep -nx sleep) -o TARGET,FSTYPE,OPTIONS /
TARGET FSTYPE  OPTIONS
/      overlay rw,nosuid,nodev,relatime,lowerdir=lower,upperdir=upper,workdir=work,redirect_dir=nofollow,uuid=on,userxattr
```

Commands can't use these attributes to change the layers: what they write with the same names has no effect. [How a rootfs works](../rootfs.md) explains the layers and the other commands to inspect them.

## 6. Clean up

```console
$> pawaanpuctl cancel exe-a3e94a3eb6177a00a297
$> pawaanpuctl workspace remove $ws
```

To remove everything, delete the container from the host with `incus delete --force builder`.

## If something doesn't work

| Message | Cause |
| --- | --- |
| `the users from 1900000000 to 1967174399 don't exist in this container` | `isolation_uid_start` is missing, or its range is over the last ID of the container. See step 3. |
| `the filesystem of the rootfs … doesn't support the mapping of the users here` | The rootfs is on the disk of the container. Put it in the tmpfs of step 2. |
| `overlay on agent.state_dir` | `/var/lib/mottainai-pawaanpu` is on an overlay filesystem, as in a Docker container. Use a volume. |

## Next steps

- [Accept clients from other computers](first-node.md#2-create-the-certificates) with certificates.
- [Run virtual machines in the container](../virtual-machines.md#run-qemu-in-an-incus-or-lxd-container) when you need another kernel.
