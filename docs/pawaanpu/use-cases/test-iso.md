---
title: "Test the ISO images of a distribution"
linkTitle: "Test an ISO"
---

You build the ISO of a distribution and want to know if it starts before you publish it. In this guide a node starts it in a virtual machine, checks the system inside and returns the result with logs and screenshots.

{{< modules "Pawaanpu runs the test, not the ISO" >}}
columns: 3
zones:
  - {title: Node, at: [2, 1, 3, 2]}
nodes:
  - {id: c, title: Client or CI, detail: [Sends ISO and steps, Receives the results], at: [1, 1]}
  - {id: d, title: mottainai-pawaanpu, detail: [Workspace, and commands], at: [2, 1], main: true}
  - {id: t, title: iso-test, detail: [Follows the steps, Exit code 0 or 1], at: [2, 2]}
  - {id: q, title: QEMU, detail: [The ISO as it is, BIOS or UEFI], at: [3, 2]}
edges:
  - {from: c, to: d, both: true}
  - {from: d, to: t}
  - {from: t, to: q, both: true}
{{< /modules >}}

Pawaanpu isn't inside the ISO, because you want to test exactly the file that people download. QEMU is a normal command of a workspace, and [`pawaanpu-hostd`](../getting-started/vm-flavors.md) isn't needed: it creates machines that contain the daemon.

## What to test

{{< flow "Four tests, from the ISO to the installed system" >}}
- title: BIOS
  detail: The bootloader, the kernel and the system of the ISO start on an old machine.
- title: UEFI
  detail: The same with the other bootloader. Often only one of the two is broken.
- title: Installation
  detail: The installer completes on an empty disk.
- title: Installed system
  detail: The disk starts alone, without the ISO.
{{< /flow >}}

This page uses Alpine Linux, which is small and completes all four in about one minute. For a system with a desktop, see [Macaroni OS](macaroni-iso.md).

## 1. Prepare the node

The node needs QEMU, Python 3.8 or later and the UEFI firmware for virtual machines, OVMF. The names of the packages depend on the distribution, for example `qemu-system-x86`, `qemu-utils`, `python3` and `ovmf` on Debian.

The user of the commands must be able to use KVM. Without it the test still works, but it's much slower:

```console
$> sudo usermod -aG kvm mottainai-pawaanpu
$> sudo systemctl restart mottainai-pawaanpu
$> pawaanpuctl run --workspace-from . -- sh -c 'test -w /dev/kvm && echo KVM available'
KVM available
```

Use a dedicated node without an [isolation profile](../isolation.md): the isolated workspaces don't see `/dev/kvm`.

## 2. Get the tool and the ISO

[`integrations/examples/iso-test`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/develop/integrations/examples/iso-test) contains the tool `iso-test` and the steps for two distributions. Download the ISO with its checksum in another directory:

```console
$> cd integrations/examples/iso-test
$> mkdir ~/iso
$> U=https://dl-cdn.alpinelinux.org/alpine/v3.24/releases/x86_64
$> curl -fL --output-dir ~/iso -O $U/alpine-virt-3.24.4-x86_64.iso -O $U/alpine-virt-3.24.4-x86_64.iso.sha256
```

## 3. Write the steps

A test is a list of steps, one for each line. This is [`alpine/bios.steps`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/iso-test/alpine/bios.steps):

```text
# SYSLINUX: the console is added by hand, the ISO isn't modified.
wait boot:
send virt console=tty0 console=ttyS0,115200
wait login:
send root
wait localhost:~#
run test -z "$(rc-status --crashed)"
run grep -q 3.24 /etc/alpine-release
shot login
send poweroff
off
```

| Step | What it does |
| --- | --- |
| `wait <regex>` | Waits for a text on the serial console |
| `send <text>`, `key <text>` | Writes on the serial console, with or without Enter |
| `run <command>` | Runs a command in the shell of the system. It must return 0. |
| `type <text>`, `press <keys>` | Uses the keyboard, for the systems without a serial console. `press ctrl-alt-f2` |
| `shot <name>` | Saves the screen in `<name>.png` |
| `sleep <seconds>` | Lets the time pass |
| `off` | Waits for the shutdown |

