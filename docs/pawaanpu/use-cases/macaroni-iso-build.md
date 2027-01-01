---
title: "Build a Macaroni OS live ISO"
linkTitle: "Build the Macaroni OS ISO"
---

A node builds the GNOME live ISO of [Macaroni OS](https://www.macaronios.org) in a workspace, with [`mark-devkit`](https://github.com/macaroni-os/mark-devkit), and you download the file. The same ISO starts with BIOS and with UEFI. The last part does the build with a task of Mottainai CI, without `pawaanpuctl`.

{{< flow "What mark-devkit does in the workspace" >}}
- title: Packages
  detail: anise installs the system in an empty rootfs and runs the finalizers.
- title: Initrd
  detail: In the chroot, macaronictl generates the initrd of the live with Dracut.
- title: Rootfs
  detail: The system becomes a compressed squashfs file.
- title: GRUB
  detail: A hook or macaronictl writes the menu, grub-mkrescue creates one ISO for BIOS and UEFI.
{{< /flow >}}

## 1. Prepare the node

The build mounts file systems and uses `chroot`, so its commands must be root and can't run in an [isolation profile](../isolation.md). **Who can use this node is root on it**: dedicate a machine to this work, for example a virtual machine.

Reserve about 40 GB of disk: the packages, the squashfs file and the ISO are there at the same time. On Macaroni OS, prepare the [node](../getting-started/first-node.md) and install the tools:

```console
$> sudo anise install app-admin/anise dev-util/mark-devkit virtual/grub sys-fs/mtools dev-libs/libisoburn sys-fs/squashfs-tools
$> anise --version
$> mark-devkit --version
$> ls /usr/lib/grub
i386-pc  x86_64-efi
```

- **`mark-devkit` 0.41.0 and `anise` 0.49.1** are the minimum versions.
- **Both the directories of GRUB are necessary.** Without `i386-pc` the ISO doesn't start with BIOS, without `x86_64-efi` with UEFI. The build checks them before the download of the packages.
- **`mtools`** creates the image of the UEFI boot.

This is the configuration of the daemon, [`iso-build/config.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/iso-build/config.yml):

```yaml
agent:
  name: iso1
transports:
  vsock:
    enabled: false
  tcp:
    enabled: true
    access:
      allowed: [alice, mottainai-agent]
execution:
  user: root
  allow_root: true
```

## 2. The job of the ISO

There are two jobs, `phoenix-grub` and `phoenix-grub-boot-update`. Only the [GRUB menu](#the-grub-menu) is different. A third one adds the management of the [audio server](#the-audio-server). They are in [`contrib/iso/metro.yaml`](https://github.com/macaroni-os/mark-devkit/blob/master/contrib/iso/metro.yaml) of `mark-devkit`. This is `phoenix-grub`, after the list of the packages:

```yaml
- name: phoenix-grub
  workspacedir: ./work/phoenix-grub
  source: *phoenix
  chroot_box:
    backend: native
  output:
    type: iso
    dir: ./output
    name: 'Macaroni-Phoenix-Gnome-GRUB-{{ now | date "20060102" }}.iso'
  options: &grub_options
    iso_label: MACARONI_PHOENIX
    menu_title: Macaroni Phoenix Live
    anise_config: *desktop_config
    kernel_file: bzImage
    initrd_file: Initrd
    live_dir: LiveOS
    squash_file: rootfs.squashfs
    squash_opts: -comp xz -Xbcj x86
    live_media_mount: /run/initramfs/live/LiveOS
    initrd_packages_drop: [kernel-6.12/macaroni-initramfs]
    dracut_opts: -N -q -f -a dmsquash-live -o systemd -o systemd-initrd -o systemd-networkd -o dracut-systemd
    grub_libdir: /usr/lib/grub
    grub_images_dir: /usr/share/plymouth/themes/macaroni
  hooks_basedir: hooks
  hooks_files:
    - phoenix-live.yml
    - phoenix-initrd.yml
    - phoenix-anise.yml
    - grub-menu.yml
    - grub-background.yml
    - grub-iso.yml
    - checksum.yml
```

**The chroot.** With the backend `native`, the hooks run with `anise box exec` in a private mount namespace. The mounts disappear with the command, also if you cancel it, so the removal of the workspace never finds them. `anise-desktop.yaml` selects the same backend for the finalizers of the packages.

**The initrd.** `macaronictl` generates it with Dracut, in place of the one made with u-root:

```sh
macaronictl kernel geninitrd --all --set-links --purge --dracut-opts "$dracut_opts"
```

The initrd with u-root is the package `kernel-6.12/macaroni-initramfs`. To replace it in your job, remove the package from `anise_packages` in `metro.yaml` and add the hook [`phoenix-initrd.yml`](https://github.com/macaroni-os/mark-devkit/blob/master/contrib/iso/hooks/phoenix-initrd.yml). The jobs of the example share the list with `phoenix-geniso`, the ISO with u-root, so they uninstall it with `initrd_packages_drop`: without the package in the list, this option isn't necessary.

### The GRUB menu

Choose who writes the menu with the hook before `grub-background.yml`:

| Job | Hook | Menu |
| --- | --- | --- |
| `phoenix-grub` | `grub-menu.yml` | The hook writes `grub.cfg`. |
| `phoenix-grub-boot-update` | `grub-menu-boot-update.yml` | The hook writes `/etc/boot.conf`, and `macaronictl boot update` generates `grub.cfg`. |

**Without `boot update`.** [`hooks/grub-menu.yml`](https://github.com/macaroni-os/mark-devkit/blob/master/contrib/iso/hooks/grub-menu.yml) contains the entries in the syntax of GRUB. This is the default one:

```text
menuentry "Macaroni Phoenix Live" {
  linux '/boot/bzImage' root=live:CDLABEL=MACARONI_PHOENIX rd.live.dir=LiveOS rd.live.squashimg=rootfs.squashfs rd.live.image rd.live.overlay.overlayfs=1 quiet splash
  initrd '/boot/Initrd'
}
```

**With `boot update`.** It needs `macaronictl` 0.13.0 in the packages of the ISO. In the chroot, [`hooks/grub-menu-boot-update.yml`](https://github.com/macaroni-os/mark-devkit/blob/master/contrib/iso/hooks/grub-menu-boot-update.yml) writes this `/etc/boot.conf` and runs `macaronictl boot update`:

```text
boot {
  generate grub
  timeout 10
  default "Macaroni Phoenix Live"
}
display {
  gfxmode auto
}
grub {
  search none
}
default {
  kernel bzImage
  initrd Initrd
  params root=live:CDLABEL=MACARONI_PHOENIX rd.live.dir=LiveOS rd.live.squashimg=rootfs.squashfs rd.live.image rd.live.overlay.overlayfs=1
}
"Macaroni Phoenix Live" {
  params += quiet splash
}
"Macaroni Phoenix Live (safe graphics)" {
  params += nomodeset
}
```

- **`search none`** generates the menu without `grub-probe`. Normally `macaronictl` asks it for the UUID of the disk with `/boot`, and GRUB searches that disk at boot. In the chroot of the build the command fails, and that UUID wouldn't be the one of the ISO. GRUB already reads from the ISO, so there is nothing to search.
- **`params` has no `root=auto`**, because the live has an empty `/etc/fstab`.
- **The hook removes `/etc/boot.conf` at the end.** Its parameters are only for the live: on the installed system a `boot update` would use them.
- On a node with an AMD processor `boot update` also adds the CPU microcode to the menu. `grub-iso.yml` copies to the ISO all the files that the menu uses.

#### Workaround for macaronictl 0.12.0

This version doesn't know `search none`, and `boot update` stops with `grub-probe: error: cannot find a device for /boot/bzImage`. Replace `grub-probe` with a script that answers for the ISO. In the hook, before `/etc/boot.conf`, create `/tmp/iso-grub-probe` and make it executable:

```sh
#!/bin/sh
case "$1" in
  --target=fs_uuid) echo ISO ;;
  --target=fs) echo iso9660 ;;
