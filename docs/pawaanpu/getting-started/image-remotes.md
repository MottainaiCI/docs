---
title: "Find the images for the virtual machines"
linkTitle: "Image servers"
---

You don't need to build every image yourself. `pawaanpuctl` lists the images of public servers and writes the flavor of the one that you choose. `pawaanpu-hostd` then downloads it, installs the Pawaanpu daemon in it, and creates your machines.

The servers use the **simplestreams** protocol, the same of Incus, LXD and `lxd-compose`. You can also use a server of your own.

{{< modules "From the list to the machine" >}}
columns: 4
nodes:
  - {id: s, title: Image server, detail: [simplestreams], at: [1, 1]}
  - {id: c, title: pawaanpuctl image, detail: [Writes the flavor], at: [2, 1]}
  - {id: h, title: pawaanpu-hostd, detail: [Downloads and, prepares one time], at: [3, 1], main: true}
  - {id: v, title: Machines, detail: [From the, prepared image], at: [4, 1]}
edges:
  - {from: s, to: c, text: List}
  - {from: c, to: h, text: "URL, sha256"}
  - {from: h, to: v}
{{< /modules >}}

You need a host with `pawaanpu-hostd` and its certificates, as in [Create virtual machines on request](vm-flavors.md).

## 1. Choose the server

Two servers are always available:

```console
$> pawaanpuctl remote list
NAME    URL                                       PROTOCOL
images  https://images.linuxcontainers.org        simplestreams
ubuntu  https://cloud-images.ubuntu.com/releases  simplestreams
```

Add another one with its name and URL:

```console
$> pawaanpuctl remote add macaroni https://macaronios.mirror.garr.it/images/lxd-images
```

The servers that you add are saved in `~/.config/mottainai/pawaanpuctl-remotes.yml`. `http` is accepted only for the same computer, for example during a test. With `--insecure` it's accepted for every server, but anyone on the network could then replace the images.

## 2. Choose the image

Write the name of the server, a colon and the words to search:

```console
$> pawaanpuctl image list images: alpine/3.22
NAME                   OS      RELEASE  ARCH   VERSION         SIZE
alpine/3.22/cloud      Alpine  3.22     amd64  20261230_13:00  91 MiB
alpine/3.22            Alpine  3.22     amd64  20261230_13:00  69 MiB
alpine/3.22/tinycloud  Alpine  3.22     amd64  20261230_13:00  70 MiB
$> pawaanpuctl image show images:alpine/3.22/cloud
Product:       alpine:3.22:amd64:cloud
Names:         alpine/3.22/cloud
OS:            Alpine 3.22
Architecture:  amd64
Version:       20261230_13:00
Size:          91 MiB
URL:           https://images.linuxcontainers.org/images/alpine/3.22/amd64/cloud/20261230_13:00/disk.qcow2
SHA256:        93ecfadeeda9b3449e7c4ee513bd7fda75a1bb544623fcbec4b7e3e794516e38
```

- The list contains only the images with a disk for virtual machines. A server that has only containers, such as that of Macaroni today, gives an empty list.
- On `images`, choose a variant **`cloud`**: the preparation needs cloud-init. All the images of `ubuntu` contain it.
- `--arch` selects another architecture, `--version` a previous version. For `list` they can also be `all`.

## 3. Write the flavor

```console
$> pawaanpuctl image flavor images:alpine/3.22/cloud --name alpine
The image needs UEFI: verify the path of firmware on the host.
flavors:
  alpine:
    type: qemu
    description: Alpine 3.22, image 20261230_13:00
    labels:
      os: alpine
    qemu:
      image:
        name: alpine-3-22-cloud-amd64
        url: https://images.linuxcontainers.org/images/alpine/3.22/amd64/cloud/20261230_13:00/disk.qcow2
        sha256: 93ecfadeeda9b3449e7c4ee513bd7fda75a1bb544623fcbec4b7e3e794516e38
      setup:
        hooks:
          - use: daemon
      arch: amd64
      cpus: 2
      memory: 2048
      firmware: /usr/share/edk2-ovmf/OVMF_CODE.fd
```

Copy the flavor to the configuration of `pawaanpu-hostd`, permit it in `manage.access`, and restart the service.

| Option of `image` | Meaning |
| --- | --- |
| `name` | Identifies the image on the host. Two flavors can share an image. If the same name has two different checksums, the daemon doesn't start: give a new name to one of them. |
| `url` | Where to download it, with `https` or `http`. |
| `sha256` | Mandatory. A file with a different checksum is refused. |

`firmware` is the path of the UEFI firmware on the host, passed to QEMU as `-bios`. The images of `images` need it, those of `ubuntu` for AMD64 also start without it. Don't write it in `args`: those arguments are only for your machines, and the preparation would start without the firmware.

