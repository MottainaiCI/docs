---
title: "Run a node in a virtual machine without vsock"
linkTitle: "3b. Without vsock"
---

Follow this guide only if `/dev/vhost-vsock` isn't available, for example on a shared server. If it is, use [the guide with vsock](virtual-machine.md), which needs no network and no ports. In an Incus or LXD container, first try to [add the device with a profile](../virtual-machines.md#run-qemu-in-an-incus-or-lxd-container).

Without vsock, the only way into the machine is its network. The daemon listens on TCP, and QEMU forwards three ports of your computer to it. QEMU only carries the connection: TLS, sign-in, workspaces and commands are still between `pawaanpuctl` and `mottainai-pawaanpu`.

{{< modules "The path of a command, without vsock" >}}
columns: 3
zones:
  - {title: Your computer, at: [1, 1, 2, 1]}
  - {title: Virtual machine, at: [3, 1, 3, 2]}
nodes:
  - {id: cli, title: pawaanpuctl, detail: [Certificate of alice], at: [1, 1]}
  - {id: q, title: QEMU port forwarding, detail: ["127.0.0.1", "18443, 18444, 18445"], at: [2, 1]}
  - {id: d, title: mottainai-pawaanpu, detail: ["TCP listener", "8443, 8444, 8445"], at: [3, 1], main: true}
  - {id: ws, title: Workspace, detail: [Your commands], at: [3, 2]}
edges:
  - {from: cli, to: q, text: TLS}
  - {from: q, to: d, text: TLS}
  - {from: d, to: ws}
{{< /modules >}}