esac
```

In `/etc/boot.conf`, use it in the section `grub`, in place of `search none`:

```text
grub {
  grub-probe /tmp/iso-grub-probe
}
```

`ISO` isn't a real UUID: it's there because `macaronictl` doesn't accept an empty one. After `macaronictl boot update`, remove the line that searches it, and the script:

```sh
sed -i '/^ *search --no-floppy --fs-uuid /d' /boot/grub/grub.cfg
rm -f /tmp/iso-grub-probe
```

The other answers are empty, so GRUB doesn't load modules for the partitions.

#### The background

[`hooks/grub-background.yml`](https://github.com/macaroni-os/mark-devkit/blob/master/contrib/iso/hooks/grub-background.yml) adds a theme with the logo of Macaroni OS in the bottom right corner. It works with both the menus. The images are `background.png` and `logo.png` of the Plymouth theme in the packages of the ISO, so the screen doesn't change when the kernel starts. For other images, change `grub_images_dir`: GRUB reads PNG files, not SVG. To have the menu without a background, remove the hook from `hooks_files`.

#### The entries of the menu

With both, the kernel finds the ISO through its label, so `iso_label` can't contain spaces. The menu also has an entry that copies the system to memory and, only with UEFI, one for the settings of the firmware.

### The audio server

The job `phoenix-grub-audiosession` is `phoenix-grub` with [`audiosession`](https://github.com/macaroni-os/audiosession), that starts and supervises the audio server of the user. This job builds `audiosession` from the sources: use it to test on a live ISO a development version that is not tagged yet. The tagged versions are available as a package of Macaroni OS.

The hook [`audiosession.yml`](https://github.com/macaroni-os/mark-devkit/blob/master/contrib/iso/hooks/audiosession.yml) builds it, installs WirePlumber and selects the server from the type of the session:

| Session | Audio server | Configuration |
| --- | --- | --- |
| Wayland | PipeWire, with WirePlumber and `pipewire-pulse` | `/etc/audiosession/config.yaml` |
| X11 | PulseAudio | `/etc/audiosession/config-x11.yaml` |

The hook also enables the Wayland sessions in GDM and disables the automatic start of PulseAudio, because only `audiosession` must start it. If a user selects a server with `audioctl set` or `audioctl switch`, that choice is used for both the types of session.

The node needs Go 1.25 and `make`. Clone the sources, and in the workspace of the [next section](#3-build-it-in-a-workspace), send also their directory, and give it to the build with `--option audiosession_dir=../audiosession`:

```console
$> git clone https://github.com/macaroni-os/audiosession.git
$> pawaanpuctl upload $ws audiosession audiosession
$> pawaanpuctl run -C iso $ws -- mark-devkit metro run --specfile metro.yaml --job phoenix-grub-audiosession --option audiosession_dir=../audiosession
```

In a terminal of the live, check the result:

```console
$> audioctl status
$> audioctl conflicts
$> audioctl doctor
```

The user can change or restart the server without root. The switch interrupts the audio of the running applications, and the choice is saved in `~/.config/audiosession/config.yaml`:

```console
$> audioctl switch pulseaudio
$> audioctl restart
```

## 3. Build it in a workspace

On your computer, take the specification and send it to the node:

```console
$> git clone https://github.com/macaroni-os/mark-devkit.git
$> ws=$(pawaanpuctl workspace create macaroni-iso)
$> pawaanpuctl upload $ws mark-devkit/contrib/iso iso
```

Start the build. With `-d` it continues also if you close the terminal:

```console
$> ex=$(pawaanpuctl run -d --name macaroni-iso -C iso $ws -- mark-devkit metro run --specfile metro.yaml --job phoenix-grub)
$> pawaanpuctl logs $ex
$> pawaanpuctl wait $ex; echo $?
0
```

Download the ISO with its checksum, verify it and remove the workspace:

```console
$> pawaanpuctl fetch $ws iso/output ./output
$> (cd output && sha256sum -c *.sha256)
$> pawaanpuctl workspace remove $ws
```

For the menu of `macaronictl boot update`, use `--job phoenix-grub-boot-update`. To change an option for one build, add `--option`, for example `--option iso_label=MY_LIVE`. The compression takes most of the time: for a test use `--option 'squash_opts=-comp zstd -Xcompression-level 3'`, faster but with a bigger ISO. For other packages or another desktop, edit `anise_packages` in `metro.yaml` before the upload.

## 4. Build it with a task of Mottainai CI

If you don't use `pawaanpuctl`, the agent of Mottainai CI does the same steps: it creates the workspace, sends the sources, follows the log, takes the artefacts and removes everything. Describe the node as `iso1` in the [runtimes of the agent](../../setup/agents/pawaanpu.md), with a queue `iso`, and create the project.

This is [`iso-build/task.yaml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/iso-build/task.yaml):