An image already on the host is still written as a path: `image: /srv/images/system.qcow2`.

## 4. Wait for the image

When it starts, `pawaanpu-hostd` downloads and prepares the images that are missing, one at a time. The column `STATE` appears while a flavor isn't available:

```console
$> pawaanpuctl guest flavors
FLAVOR  TYPE  ARCH   CPUS  MEMORY    NETWORK  STATE      DESCRIPTION
alpine  qemu  amd64  2     2048 MiB  none     preparing  Alpine 3.22, image 20261230_13:00
```

| State | Meaning |
| --- | --- |
| `preparing` | The image is being downloaded or prepared, or waits for the previous one. |
| `ready` | You can create the machines. |
| `failed` | The reason is in the log of the host, which tries again every 5 minutes. The other flavors aren't affected. |

Until the flavor is `ready`, a request for a machine is refused immediately, with the error `FLAVOR_NOT_READY`. Nobody waits for a download, and a task of Mottainai CI doesn't start on an incomplete image.

To have the images ready before you restart the service, prepare them with the new configuration and **with the user of the service**, which must be able to read and update them:

```console
$> sudo -u mottainai-pawaanpu pawaanpu-hostd prepare -c /etc/mottainai-pawaanpu/hostd.yml
```

The command ends when all the images are ready, or with an error if one of them fails. The machines that are running aren't touched.

## 5. Create a machine

```console
$> pawaanpuctl guest create alpine
alpine-05950150
```

These are our times, without the download:

| Image | Preparation, one time | Start of a machine |
| --- | --- | --- |
| Alpine 3.22 | 25 seconds | 13 seconds |
| Ubuntu 24.04 | 97 seconds | 16 seconds |

## Prepare the image with the hooks

`setup.hooks` is the list of the steps to prepare the image. The host executes them **one time**, as root, in a temporary machine with access to the network:

```yaml
qemu:
  image: {name: ubuntu-24.04, url: "https://…", sha256: "…"}
  disk: 20G
  setup:
    timeout: 20m
    hooks:
      - use: daemon
      - name: tools
        unless: command -v git && command -v make
        run: |
          apt-get update
          apt-get install -y git make
      - name: ca
        files:
          - {source: /etc/pki/company.crt, path: /usr/local/share/ca-certificates/company.crt}
        run: update-ca-certificates
```

