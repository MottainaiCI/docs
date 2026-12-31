---
title: "Build an Ubuntu 24.04 image from its ISO"
linkTitle: "Ubuntu 24.04 image from the ISO"
---

This use case installs Ubuntu Server 24.04.5 from its ISO, without questions and without a network. The result is a qcow2 image where `mottainai-pawaanpu` starts at boot, ready to become a flavor of [`pawaanpu-hostd`](../getting-started/vm-flavors.md).

It's the same workflow as the [RHEL 9 image](rhel-image.md). Only the way of giving the answers to the installer changes.

{{< modules "From the ISO to a new machine" >}}
columns: 3
zones:
  - {title: "Node, with mottainai-pawaanpu", at: [1, 1, 3, 1]}
  - {title: "Host, with pawaanpu-hostd", at: [1, 2, 3, 2]}
nodes:
  - {id: iso, title: Ubuntu Server 24.04.5, detail: [Not modified], at: [1, 1]}
  - {id: q, title: Autoinstall, detail: [Subiquity in QEMU, "5 minutes"], at: [2, 1], main: true}
  - {id: img, title: ubuntu2404-pawaanpu.qcow2, detail: ["1.25 GiB", Without certificates], at: [3, 1]}
  - {id: f, title: Flavor ubuntu2404, detail: [CPU and memory], at: [3, 2]}
  - {id: vm, title: New machine, detail: ["Ready in 26 seconds"], at: [2, 2], main: true}
  - {id: r, title: pawaanpuctl, detail: [Commands and files], at: [1, 2]}
edges:
  - {from: iso, to: q}
  - {from: q, to: img}
  - {from: img, to: f}
  - {from: f, to: vm}
  - {from: r, to: vm, both: true}
{{< /modules >}}

The times are those of our node, with 8 CPUs and KVM. The files of this page are in [`integrations/examples/iso-test/ubuntu`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/examples/iso-test/ubuntu).

## How the installer works alone

The installer of Ubuntu Server, Subiquity, has a mode called **autoinstall**. It takes the answers from a file named `user-data` on a disk with the label `CIDATA`:

| Disk of the machine | Content |
| --- | --- |
| ISO | The installer and the packages |
| `seed.iso`, label `CIDATA` | `user-data`, an empty `meta-data`, `setup.sh`, the programs and the services of Pawaanpu, `config.yml` |
| `disk.qcow2` | Empty at the beginning, the image at the end |

The kernel also needs the option `autoinstall`. Without it, the installer finds the answers but asks for a confirmation before it deletes the disk.

## 1. Prepare the node