```yaml
name: Macaroni Phoenix ISO with GRUB
project_id: macaroni/iso
type: pawaanpu
remote: iso1
queue: iso
source: https://github.com/macaroni-os/mark-devkit.git
branch: master
directory: contrib/iso
timeout: 14400
script:
  - mark-devkit metro run --specfile metro.yaml --job phoenix-grub
  - mkdir -p "$MOTTAINAI_ARTEFACT_PATH"
  - mv output/*.iso output/*.sha256 "$MOTTAINAI_ARTEFACT_PATH/"
```

```console
$> mottainai-cli task create --yaml task.yaml
$> mottainai-cli task attach TASK_ID
$> mottainai-cli task download TASK_ID ./output
```

- Every line of `script` starts only if the previous one succeeded.
- `mv` avoids a second copy of a file of some gigabytes.
- To publish the ISO for the other projects, add `tag_namespace` with an existing [namespace](../../usage/namespace.md).
- For the menu of `macaronictl boot update`, change the job to `phoenix-grub-boot-update`.
- Set the queue `iso` to 1 on the agent, if the disk of the node is enough for only one build.

## 5. Test the ISO

[Test the Macaroni OS live ISO](macaroni-iso.md) starts an ISO with BIOS and UEFI and saves the screens. Its `bios.steps` and `uefi.steps` are for the bootloaders of the official ISO. Here GRUB is the same for both: replace them with

