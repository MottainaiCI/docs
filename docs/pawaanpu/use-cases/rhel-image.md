---
title: "Build a RHEL 9 image from its ISO"
linkTitle: "RHEL 9 image from the ISO"
---

This use case starts from the installation DVD of Red Hat Enterprise Linux 9.2 and ends with a virtual machine that you create with one command. A node installs the system without questions and returns a qcow2 image where `mottainai-pawaanpu` starts at boot. Then [`pawaanpu-hostd`](../getting-started/vm-flavors.md) uses the image as a flavor.

{{< modules "From the DVD to a new machine" >}}
columns: 3
zones:
  - {title: "Node, with mottainai-pawaanpu", at: [1, 1, 3, 1]}
  - {title: "Host, with pawaanpu-hostd", at: [1, 2, 3, 2]}
nodes:
  - {id: iso, title: DVD of RHEL 9.2, detail: [Not modified], at: [1, 1]}
  - {id: q, title: Text installer, detail: [Anaconda in QEMU, 8 minutes], at: [2, 1], main: true}
  - {id: img, title: rhel9-pawaanpu.qcow2, detail: [899 MiB, Without certificates], at: [3, 1]}
  - {id: f, title: Flavor rhel9, detail: [CPU and memory], at: [3, 2]}
  - {id: vm, title: New machine, detail: [Ready in 17 seconds], at: [2, 2], main: true}
  - {id: r, title: pawaanpuctl, detail: [Commands and files], at: [1, 2]}
edges:
  - {from: iso, to: q}
  - {from: q, to: img}
  - {from: img, to: f}
  - {from: f, to: vm}
  - {from: r, to: vm, both: true}
{{< /modules >}}

The times are those of our node, with 8 CPUs and KVM. The files of this page are in [`integrations/examples/iso-test/rhel`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/examples/iso-test/rhel).

## How the installer works alone

The installer of RHEL, Anaconda, has a text mode and can read all the answers from a **kickstart** file. It looks for a file named `ks.cfg` on any disk with the label `OEMDRV`. So the DVD stays as it is, and a second small disk contains the answers and the programs to add:

| Disk of the machine | Content |
| --- | --- |
| DVD | The installer and the packages. The network isn't needed. |
| `seed.iso`, label `OEMDRV` | `ks.cfg`, `mottainai-pawaanpu`, `pawaanpuctl`, the services and `config.yml` |
| `disk.qcow2` | Empty at the beginning, the image at the end |

## 1. Prepare the node