Prepare it as in [Test an ISO](test-iso.md#1-prepare-the-node), and install `xorriso` too. It needs 4 GiB of free memory and about 6 GB of disk.

Download the ISO on the node and verify it:

```console
$> sudo install -d -m 0755 /srv/iso && cd /srv/iso
$> sudo curl -fO https://releases.ubuntu.com/24.04.5/ubuntu-24.04.5-live-server-amd64.iso
$> sudo curl -fO https://releases.ubuntu.com/24.04.5/SHA256SUMS
$> sha256sum -c --ignore-missing SHA256SUMS
ubuntu-24.04.5-live-server-amd64.iso: OK
```

## 2. The answers for the installer

This is [`ubuntu/user-data`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/iso-test/ubuntu/user-data):

```yaml
#cloud-config
# Answers for the installer of Ubuntu Server 24.04: a minimal system with
# mottainai-pawaanpu. The installer reads this file from a disk with the label CIDATA.
autoinstall:
  version: 1
  locale: en_US.UTF-8
  keyboard:
    layout: us
  timezone: Etc/UTC
  source:
    id: ubuntu-server-minimal
  # Only the first disk, without LVM. The second one contains this file.
  storage:
    layout:
      name: direct
      match:
        path: /dev/vda
  # Only the packages of the ISO.
  refresh-installer:
    update: false
  apt:
    fallback: offline-install
  ssh:
    install-server: false
  # Nobody signs in: the access is through Pawaanpu.
  user-data:
    users: []
  late-commands:
    - mkdir -p /run/seed
    - mount -o ro LABEL=CIDATA /run/seed
    - install -m 0755 /run/seed/mottainai-pawaanpu /run/seed/pawaanpuctl /target/usr/bin/
    - install -m 0644 -t /target/etc/systemd/system /run/seed/mottainai-pawaanpu.service /run/seed/pawaanpu-provision.service
    - install -d -m 0755 /target/etc/mottainai-pawaanpu
    - install -d -m 0700 /target/etc/mottainai-pawaanpu/tls
    - install -m 0600 /run/seed/config.yml /target/etc/mottainai-pawaanpu/
    - cp /run/seed/setup.sh /target/root/setup.sh
    - curtin in-target -- sh /root/setup.sh
    - rm /target/root/setup.sh
    - umount /run/seed
    - echo "PAWAANPU IMAGE READY" > /dev/ttyS0
  shutdown: poweroff
```

- **`source`** selects the minimal system.
- **`storage`** uses the whole first disk. Use this file only in a virtual machine.
- **`refresh-installer` and `apt`** make the installation work without a network, with the packages of the ISO.
- **`late-commands`** copy Pawaanpu and its services to the new system, mounted in `/target`. If a command fails, the text `PAWAANPU IMAGE READY` never appears.
- **`users: []`** creates no user, and SSH isn't installed. The only access is Pawaanpu.

The commands to run inside the new system are in a separate script, [`ubuntu/setup.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/iso-test/ubuntu/setup.sh):

```sh
#!/bin/sh
# Executed by the installer inside of the new system.
set -e
useradd --system --shell /usr/sbin/nologin mottainai-pawaanpu
systemctl enable pawaanpu-provision mottainai-pawaanpu
echo ubuntu2404 > /etc/hostname

# The configuration is complete: cloud-init has nothing to do in the machines.
touch /etc/cloud/cloud-init.disabled

# DHCP on any network card. Without one the boot doesn't wait.
rm -f /etc/netplan/*.yaml
cat > /etc/netplan/01-dhcp.yaml <<'EOF'
network:
  version: 2
  ethernets:
    all:
      match: {name: "e*"}
      dhcp4: true
      optional: true
EOF
chmod 600 /etc/netplan/01-dhcp.yaml

# The machines of pawaanpu-hostd have no video card: with the graphical menu,
# that is the default, GRUB would stop them.
mkdir -p /etc/default/grub.d
cat > /etc/default/grub.d/90-pawaanpu.cfg <<'EOF'
GRUB_TIMEOUT=1
GRUB_TERMINAL=console
GRUB_GFXPAYLOAD_LINUX=text
GRUB_CMDLINE_LINUX="console=tty0 console=ttyS0,115200"
EOF
update-grub

# Every machine created from the image gets its own.
truncate -s 0 /etc/machine-id
```

`pawaanpu-provision` takes the certificates from QEMU at every boot, before the daemon starts. The image contains none, so every machine has its own.

### With or without a video card

The machines of `pawaanpu-hostd` have no video card, because nobody looks at their screen. Ubuntu instead configures GRUB with a graphical menu, and without a video card GRUB stops the machine after two seconds. `hostd` then reports `the virtual machine terminated during the boot`.

There are two ways to solve it:

| | Without a video card | With a video card |
| --- | --- | --- |
| Image | GRUB in text mode, as in `setup.sh` | The original GRUB of Ubuntu |
| Flavor | Nothing to add | `args: [-device, VGA]` |
| Ready in our test | 26 seconds | 31 seconds |
| Use it for | The images that you build | The images already made that you can't change, or a system that needs a screen |

We recommend the first one: the menu in text mode works on both types of machine, so the image doesn't depend on the flavor. For the second one, remove these two lines from `setup.sh`:

```sh
GRUB_TERMINAL=console
GRUB_GFXPAYLOAD_LINUX=text
```

[Step 5](#5-create-a-machine) has the flavor for each way.

### The daemon

The configuration of the daemon in the image, [`ubuntu/config.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/iso-test/ubuntu/config.yml), uses vsock:

```yaml
agent:
  name: vm
transports:
  vsock:
    enabled: true
execution:
  user: mottainai-pawaanpu
```

## 3. The steps

`iso-test` starts the ISO and follows the installer with [`ubuntu/install.steps`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/iso-test/ubuntu/install.steps):

```text
# The menu is graphical: c opens the command line of GRUB.
sleep 6
shot menu
press c
sleep 2
type linux /casper/vmlinuz autoinstall console=tty0 console=ttyS0,115200
sleep 5
type initrd /casper/initrd
sleep 10
type boot
wait Linux version
wait subiquity/Install/install
shot install
wait PAWAANPU IMAGE READY
off
```

The ISO starts with GRUB. The test opens its command line with `c` and writes the three commands that start the installer, with the option `autoinstall` and the serial console. The pauses give GRUB the time to read the files.

{{< doc-image "images/pawaanpu/iso/ubuntu-menu.png" "Boot menu of the ISO of Ubuntu Server 24.04.5." "720" "400" >}}
The menu of the ISO, saved by `shot menu`.
{{< /doc-image >}}

[`ubuntu/build.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/iso-test/ubuntu/build.sh) puts everything together:

```sh
#!/bin/sh
# Creates the image of a virtual machine with Ubuntu 24.04 and mottainai-pawaanpu:
# build.sh <iso> <directory with the binaries and the services> <image>
set -e
iso=$1 files=$2 image=$3 dir=$(dirname "$0")

# The disk of the answers: the installer looks for its label.
rm -rf seed
mkdir seed
cp "$files"/* "$dir/user-data" "$dir/setup.sh" "$dir/config.yml" seed/
: > seed/meta-data
xorriso -as mkisofs -quiet -V CIDATA -J -r -o seed.iso seed 2>/dev/null

rm -f disk.qcow2
python3 "$dir/../iso-test" --out results --iso "$iso" --data seed.iso --disk disk.qcow2 --disk-size 10G \
	--memory 4096 --timeout 1200 --steps "$dir/install.steps"

# Only the blocks in use, compressed.
qemu-img convert -c -O qcow2 disk.qcow2 "$image"
rm disk.qcow2
qemu-img info "$image"
```

## 4. Build the image

From the sources of Pawaanpu, collect the files to install in the image:

```console
$> mkdir files
$> cp mottainai-pawaanpu pawaanpuctl files/
$> cp contrib/systemd/mottainai-pawaanpu.service contrib/systemd/pawaanpu-provision.service files/
```

Start the build on the node:

```console
$> ws=$(pawaanpuctl workspace create ubuntu2404-image)
$> pawaanpuctl upload $ws integrations/examples/iso-test .
$> pawaanpuctl upload $ws files files
$> pawaanpuctl run --name ubuntu2404-image $ws -- sh ubuntu/build.sh /srv/iso/ubuntu-24.04.5-live-server-amd64.iso files ubuntu2404-pawaanpu.qcow2
ok     6.0s sleep 6
ok     0.0s shot menu
ok     0.0s press c
ok     2.0s sleep 2
ok     3.6s type linux /casper/vmlinuz autoinstall console=tty0 console=ttyS0,115200
ok     5.0s sleep 5
ok     1.2s type initrd /casper/initrd
ok    10.0s sleep 10
ok     0.3s type boot
ok     4.9s wait Linux version
ok    87.8s wait subiquity/Install/install
ok     0.1s shot install
ok   163.6s wait PAWAANPU IMAGE READY
ok     8.6s off 
PASSED in 293.2s
image: ubuntu2404-pawaanpu.qcow2
file format: qcow2
virtual size: 10 GiB (10737418240 bytes)
disk size: 1.25 GiB
cluster_size: 65536
...
```

Download the image and the log of the installer:

```console
$> pawaanpuctl fetch $ws ubuntu2404-pawaanpu.qcow2 ubuntu2404-pawaanpu.qcow2
$> pawaanpuctl fetch $ws results results
$> pawaanpuctl workspace remove $ws
```

## 5. Create a machine

On the host with `pawaanpu-hostd`, copy the image and add a flavor to its configuration. The guide [Virtual machines on request](../getting-started/vm-flavors.md) shows the rest of the file and the certificates:

**Without a video card**, for the image of this page:

```yaml
flavors:
  ubuntu2404:
    type: qemu
    description: Ubuntu Server 24.04.5
    labels: {os: ubuntu2404}
    qemu:
      image: /var/lib/pawaanpu-hostd/images/ubuntu2404-pawaanpu.qcow2
      cpus: 2
      memory: 2048
manage:
  access:
    - users: [alice]
      flavors: [ubuntu2404]
```

**With a video card**, for an image with the graphical GRUB. Only `args` changes:

```yaml
flavors:
  ubuntu2404:
    type: qemu
    description: Ubuntu Server 24.04.5
    labels: {os: ubuntu2404}
    qemu:
      image: /var/lib/pawaanpu-hostd/images/ubuntu2404-graphical.qcow2
      cpus: 2
      memory: 2048
      args: [-device, VGA]
manage:
  access:
    - users: [alice]
      flavors: [ubuntu2404]
```

The video card exists only inside the machine: `hostd` opens no window and no VNC port.

Restart `pawaanpu-hostd`, then create a machine. The command returns when the daemon inside answers. This is the first way:

```console
$> pawaanpuctl guest flavors
FLAVOR      TYPE  ARCH   CPUS  MEMORY    NETWORK  DESCRIPTION
ubuntu2404  qemu  amd64  2     2048 MiB  none     Ubuntu Server 24.04.5
$> time vm=$(pawaanpuctl guest create ubuntu2404 --ttl 30m)

real	0m25.942s
user	0m0.011s
sys	0m0.017s
$> pawaanpuctl guest list
ID                   STATE    HEALTHY  OWNER  EXPIRES              CPU     DISK         ACTIONS
ubuntu2404-6996e7ca  running  true     alice  2026-12-31 09:12:02  1.28/2  4.5/9.7 GiB  drain,undrain,renew,share,destroy
```

## 6. Check the system

```console
$> mkdir empty
$> pawaanpuctl --guest $vm run --workspace-from empty -- cat /etc/os-release | head -1
PRETTY_NAME="Ubuntu 24.04.5 LTS"
$> pawaanpuctl --guest $vm run --workspace-from empty -- uname -r
6.8.0-139-generic
$> pawaanpuctl --guest $vm run --workspace-from empty -- systemctl --failed --no-legend
$> pawaanpuctl --guest $vm run --workspace-from empty -- df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2       9.8G  4.1G  5.3G  44% /
$> pawaanpuctl guest destroy $vm
```

The boot is complete, no service failed and the daemon started by itself. With `destroy` the machine disappears, the image doesn't change.

## Adapt it

- **More packages:** without a network only those of the ISO are available. To install others, add `--network` to `iso-test` in `build.sh` and the section `packages` to `user-data`.
- **More space:** change `--disk-size` in `build.sh`.
- **Updates:** the image contains the versions of the ISO. The commands don't run as root, so they can't update it: build a new image when a new ISO comes out.
- **Other versions:** the same files are a starting point for the other releases of Ubuntu Server. We tried only 24.04.5 with BIOS and without a network.

If the build stops, read `results/console.log` and look at `results/failed.png`.
