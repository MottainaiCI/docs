---
title: "Build for another architecture"
linkTitle: "Another architecture"
---

Run ARM64 programs on an AMD64 node. Only the programs are emulated: they use the kernel of the node, so there's no virtual machine to start.

You need the [node](first-node.md) of the first guide, with Linux 6.7 or later and the static user-mode binary of QEMU: `qemu-aarch64`, or `qemu-aarch64-static` on some distributions. On Macaroni OS, install it on the node with:

```console
$> sudo anise install app-emulation/qemu
```

{{< flow "A command for another architecture" >}}
- title: Client
  detail: Requests the alpine-arm64 profile.
- title: Daemon
  detail: Detects that the rootfs is ARM64 and finds QEMU on the node.
- title: Workspace
  detail: The kernel starts each ARM64 program through QEMU.
- title: Command
  detail: Sees an ARM64 system. uname -m prints aarch64.
{{< /flow >}}

## 1. Extract the ARM64 rootfs

On the node, download the "mini root filesystem" of [Alpine Linux](https://alpinelinux.org/downloads/) for `aarch64` and extract it:

```console
$> sudo mkdir -p /srv/rootfs/alpine-arm64
$> sudo tar -C /srv/rootfs/alpine-arm64 -xzf alpine-minirootfs-3.25.1-aarch64.tar.gz
```

## 2. Add its profile

Add the profile to `/etc/mottainai-pawaanpu/config.yml`, then restart the daemon. Pawaanpu detects the architecture and uses QEMU by itself. This profile has no network. `alpine` is the profile of the [previous guide](install-packages.md): leave it out if you didn't create it.

```yaml
isolation_profiles:
  alpine-arm64:
    rootfs: /srv/rootfs/alpine-arm64
    root: true
transports:
  tcp:
    access:
      isolation_allowed: [alpine, alpine-arm64]
```

## 3. Use it

Create a workspace with that profile. The list also shows `tools`, from the previous guide.

```console
$> arm=$(pawaanpuctl workspace create --isolation alpine-arm64 arm)
$> pawaanpuctl run $arm -- uname -m
aarch64
$> pawaanpuctl workspace list
ID                       NAME   OWNER       ISOLATION                           CREATED
ws-a6fcd416507183125847  tools  cert:alice  alpine (network proxy, amd64)       2026-12-29 20:09:39
ws-f8e91d63d9022bace5e0  arm    cert:alice  alpine-arm64 (network none, arm64)  2026-12-29 20:09:41
$> pawaanpuctl workspace remove $arm
```

## 4. Try a profile that isn't allowed

A client can request only the profiles that you allow:

```console
$> pawaanpuctl workspace create --isolation other
ERROR: the isolation profile "other" isn't permitted: available "alpine, alpine-arm64"
```

Emulated programs are much slower, and some don't work. If the build needs a full ARM64 system with its own kernel, use a [virtual machine](virtual-machine.md).