Prepare it as in [Test an ISO](test-iso.md#1-prepare-the-node), and install `xorriso` too. It needs 4 GiB of free memory and about 5 GB of disk.

Download the DVD from the Red Hat customer portal, verify its checksum there and copy it to the node, where the user of the commands can read it. It's 9 GB, so it isn't uploaded for every build:

```console
$> sudo install -d -m 0755 /srv/iso
$> sudo install -m 0644 rhel-9.2-x86_64-dvd.iso /srv/iso/
```

## 2. The answers for the installer

This is [`rhel/ks.cfg`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/iso-test/rhel/ks.cfg):

```text
# Answers for the installer of RHEL 9: a minimal system with mottainai-pawaanpu.
# Anaconda reads this file by itself from a disk with the label OEMDRV.
text --non-interactive
cdrom
eula --agreed
lang en_US.UTF-8
keyboard us
timezone UTC --utc
network --hostname=rhel9
selinux --enforcing
firewall --enabled
# Nobody signs in: the access is through Pawaanpu.
rootpw --lock
firstboot --disabled
skipx
poweroff

# Only the first disk: the second one contains this file.
ignoredisk --only-use=vda
zerombr
clearpart --all --initlabel
reqpart --add-boot
part / --fstype=xfs --grow
bootloader --timeout=1 --append="console=tty0 console=ttyS0,115200"

%packages
@^minimal-environment
-iwl*-firmware
%end

# Outside of the new system, where the second disk is available.
%post --nochroot --erroronfail
set -e
mkdir -p /mnt/seed
mount -o ro LABEL=OEMDRV /mnt/seed
install -m 0755 /mnt/seed/mottainai-pawaanpu /mnt/seed/pawaanpuctl /mnt/sysimage/usr/bin/
install -m 0644 /mnt/seed/*.service /mnt/sysimage/etc/systemd/system/
install -d -m 0755 /mnt/sysimage/etc/mottainai-pawaanpu
install -d -m 0700 /mnt/sysimage/etc/mottainai-pawaanpu/tls
install -m 0600 /mnt/seed/config.yml /mnt/sysimage/etc/mottainai-pawaanpu/
umount /mnt/seed
%end

# Inside of the new system.
%post --erroronfail
set -e
useradd --system --shell /sbin/nologin mottainai-pawaanpu
restorecon -R /usr/bin /etc/systemd/system /etc/mottainai-pawaanpu
systemctl enable pawaanpu-provision mottainai-pawaanpu
systemctl disable sshd
# Every machine created from the image gets its own.
truncate -s 0 /etc/machine-id
echo "PAWAANPU IMAGE READY" > /dev/ttyS0
%end
```

- **`ignoredisk` and `clearpart`** delete everything on the first disk. Use this file only in a virtual machine.
- **The first `%post`** copies the files from the second disk, the second one configures the new system.
- **`pawaanpu-provision`** takes the certificates from QEMU at every boot, before the daemon starts. The image contains none, so every machine has its own.
- **`--erroronfail`** stops the installation if a command fails, and the text `PAWAANPU IMAGE READY` never appears.
- **The root password is locked** and SSH is disabled. The only access is Pawaanpu.

The configuration of the daemon in the image, [`rhel/config.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/iso-test/rhel/config.yml), uses vsock:

```yaml
agent:
  name: vm
transports:
  vsock:
    enabled: true
execution:
  user: mottainai-pawaanpu
```

If your flavor uses `transport: tcp`, enable `tcp` here, and in `ks.cfg` replace the line of the firewall with `firewall --enabled --port=8443:tcp,8444:tcp,8445:tcp`.

## 3. The steps

`iso-test` starts the DVD and follows the installer with [`rhel/install.steps`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/iso-test/rhel/install.steps):

```text
# The menu is graphical: Esc opens the prompt of ISOLINUX.
sleep 6
shot menu
press esc
sleep 2
type linux inst.text console=tty0 console=ttyS0,115200
wait Starting installer
wait Installing
shot install
wait PAWAANPU IMAGE READY
off
```

The menu of the DVD is graphical, so the test uses the keyboard to open the prompt. `inst.text` selects the text installer, and `console=ttyS0` sends its messages to the serial console, where the steps read them.

{{< doc-image "images/pawaanpu/iso/rhel-menu.png" "Boot menu of the installation DVD of Red Hat Enterprise Linux 9.2." "640" "480" >}}
The menu of the DVD, saved by `shot menu`.
{{< /doc-image >}}

[`rhel/build.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/iso-test/rhel/build.sh) puts everything together:

```sh
#!/bin/sh
# Creates the image of a virtual machine with RHEL 9 and mottainai-pawaanpu:
# build.sh <iso> <directory with the binaries and the services> <image>
set -e
iso=$1 files=$2 image=$3 dir=$(dirname "$0")

# The disk of the answers: Anaconda looks for its label.
rm -rf seed
mkdir seed
cp "$files"/* "$dir/ks.cfg" "$dir/config.yml" seed/
xorriso -as mkisofs -quiet -V OEMDRV -J -r -o seed.iso seed 2>/dev/null

rm -f disk.qcow2
python3 "$dir/../iso-test" --out results --iso "$iso" --data seed.iso --disk disk.qcow2 --disk-size 10G \
	--memory 4096 --timeout 1200 --steps "$dir/install.steps"

# Only the blocks in use, compressed.
qemu-img convert -c -O qcow2 disk.qcow2 "$image"
rm disk.qcow2
qemu-img info "$image"
```

## 4. Build the image

From the sources of Pawaanpu, collect the files to install in the image. They're static programs, so they also run on RHEL:

```console
$> mkdir files
$> cp mottainai-pawaanpu pawaanpuctl files/
$> cp contrib/systemd/mottainai-pawaanpu.service contrib/systemd/pawaanpu-provision.service files/
```

Start the build on the node:

```console
$> ws=$(pawaanpuctl workspace create rhel9-image)
$> pawaanpuctl upload $ws integrations/examples/iso-test .
$> pawaanpuctl upload $ws files files
$> pawaanpuctl run --name rhel9-image $ws -- sh rhel/build.sh /srv/iso/rhel-9.2-x86_64-dvd.iso files rhel9-pawaanpu.qcow2
ok     6.0s sleep 6
ok     0.0s shot menu
ok     0.0s press esc
ok     2.0s sleep 2
ok     2.6s type linux inst.text console=tty0 console=ttyS0,115200
ok    54.8s wait Starting installer
ok    36.3s wait Installing
ok     0.1s shot install
ok   351.2s wait PAWAANPU IMAGE READY
ok    13.5s off 
PASSED in 466.6s
image: rhel9-pawaanpu.qcow2
file format: qcow2
virtual size: 10 GiB (10737418240 bytes)
disk size: 899 MiB
cluster_size: 65536
...
```

The machine has a disk of 10 GB, but the file contains only the blocks in use. Download the image and the log of the installer:

```console
$> pawaanpuctl fetch $ws rhel9-pawaanpu.qcow2 rhel9-pawaanpu.qcow2
$> pawaanpuctl fetch $ws results results
$> pawaanpuctl workspace remove $ws
```

Don't start the image by itself: it's the model of the next machines.

## 5. Create a machine

On the host with `pawaanpu-hostd`, copy the image and add a flavor to its configuration. The guide [Virtual machines on request](../getting-started/vm-flavors.md) shows the rest of the file and the certificates:

```yaml
flavors:
  rhel9:
    type: qemu
    description: Red Hat Enterprise Linux 9.2
    labels: {os: rhel9}
    qemu:
      image: /var/lib/pawaanpu-hostd/images/rhel9-pawaanpu.qcow2
      cpus: 2
      memory: 2048
manage:
  access:
    - users: [alice]
      flavors: [rhel9]
```

Restart `pawaanpu-hostd`, then create a machine. The command returns when the daemon inside answers:

```console
$> pawaanpuctl guest flavors
FLAVOR  TYPE  ARCH   CPUS  MEMORY    NETWORK  DESCRIPTION
rhel9   qemu  amd64  2     2048 MiB  none     Red Hat Enterprise Linux 9.2
$> time vm=$(pawaanpuctl guest create rhel9 --ttl 30m)

real	0m16.686s
user	0m0.009s
sys	0m0.020s
$> pawaanpuctl guest list
ID              STATE    HEALTHY  OWNER  EXPIRES              CPU     DISK         ACTIONS
rhel9-453bcf00  running  true     alice  2026-12-31 09:11:47  0.08/2  1.1/9.0 GiB  drain,undrain,renew,share,destroy
```

## 6. Check the system

```console
$> mkdir empty
$> pawaanpuctl --guest $vm run --workspace-from empty -- cat /etc/redhat-release
Red Hat Enterprise Linux release 9.2 (Plow)
$> pawaanpuctl --guest $vm run --workspace-from empty -- uname -r
5.14.0-284.11.1.el9_2.x86_64
$> pawaanpuctl --guest $vm run --workspace-from empty -- getenforce
Enforcing
$> pawaanpuctl --guest $vm run --workspace-from empty -- systemctl --failed --no-legend
$> pawaanpuctl --guest $vm run --workspace-from empty -- df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2       9.0G  1.2G  7.9G  13% /
$> pawaanpuctl guest destroy $vm
```

SELinux is active, no service failed and the daemon started at boot. With `destroy` the machine disappears, the image doesn't change.

## Adapt it

- **More packages:** add them to `%packages`. All those of the DVD are available, without a network.
- **More space:** change `--disk-size` in `build.sh`. The option `disk` of a flavor makes the disk bigger, but not the partition inside.
- **Packages after the installation:** the system isn't registered. Register it with `subscription-manager`, or use a repository of yours, with `network: user` in the flavor.
- **License:** the image contains RHEL. Your subscription tells who can use it: don't publish it.
- **Other versions:** the same files are a starting point for the systems with Anaconda, such as AlmaLinux, Rocky Linux and CentOS Stream. We tried only RHEL 9.2 with BIOS.

If the build stops, read `results/console.log` and look at `results/failed.png`. A mistake in `ks.cfg` appears there, with the number of the line.
