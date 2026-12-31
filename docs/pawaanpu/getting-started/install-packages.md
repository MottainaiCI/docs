---
title: "Install packages in a workspace"
linkTitle: "Install packages"
---

Give the commands their own Linux system, where they are root and can install packages. The node doesn't change.

You need the [node](first-node.md) of the first guide, with Linux 5.19 or later. If the node is an Incus or LXD container, follow [this guide](incus-container.md) instead.

{{< modules "One system, separate changes" >}}
columns: 3
zones:
  - {title: Node, at: [1, 1, 3, 2]}
nodes:
  - {id: rootfs, title: Rootfs, detail: [/srv/rootfs/alpine, Shared and never modified], at: [2, 1], main: true}
  - {id: a, title: Workspace tools, detail: [Its changes, apk add make], at: [1, 2]}
  - {id: b, title: Another workspace, detail: [No changes, Original system], at: [3, 2]}
edges:
  - {from: rootfs, to: a}
  - {from: rootfs, to: b}
{{< /modules >}}

A **rootfs** is a directory with another Linux system. Workspaces share it, and each one keeps its own changes.

## 1. Create the rootfs

On the node, download the "mini root filesystem" of [Alpine Linux](https://alpinelinux.org/downloads/) and extract it:

```console
$> sudo mkdir -p /srv/rootfs/alpine
$> sudo tar -C /srv/rootfs/alpine -xzf alpine-minirootfs-3.25.1-x86_64.tar.gz
```

## 2. Define a profile

An [isolation profile](../isolation.md) says which system, user and network the commands get. Add one to `/etc/mottainai-pawaanpu/config.yml`, allow clients to request it and restart the daemon. With `root: true`, commands are root inside the workspace, but have no privileges on the node. The proxy lets them reach only the package server.

```yaml
isolation_profiles:
  alpine:
    rootfs: /srv/rootfs/alpine
    root: true
    network: proxy
    proxy: {allow: [cdn.alpinelinux.org]}
transports:
  tcp:
    enabled: true
    access:
      allowed: [alice]
      isolation_allowed: [alpine]
```

## 3. Install the packages

On the client, create a workspace with that profile and install what the build needs:

```console
$> ws=$(pawaanpuctl workspace create --isolation alpine tools)
$> pawaanpuctl run $ws -- cat /etc/alpine-release
3.25.1
$> pawaanpuctl run $ws -- apk add --no-progress make
(1/1) Installing make (4.4.1-r4)
Executing busybox-1.38.0-r9.trigger
OK: 8466 KiB in 17 packages
```

## 4. Build

`make` is available to the next commands of this workspace. This version of `hello/Makefile` records the architecture instead of the host name:

```makefile
dist/hello.txt:
	mkdir -p dist
	echo "Built on $$(uname -m) by $$(id -un)" > $@
```

Inside an isolated workspace, the path of the project is `/workspace/src`:

```console
$> pawaanpuctl upload $ws ./hello src
$> pawaanpuctl run $ws -- make -C src
make: Entering directory '/workspace/src'
mkdir -p dist
echo "Built on $(uname -m) by $(id -un)" > dist/hello.txt
make: Leaving directory '/workspace/src'
```

## 5. Check that nothing else changed

A new workspace starts from the original rootfs, without `make`:

```console
$> pawaanpuctl run --workspace-from ./hello --isolation alpine -- make
ERROR: command "make" not found
```

If every build needs the same packages, prepare a rootfs that contains them and [upload it](update-profiles.md).

Remove the workspace, and its packages, when you have finished:

```console
$> pawaanpuctl workspace remove $ws
```

## Next steps

- [Install packages on the node](host-packages.md), for everybody, if you administer it with Pawaanpu.
- [Update the rootfs](update-profiles.md) while the node works.
- See [where the changes are stored](../rootfs.md) and how to inspect them.
- [Build for another architecture](another-architecture.md) with the same method.
- Read about [the options of the rootfs](../isolation.md#use-another-system) and [the network of a profile](../isolation.md#choose-the-network).
