---
title: "Run a node in a virtual machine"
linkTitle: "3. A virtual machine"
---

Create a virtual machine that runs your commands, check it and throw it away. The machine has its own kernel, so it also suits hostile code and tools such as Docker.

QEMU only starts the machine. From then on, `pawaanpuctl` talks to the daemon `mottainai-pawaanpu` inside it through **vsock**, a direct channel between a computer and its virtual machines. The machine needs no network, no SSH and no open ports.

{{< modules "The path of a command" >}}
columns: 3
zones:
  - {title: Your computer, at: [1, 1, 1, 1]}
  - {title: "Virtual machine, without network", at: [2, 1, 3, 1]}
nodes:
  - {id: cli, title: pawaanpuctl, detail: [Certificate of alice], at: [1, 1]}
  - {id: d, title: mottainai-pawaanpu, detail: [vsock address 105, Admits only alice], at: [2, 1], main: true}
  - {id: ws, title: Workspace, detail: [Your commands], at: [3, 1]}
edges:
  - {from: cli, to: d, text: vsock}
  - {from: d, to: ws}
{{< /modules >}}

This guide is complete: you don't need the previous ones. Copy the commands in order, in the same terminal. The **Copy** button leaves out the prompt `$>` and the output.

If your computer has no `/dev/vhost-vsock`, follow [the guide without vsock](virtual-machine-tcp.md).

## 1. Check your computer

You need Linux on an AMD64 computer, QEMU, `xorriso` and `curl`. On Macaroni OS, `xorriso` is in the package `libisoburn`:

```console
$> sudo anise install app-emulation/qemu dev-libs/libisoburn net-misc/curl
```

On another distribution, install the packages that contain `qemu-system-x86_64`, `qemu-img` and `xorriso`.