```text
# GRUB, with the default entry.
sleep 5
shot menu
press ret
```

In the login screen of GNOME there isn't a list of users: type the user `macaroni`, then the password `macaroni`. In a virtual machine the screen can need more than a minute, and the keys sent before are lost.

We tried the GNOME ISO in a virtual machine up to the desktop, with BIOS and UEFI: from CD with both the GRUB menus, and from a USB disk with Ventoy with the menu of `phoenix-grub`. The ISO written directly on a USB disk was tried only with the text live (`macaroni/live-setup-server`) and the same hooks. The installation on a disk isn't tested.

### Ventoy

The ISO starts with [Ventoy](https://www.ventoy.net) 1.1.19 in normal mode, with BIOS and UEFI: copy the file to the USB disk, without other configurations. We tried it with the data partition in FAT32, that admits only files smaller than 4 GiB. With a data partition in ext4, the normal mode with BIOS stopped before GRUB in our virtual machine, also with the ISO of Alpine Linux: there, select **Boot in grub2 mode**.

## If it doesn't work

| Error | Solution |
| --- | --- |
| `Failed mounting proc on rootfs: operation not permitted` | The node is a container without the permission to mount. Use a virtual machine or a physical one. |
| `GRUB platform … not found` | Install GRUB with both the platforms, or change `grub_libdir`. |
| `Command mformat not found` | Install `sys-fs/mtools` on the node. For `xorriso` the package is `dev-libs/libisoburn`, for `mksquashfs` `sys-fs/squashfs-tools`. |
| `mknod: … Operation not permitted` from Dracut | The node is an unprivileged container: the initrd doesn't contain the device files. The kernel creates them at boot, so our ISO started anyway. |
| `grub-probe: error: cannot find a device for /boot/…` | `macaronictl` in the ISO is 0.12.0 and doesn't know `search none`. Use the [workaround](#workaround-for-macaronictl-0120). |
| The boot stops in Dracut and doesn't find `/dev/disk/by-label/…` | The label of the ISO isn't the one in `grub.cfg`. Use `--option iso_label`, don't change it after the build. |