| Option | Meaning |
| --- | --- |
| `use: daemon` | Installs [what is missing of the daemon](#what-use-daemon-does): program, user, configuration and services. |
| `source` | Only with `use: daemon`: the program to install. Default `/usr/bin/mottainai-pawaanpu` of the host. |
| `services` | Only with `use: daemon`: the directory of the host with the service files for systemd and OpenRC. Default `/usr/share/mottainai-pawaanpu/services`. |
| `name` | Name in the log. Default `hook1`, `hook2`… |
| `unless` | A command. If it succeeds, the hook isn't needed and is skipped. |
| `files` | Files to copy from the host, with `source`, `path` and `mode` (default `0644`). |
| `run` | Commands of `sh`. The first error stops the preparation. |
| `timeout` | Maximum time for all the hooks. Default 15 minutes. |

The package of `pawaanpu-hostd` and `make install-integrations` install the service files. If you copied only the programs, [copy them too](../build.md#install), otherwise the preparation stops with `no such file or directory`.

The image is prepared again only if something changes: the image, the hooks, their files, or the daemon and the service files of the host. Then an update of Pawaanpu on the host also reaches the new machines. The existing persistent machines aren't modified.

The images prepared this way keep cloud-init. At its first start, every machine gets its own SSH keys and network configuration, and uses the whole `disk`.

### What `use: daemon` does

It makes the image able to work as a machine of `pawaanpu-hostd`: it installs the daemon, turns it on at boot, and makes it take its certificates from the host. The general rule is that **a file already in the image is never replaced**: the log says `already available`, and the hook adds only what's missing.

These are the files of the image that it looks at, in this order:

| File in the image | If it's missing | If it's there |
| --- | --- | --- |
| `/usr/bin/mottainai-pawaanpu` | Copied from `source` of the host, mode `0755` | Kept, also if it's an older version. `--version` writes it in the log. |
| Modules `qemu_fw_cfg` and, with vsock, `vmw_vsock_virtio_transport` | On Ubuntu and Debian it installs `linux-modules-extra` for the kernel in use, and blocks the packages of the kernel. Without the modules the preparation stops. | Loaded only to check them |
| User and group `mottainai-pawaanpu`, in `/etc/passwd` and `/etc/group` | Created as a system user that can't log in. It's the user of the commands. | Kept |
| `/etc/mottainai-pawaanpu/tls` | Created. No certificate is written here: each machine receives its own at boot. | Its content is kept, and its mode becomes `0700` |
| `/etc/mottainai-pawaanpu/config.yml` | Written, mode `0600`, with the content below | Kept. It must have the transport of the flavor and no `allowed` list. |

Then the services, that depend on the init of the image. With **systemd**:

| File in the image | What happens |
| --- | --- |
| `/usr/lib/systemd/system/mottainai-pawaanpu.service` | The daemon. Copied from `services`, if it isn't there or in `/etc/systemd/system`. |
| `/usr/lib/systemd/system/pawaanpu-provision.service` | It installs the certificates before the daemon. Copied in the same way. |
| The links in `/etc/systemd/system/*.wants` and `*.requires` | Always: `systemctl enable` for both |

On the systems without `/usr/lib/systemd/system` the directory is `/lib/systemd/system`. With **OpenRC**:

| File in the image | What happens |
| --- | --- |
| `/etc/init.d/mottainai-pawaanpu` | Copied from `services` if it's missing, mode `0755` |
| `/etc/conf.d/mottainai-pawaanpu` | The line `PAWAANPU_PROVISION="yes"` is added, if it isn't there. The rest of the file isn't changed. |
| `/etc/runlevels/default/mottainai-pawaanpu` | Always: `rc-update add` |

An image with another init is refused. With SELinux, the hook also restores the labels of the files that it copies.

The configuration that it writes is short, and everything else has the default values:

```yaml
agent:
  name: vm
transports:
  vsock:
    enabled: true
execution:
  user: mottainai-pawaanpu
```

With `transport: tcp` in the flavor, vsock is off and TCP listens on all the addresses of the machine. For another configuration, for example with isolation profiles, copy your file with a hook **before** `use: daemon`, that will keep it:

```yaml
hooks:
  - name: config
    files:
      - {source: /srv/pawaanpu/vm-config.yml, path: /etc/mottainai-pawaanpu/config.yml, mode: "0600"}
  - use: daemon
```

**To update the daemon in an image that already contains it**, `use: daemon` isn't enough, because it keeps the old program. Copy the new one before it, in the same way, with `path: /usr/bin/mottainai-pawaanpu` and `mode: "0755"`. In a downloaded image without the daemon this isn't needed: the image is prepared from the beginning at each new version of the host.

If nothing is missing in the image, remove `setup`: the machines start directly from the download. `image flavor --no-setup` writes a flavor without it.

At the end of all the hooks, also without `use: daemon`, the preparation deletes `/etc/ssh/ssh_host_*` and empties `/etc/machine-id`, so that the machines don't have the same keys and the same identity. It also creates `user-data` and `meta-data` in `/var/lib/cloud/seed/nocloud`, if they're missing, for the first start of cloud-init.

### The kernel of Ubuntu

The kernel of the Ubuntu cloud images doesn't include the module `qemu_fw_cfg`, which gives the certificates to the machine. The hook `daemon` installs it with `linux-modules-extra` and blocks the version of the kernel with `apt-mark hold`: a new kernel wouldn't have the module, and a persistent machine would no longer be reachable. To update the kernel, prepare a newer image.

## Where the images are

They are in `vms.images_dir`, by default `images` inside `vms.state_dir`:

- the downloaded image and the prepared one, which contains only the differences;
- a `.log` file with the output of the hooks.

When `pawaanpu-hostd` starts, it removes the images that no flavor uses, if nobody has used them for a week.

## Use your own server

Any directory on a web server is enough, if it has the simplestreams files. Create them with [`simplestreams-builder`](https://github.com/MottainaiCI/simplestreams-builder) or `incus-simplestreams`. Pawaanpu looks for the same files as Incus: a disk `qcow2` with type `disk-kvm.img`, `disk1.img` or `uefi1.img`, and its `sha256`.

## If something doesn't work

| Symptom | What to check |
| --- | --- |
| `No images with a disk for virtual machines` | The server has only containers, or no image contains all the words. |
| `the server answered 404 Not Found` | The servers remove the old versions. Run `image flavor` again and update `url` and `sha256`. |
| `FLAVOR_NOT_READY` | The image is still being prepared, or its preparation failed. See the column `STATE` of `guest flavors` and the log of the host. |
| `wrong checksum of the download` | The file changed on the server, or `sha256` is of another version. |
| `the hook … failed` | The log of the host contains the last lines. The complete output is in the `.log` file in `vms.images_dir`. |
| `not completed after …: the image needs cloud-init` | Choose an image with cloud-init, or add `firmware` if the image needs UEFI. If the hooks are slow, increase `setup.timeout`. |
| `the image depends on another file` | The `qcow2` isn't complete. Create it with `qemu-img convert`. |