Load the vsock module and allow your user to open the two devices. The permission lasts until the next restart. In an Incus or LXD container, skip these commands and [add the devices with a profile](../virtual-machines.md#run-qemu-in-an-incus-or-lxd-container) on the host.

```console
$> sudo modprobe vhost_vsock
$> sudo setfacl -m u:$(id -un):rw /dev/kvm /dev/vhost-vsock
$> ls -l /dev/kvm /dev/vhost-vsock
crw-rw-rw- 1 root root 10, 232 Dec 29 21:34 /dev/kvm
crw-rw-rw- 1 root root 10, 241 Dec 29 21:34 /dev/vhost-vsock
```

Without `/dev/kvm`, QEMU emulates the processor: everything works, but the machine takes minutes to start.

## 2. Install Pawaanpu

Install the client for your computer, and the daemon to copy it into the machine. You don't start the daemon on your computer. On Macaroni OS:

```console
$> sudo anise install dev-util/mottainai-pawaanpu dev-util/pawaanpuctl
```

On another distribution, with Go 1.26 or newer and `make`, run this in the directory with the Pawaanpu sources instead. Use `install-openrc` on every distribution: the machine that you create uses OpenRC.

```console
$> make build
$> sudo make install install-openrc
```

## 3. Download a system

Create a working directory and download the cloud image of [Alpine Linux](https://alpinelinux.org/cloud/), about 120 MB:

```console
$> mkdir -p ~/pawaanpu-vm && cd ~/pawaanpu-vm
$> export IMG=generic_alpine-3.24.1-x86_64-bios-tiny-r0.qcow2
$> curl -fO https://dl-cdn.alpinelinux.org/alpine/v3.24/releases/cloud/$IMG
$> curl -fO https://dl-cdn.alpinelinux.org/alpine/v3.24/releases/cloud/$IMG.sha512
$> echo "$(cat $IMG.sha512)  $IMG" | sha512sum -c
generic_alpine-3.24.1-x86_64-bios-tiny-r0.qcow2: OK
```

## 4. Create the image with the daemon

Alpine runs a script at its first start. This one installs the daemon, configures it to admit only `alice` on vsock and shuts the machine down. First, collect the files:

```console
$> mkdir -p seed
$> cp /usr/bin/mottainai-pawaanpu /usr/bin/pawaanpuctl seed/
$> cp /etc/init.d/mottainai-pawaanpu seed/mottainai-pawaanpu.initd
$> cp /etc/conf.d/mottainai-pawaanpu seed/mottainai-pawaanpu.confd
$> echo "instance-id: pawaanpu-image" > seed/meta-data
```

Then create the script. `PAWAANPU_PROVISION` makes each new machine take its certificates from QEMU at boot, so the image contains none. `TIMEOUT` removes the wait of 10 seconds before each boot.

```console
$> cat > seed/user-data <<'EOF'
#!/bin/sh
exec > /dev/ttyS0 2>&1
set -e
mkdir -p /media/seed
mount -o ro /dev/vdb /media/seed
cd /media/seed
install -m 0755 mottainai-pawaanpu pawaanpuctl /usr/bin/
install -m 0755 mottainai-pawaanpu.initd /etc/init.d/mottainai-pawaanpu
install -m 0644 mottainai-pawaanpu.confd /etc/conf.d/mottainai-pawaanpu
echo 'PAWAANPU_PROVISION="yes"' >> /etc/conf.d/mottainai-pawaanpu
addgroup -S mottainai-pawaanpu
adduser -S -D -H -s /sbin/nologin -G mottainai-pawaanpu mottainai-pawaanpu
install -d -m 0755 /etc/mottainai-pawaanpu
install -d -m 0700 /etc/mottainai-pawaanpu/tls
cat > /etc/mottainai-pawaanpu/config.yml <<'CONFIG'
agent:
  name: vm
transports:
  vsock:
    enabled: true
    access:
      allowed: [alice]
execution:
  user: mottainai-pawaanpu
CONFIG
sed -i 's/^TIMEOUT .*/TIMEOUT 1/' /boot/extlinux.conf
rc-update del sshd default
rc-update add mottainai-pawaanpu default
echo "PAWAANPU IMAGE READY"
poweroff
EOF
```

Pack the files in a small disk and start the machine once. It prints the messages of the boot, then `PAWAANPU IMAGE READY`, and stops by itself. With KVM it takes about 20 seconds.

```console
$> xorriso -as mkisofs -quiet -V cidata -J -r -o seed.iso seed
$> cp $IMG pawaanpu.qcow2
$> qemu-img resize -q pawaanpu.qcow2 2G
$> qemu-system-x86_64 -machine pc -accel kvm -accel tcg -cpu max -smp 2 -m 1024 \
  -display none -serial stdio -nic none \
  -drive file=pawaanpu.qcow2,if=virtio \
  -drive file=seed.iso,format=raw,if=virtio,readonly=on
```

`pawaanpu.qcow2` is now the image. You create it once and use it for every machine.

## 5. Create the certificates

Your computer and the machine recognize each other through certificates. Create a certificate authority, a certificate for the client `alice` and one for the machine `vm1`:

```console
$> pawaanpuctl pki -d pki ca
$> pawaanpuctl pki -d pki client alice
$> pawaanpuctl pki -d pki server vm1
$> ls pki
alice.crt
alice.key
ca.crt
ca.key
vm1.crt
vm1.key
```

| File | Used by |
| --- | --- |
| `alice.crt`, `alice.key` | `pawaanpuctl`, to prove that you are `alice` |
| `vm1.crt`, `vm1.key` | The machine, to prove that it is the right one |
| `ca.crt` | Both, to verify the other |
| `ca.key` | Only you, to create new certificates. Never copy it. |

## 6. Start the machine

Save the start command in a script, because you will use it again:

```console
$> cat > start-vm.sh <<'EOF'
#!/bin/sh
set -e
P=opt/org.mottainai.pawaanpu
qemu-img create -q -f qcow2 -b pawaanpu.qcow2 -F qcow2 vm1.qcow2
qemu-system-x86_64 -machine pc -accel kvm -accel tcg -cpu max -smp 2 -m 1024 \
  -display none -daemonize -pidfile vm1.pid \
  -drive file=vm1.qcow2,if=virtio \
  -nic none -device vhost-vsock-pci,guest-cid=105 \
  -fw_cfg name=$P/server.crt,file=pki/vm1.crt \
  -fw_cfg name=$P/server.key,file=pki/vm1.key \
  -fw_cfg name=$P/ca.crt,file=pki/ca.crt
EOF
$> sh start-vm.sh
```

| Part | What it does |
| --- | --- |
| `qemu-img create -b` | Creates a disk that stores only the differences from the image. The image never changes. |
| `-nic none` | The machine has no network card. |
| `guest-cid=105` | The vsock address of the machine. Use a different number, from 3, for each machine. |
| `-fw_cfg` | Gives the certificates to the machine. The daemon installs them before it starts. |

## 7. Connect

Tell `pawaanpuctl` where the machine is and who you are:

```console
$> export PAWAANPU_ENDPOINT=vsock:105
$> export PAWAANPU_CERT=pki/alice.crt PAWAANPU_KEY=pki/alice.key PAWAANPU_CA=pki/ca.crt
```

Wait until the daemon answers, a few seconds with KVM, then ask for its description. The second line describes the machine:

```console
$> until pawaanpuctl health > /dev/null 2>&1; do sleep 1; done
$> pawaanpuctl info
{"name":"vm","instance_id":"run-a174a75eb71e10613c43","version":"0.1.0","started_at":"2026-12-29T21:42:13.053922817Z"}
{"hostname":"localhost","os":"linux","arch":"amd64","kernel":"6.18.35-0-virt","cpus":2,"memory_total":"1018744832","memory_available":"831971328","disk_total":"2005376000","disk_available":"1762926592"}
{"protocol_version":"1.0","compressions":["COMPRESSION_NONE","COMPRESSION_GZIP","COMPRESSION_ZSTD"],"default_compression":"COMPRESSION_ZSTD","transports":["vsock","unix"],"features":["pty","secrets","archives","files","event-replay","isolation"],"chunk_size":262144,"max_compressed_size":"8589934592","max_extracted_size":"34359738368"}
```

## 8. Run a command in the machine

Create a small project that records where it ran. Then create a workspace, upload the project, run it and download the result:

```console
$> mkdir -p hello
$> echo 'echo "Built on kernel $(uname -r) by $(id -un)" > result.txt' > hello/build.sh
$> ws=$(pawaanpuctl workspace create hello)
$> pawaanpuctl upload $ws ./hello src
$> pawaanpuctl run $ws -- sh -c "cd src && sh build.sh"
$> pawaanpuctl fetch $ws src/result.txt ./result.txt
$> cat result.txt
Built on kernel 6.18.35-0-virt by mottainai-pawaanpu
```

Compare it with the kernel of your computer. They differ, so the command ran in the machine:

```console
$> uname -r
6.12.45-macaroni
```

## 9. Check the access

The machine has only its internal loopback interface, `lo`, so the commands can't reach any network:

```console
$> pawaanpuctl run $ws -- ip -o link
1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN qlen 1000\    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00
```

QEMU opened no port on your computer. Other virtual machines, if you have any, would appear here:

```console
$> sudo ss -ltnp | grep qemu || echo "No ports"
No ports
```

A client without a certificate that you admitted is refused. Create one for `bob` and try:

```console
$> pawaanpuctl pki -d pki client bob
$> PAWAANPU_CERT=pki/bob.crt PAWAANPU_KEY=pki/bob.key pawaanpuctl info
ERROR: client not authorized
```

## 10. Throw it away and start again

Leave a file in the machine, then stop it and delete its disk:

```console
$> pawaanpuctl run $ws -- touch /tmp/left-behind
$> pawaanpuctl run $ws -- ls /tmp
left-behind
$> kill $(cat vm1.pid)
$> rm vm1.qcow2
```

Start a new one from the same image. The workspace and the file are gone:

```console
$> sh start-vm.sh
$> until pawaanpuctl health > /dev/null 2>&1; do sleep 1; done
$> pawaanpuctl workspace list
ID  NAME  OWNER  ISOLATION  CREATED
$> pawaanpuctl run --workspace-from ./hello -- ls /tmp/left-behind
ls: /tmp/left-behind: No such file or directory
```

When you have finished, stop it and remove the directory:

```console
$> kill $(cat vm1.pid)
$> cd && rm -r ~/pawaanpu-vm
```

## If something doesn't work

| Symptom | What to check |
| --- | --- |
| `PAWAANPU IMAGE READY` doesn't appear | The last messages on the terminal. Stop QEMU with Ctrl-C and repeat step 4 from `cp $IMG pawaanpu.qcow2`. |
| QEMU reports `vhost-vsock: unable to set guest cid` | Another machine uses 105. Change the number in `start-vm.sh` and in `PAWAANPU_ENDPOINT`. |
| QEMU can't open `/dev/vhost-vsock` | Repeat step 1. In a container, [add the device with a profile](../virtual-machines.md#run-qemu-in-an-incus-or-lxd-container). |
| The machine never answers | Run `pawaanpuctl health` to see the error. Add `-serial file:vm1.log` to `start-vm.sh` to save the messages of the kernel. |
| `certificate signed by unknown authority` | The machine started with the certificates of another `pki` directory. Stop it, delete `vm1.qcow2` and start it again. |

## Next steps

- [Get a new virtual machine for each Mottainai CI task](mottainai-ci.md#5-use-a-new-virtual-machine-for-each-task) with this image. Add `mottainai-agent` to `allowed` in step 4.
- [Isolate the workspaces](../isolation.md) inside the machine.
- See [how images, certificates and transports work](../virtual-machines.md).