The three ports are the [three planes](../architecture.md#three-planes): control, data and events. This guide is complete: you don't need the previous ones.

## 1. Check your computer

You need Linux on an AMD64 computer, QEMU, `xorriso` and `curl`. On Macaroni OS, `xorriso` is in the package `libisoburn`:

```console
$> sudo anise install app-emulation/qemu dev-libs/libisoburn net-misc/curl
```

On another distribution, install the packages that contain `qemu-system-x86_64`, `qemu-img` and `xorriso`.

```console
$> ls -l /dev/kvm
crw-rw-rw- 1 root root 10, 232 Dec 29 21:34 /dev/kvm
```

If you can't open `/dev/kvm`, QEMU emulates the processor. Everything works, but the machine takes minutes to start.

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
$> mkdir -p ~/pawaanpu-vm-tcp && cd ~/pawaanpu-vm-tcp
$> export IMG=generic_alpine-3.24.1-x86_64-bios-tiny-r0.qcow2
$> curl -fO https://dl-cdn.alpinelinux.org/alpine/v3.24/releases/cloud/$IMG
$> curl -fO https://dl-cdn.alpinelinux.org/alpine/v3.24/releases/cloud/$IMG.sha512
$> echo "$(cat $IMG.sha512)  $IMG" | sha512sum -c
generic_alpine-3.24.1-x86_64-bios-tiny-r0.qcow2: OK
```

## 4. Create the image with the daemon

Alpine runs a script at its first start. This one installs the daemon, configures it to admit only `alice` on TCP and shuts the machine down. First, collect the files:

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
    enabled: false
  tcp:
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

Your computer and the machine recognize each other through certificates. Create a certificate authority, a certificate for the client `alice` and one for the machine `vm1`, valid for the address that you will connect to:

```console
$> pawaanpuctl pki -d pki ca
$> pawaanpuctl pki -d pki client alice
$> pawaanpuctl pki -d pki server vm1 127.0.0.1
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
  -nic user,model=virtio-net-pci,restrict=on,hostfwd=tcp:127.0.0.1:18443-:8443,hostfwd=tcp:127.0.0.1:18444-:8444,hostfwd=tcp:127.0.0.1:18445-:8445 \
  -fw_cfg name=$P/server.crt,file=pki/vm1.crt \
  -fw_cfg name=$P/server.key,file=pki/vm1.key \
  -fw_cfg name=$P/ca.crt,file=pki/ca.crt
EOF
$> sh start-vm.sh
```

| Part | What it does |
| --- | --- |
| `qemu-img create -b` | Creates a disk that stores only the differences from the image. The image never changes. |
| `hostfwd=tcp:127.0.0.1:18443-:8443` | Forwards port 18443 of your computer to port 8443 of the machine, the control plane. The other two are data and events. |
| `127.0.0.1` | Only programs on your computer can connect. |
| `restrict=on` | The machine can't open connections to the network or to your computer. |
| `-fw_cfg` | Gives the certificates to the machine. The daemon installs them before it starts. |

## 7. Connect

Tell `pawaanpuctl` where the machine is and who you are:

```console
$> export PAWAANPU_ENDPOINT=tcp:127.0.0.1 PAWAANPU_PORTS=18443,18444,18445
$> export PAWAANPU_CERT=pki/alice.crt PAWAANPU_KEY=pki/alice.key PAWAANPU_CA=pki/ca.crt
```

Wait until the daemon answers, a few seconds with KVM, then ask for its description. The second line describes the machine:

```console
$> until pawaanpuctl health > /dev/null 2>&1; do sleep 1; done
$> pawaanpuctl info
{"name":"vm","instance_id":"run-ef6a785bf84ef0b5168b","version":"0.1.0","started_at":"2026-12-29T21:42:19.568785961Z"}
{"hostname":"localhost","os":"linux","arch":"amd64","kernel":"6.18.35-0-virt","cpus":2,"memory_total":"1018744832","memory_available":"850690048","disk_total":"2005376000","disk_available":"1762915328"}
{"protocol_version":"1.0","compressions":["COMPRESSION_NONE","COMPRESSION_GZIP","COMPRESSION_ZSTD"],"default_compression":"COMPRESSION_ZSTD","transports":["tcp","unix"],"features":["pty","secrets","archives","files","event-replay","isolation"],"chunk_size":262144,"max_compressed_size":"8589934592","max_extracted_size":"34359738368"}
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

The three ports are open only on `127.0.0.1` of your computer, and they belong to QEMU:

```console
$> ss -ltn | grep 1844
LISTEN 0      1          127.0.0.1:18443      0.0.0.0:*
LISTEN 0      1          127.0.0.1:18444      0.0.0.0:*
LISTEN 0      1          127.0.0.1:18445      0.0.0.0:*
```

The machine can't reach other addresses:

```console
$> pawaanpuctl run $ws -- wget -T 5 -q -O - http://1.1.1.1 || echo "No network"
wget: can't connect to remote host (1.1.1.1): Network unreachable
No network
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
$> cd && rm -r ~/pawaanpu-vm-tcp
```

## If something doesn't work

| Symptom | What to check |
| --- | --- |
| `PAWAANPU IMAGE READY` doesn't appear | The last messages on the terminal. Stop QEMU with Ctrl-C and repeat step 4 from `cp $IMG pawaanpu.qcow2`. |
| QEMU reports `Could not set up host forwarding rule` | Another program uses one of the ports. Change the three numbers in `start-vm.sh` and in `PAWAANPU_PORTS`. |
| The machine never answers | Run `pawaanpuctl health` to see the error. Add `-serial file:vm1.log` to `start-vm.sh` to save the messages of the kernel. |
| `certificate signed by unknown authority` | The machine started with the certificates of another `pki` directory. Stop it, delete `vm1.qcow2` and start it again. |

## Next steps

- [Get a new virtual machine for each Mottainai CI task](mottainai-ci.md#5-use-a-new-virtual-machine-for-each-task) with this image. Add `mottainai-agent` to `allowed` in step 4.
- [Isolate the workspaces](../isolation.md) inside the machine.
- See [how images, certificates and transports work](../virtual-machines.md).