The first step that fails ends the test. `--timeout` is the limit of each one, 120 seconds if you don't set it.

**The serial console** is the best way to read a system: it's text, so a step can wait for it. Many ISOs use only the screen. Here the test asks for it in the menu of the bootloader, as a person would, and the ISO doesn't change. With UEFI, Alpine uses GRUB, so `alpine/uefi.steps` opens its command line:

```text
# GRUB: c opens its command line.
wait Linux virt
key c
wait grub>
send linux /boot/vmlinuz-virt modules=loop,squashfs,sd-mod,usb-storage quiet console=tty0 console=ttyS0,115200
wait grub>
send initrd /boot/initramfs-virt
wait grub>
send boot
wait login:
send root
wait localhost:~#
run test -d /sys/firmware/efi
run test -z "$(rc-status --crashed)"
shot login
send poweroff
off
```

If you build the ISO, add an entry to its menu with `console=tty0 console=ttyS0,115200`. The kernel needs `CONFIG_SERIAL_8250_CONSOLE=y`.

## 4. Run the tests

[`alpine/test.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/iso-test/alpine/test.sh) verifies the checksum and runs the four tests. All of them run, even if one fails:

```sh
#!/bin/sh
# All the tests of an Alpine virt ISO: test.sh <iso>
# Every test runs also if the previous one failed.
iso=$1 dir=$(dirname "$0") failed=0

check() {
	name=$1; shift
	echo "== $name"
	python3 "$dir/../iso-test" --out "results/$name" "$@" || failed=1
}

sha256sum -c "$iso.sha256" || exit 1
check bios --iso "$iso" --steps "$dir/bios.steps"
check uefi --iso "$iso" --steps "$dir/uefi.steps" --uefi
check install --iso "$iso" --steps "$dir/install.steps" --disk disk.qcow2 --network
check installed --steps "$dir/installed.steps" --disk disk.qcow2
exit $failed
```

Create a workspace, upload the files and start it:

```console
$> ws=$(pawaanpuctl workspace create iso-alpine)
$> pawaanpuctl upload $ws . .
$> pawaanpuctl upload $ws ~/iso .
$> pawaanpuctl run --name iso-test $ws -- sh alpine/test.sh alpine-virt-3.24.4-x86_64.iso
alpine-virt-3.24.4-x86_64.iso: OK
== bios
ok     0.1s wait boot:
ok     0.8s send virt console=tty0 console=ttyS0,115200
ok     7.2s wait login:
ok     0.1s send root
ok     0.0s wait localhost:~#
ok     1.0s run test -z "$(rc-status --crashed)"
ok     1.0s run grep -q 3.24 /etc/alpine-release
ok     0.1s shot login
ok     0.2s send poweroff
ok     2.4s off 
PASSED in 13.1s
== uefi
ok     3.6s wait Linux virt
ok     0.0s key c
ok     0.0s wait grub>
ok     2.2s send linux /boot/vmlinuz-virt modules=loop,squashfs,sd-mod,usb-storage quiet console=tty0 console=ttyS0,115200
ok     0.3s wait grub>
ok     0.6s send initrd /boot/initramfs-virt
ok     0.0s wait grub>
ok     0.1s send boot
ok     3.6s wait login:
ok     0.1s send root
ok     0.0s wait localhost:~#
ok     0.9s run test -d /sys/firmware/efi
ok     1.0s run test -z "$(rc-status --crashed)"
ok     0.0s shot login
ok     0.2s send poweroff
ok     2.5s off 
PASSED in 15.3s
== install
ok     0.1s wait boot:
ok     0.8s send virt console=tty0 console=ttyS0,115200
ok     6.1s wait login:
ok     0.1s send root
ok     0.0s wait localhost:~#
ok     2.2s run ip link set eth0 up && udhcpc -q -i eth0
ok     1.0s run setup-apkrepos -1
ok     9.5s run ERASE_DISKS=/dev/vda setup-disk -m sys /dev/vda
ok     0.2s send poweroff
ok     2.6s off 
PASSED in 22.7s
== installed
ok     5.3s wait login:
ok     0.1s send root
ok     0.0s wait localhost:~#
ok     1.1s run test -z "$(rc-status --crashed)"
ok     1.3s run mount | grep -q '^/dev/vda3 on / type ext4'
ok     0.1s shot installed
ok     0.2s send poweroff
ok     2.6s off 
PASSED in 10.7s
```

`install` needs the network, because this ISO doesn't contain all the packages. `installed` uses the disk written by `install`.

## 5. Collect the results

```console
$> pawaanpuctl fetch $ws results ./results
$> pawaanpuctl workspace remove $ws
```

| File of each test | Content |
| --- | --- |
| `result.json` | Result, duration and the step that failed |
| `console.log` | What the system wrote on the serial console |
| `*.png` | The screens saved by `shot` |
| `failed.png` | The screen at the moment of a failure |
| `qemu.log` | The errors of QEMU |

```json
{
  "passed": true,
  "error": null,
  "seconds": 11.5,
  "firmware": "bios",
  "iso": null,
  "disk": "disk.qcow2"
}
```

This is the screen of the BIOS test, with the entry written by the step `send`:

{{< doc-image "images/pawaanpu/iso/alpine-bios.png" "Alpine Linux started from the ISO with BIOS: the command line of the bootloader and the login prompt." "1280" "800" >}}
Alpine started from the ISO, with BIOS.
{{< /doc-image >}}

## See a failure

With a wrong version in the steps, the test stops there. The command returns 1, and this is what makes a CI task fail:

```console
ok     8.1s wait login:
ok     0.1s send root
ok     0.0s wait localhost:~#
ok     1.1s run test -z "$(rc-status --crashed)"
FAIL   1.0s run grep -q 9.99 /etc/alpine-release: exit code 1
FAILED in 11.6s
```

If the system doesn't start at all, `wait` ends for the timeout. Look at `failed.png`: it shows if the machine stopped at the firmware, at the bootloader or at the kernel. In our tests, for example, the installed Alpine stopped before its bootloader with the machine `q35` and BIOS, but not with `pc`. For this reason `iso-test` uses `pc` with BIOS. Change it with `--machine`.

## 6. Automate it with Mottainai CI

A task of type [`pawaanpu`](../../setup/agents/pawaanpu.md) can test each new ISO. Upload the content of `iso-test` to the namespace `iso-tests` and use it as the input:

```yaml
name: Test the Alpine ISO
project_id: acme/distro
type: pawaanpu
remote: kvm1
queue: iso
timeout: 1800
namespace: iso-tests
artefact_push_filters:
  - /results/
script:
  - cd "$MOTTAINAI_ARTEFACT_PATH"
  - U=https://dl-cdn.alpinelinux.org/alpine/v3.24/releases/x86_64
  - curl -fsSL -O $U/alpine-virt-3.24.4-x86_64.iso -O $U/alpine-virt-3.24.4-x86_64.iso.sha256
  - sh alpine/test.sh alpine-virt-3.24.4-x86_64.iso
```

- **The node downloads the ISO**, so it doesn't pass through the agent.
- **`artefact_push_filters`** keeps logs and screenshots, not the ISO and the disk.
- **When a test fails, the task fails**, but its artefacts are uploaded: you find the screen of the failure there.
- **To publish only good images**, put this task before the one that publishes, in a [pipeline](../../usage/tasksandpipelines.md).

Run one test at a time on small nodes. Each machine uses two CPUs and the memory of `--memory`, 1 GiB if you don't set it.

## Test your distribution

1. Start the ISO by hand and write down what you do: entry of the menu, user, password.
2. Copy the directory of the most similar example and change the steps.
3. Use `wait` where you can, and `sleep` only when no text tells that the system is ready.
4. Add the checks that matter to you with `run`: failed services, version, network, packages.
5. Break something on purpose, to see that the test fails.
