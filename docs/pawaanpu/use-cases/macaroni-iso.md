---
title: "Test the Macaroni OS live ISO"
linkTitle: "Macaroni OS live ISO"
---

This test starts the Xfce live ISO of [Macaroni OS](https://www.macaronios.org), signs in and checks the system, with BIOS and UEFI. It uses the same tool as [Test the ISO images of a distribution](test-iso.md): prepare the node and get `iso-test` as described there. Here the difference is the desktop, which needs a keyboard and a screen.

{{< flow "What the test does" >}}
- title: Bootloader
  detail: Saves the menu and starts the default entry, like a user.
- title: Sign-in
  detail: Waits for the login screen and signs in to Xfce with the keyboard.
- title: Checks
  detail: Opens a shell on the serial port from a text console and runs the commands.
- title: Desktop
  detail: Waits for the panel, saves the screen and shuts down.
{{< /flow >}}

## 1. Download the ISO

```console
$> mkdir ~/macaroni
$> U=https://macaronios.mirror.garr.it/iso/iso-macaroni-funtoo-xfce-25.09
$> curl -fL --output-dir ~/macaroni -O $U/Macaroni-Phoenix-Xfce-25.09.iso -O $U/Macaroni-Phoenix-Xfce-25.09.iso.sha256
```

The ISO is 2.3 GB. Each machine uses 4 GiB of memory and the two tests run at the same time, so the node needs 8 GiB free.

## 2. The steps

The bootloaders are different, so each firmware has its file. With BIOS it's SYSLINUX, in [`macaroni/bios.steps`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/iso-test/macaroni/bios.steps):

```text
# SYSLINUX, with the default entry.
wait boot:
sleep 1
shot menu
send
# The entry has vga=ask: without a key the kernel waits 30 seconds.
sleep 8
press spc
```

With UEFI it's systemd-boot, in [`macaroni/uefi.steps`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/iso-test/macaroni/uefi.steps):

```text
# systemd-boot, with the default entry.
wait Boot in
sleep 1
shot menu
send
```

From there on the two tests are the same, in [`macaroni/live.steps`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/iso-test/macaroni/live.steps):

```text
# The kernel doesn't write on the serial port: the desktop needs a fixed time.
sleep 60
shot login
type macaroni\tmacaroni
sleep 5

# From a text console, open a shell of root on the serial port.
press ctrl-alt-f2
sleep 2
type macaroni
sleep 2
type macaroni
sleep 2
type sudo setsid -f agetty -a root -L 115200 ttyS0 dumb
wait macaroni-phoenix.*#
shot console

run grep PRETTY_NAME /etc/os-release && uname -r
run test -z "$(rc-status --crashed)"
# The plugins of the panel are the last part of the desktop.
run timeout 60 sh -c 'until pgrep panel-; do sleep 1; done'

# The desktop is on the seventh console.
press ctrl-alt-f7
sleep 12
shot desktop
send poweroff
off
```

**Why the serial port is opened later.** The kernel of this ISO is built without `CONFIG_SERIAL_8250_CONSOLE`, so it doesn't write its messages there, also with the entry `console` of the menu. But the port exists. After the first sign-in, `agetty` opens a shell on it, and the rest of the test uses `run` as with Alpine.

The user of the live system is `macaroni`, with the password `macaroni`. In `type`, `\t` is the key Tab that moves to the next field.

## 3. Run it

```console
$> cd integrations/examples/iso-test
$> ws=$(pawaanpuctl workspace create iso-macaroni)
$> pawaanpuctl upload $ws . .
$> pawaanpuctl upload $ws ~/macaroni .
$> pawaanpuctl run --name iso-test $ws -- sh macaroni/test.sh Macaroni-Phoenix-Xfce-25.09.iso
Macaroni-Phoenix-Xfce-25.09.iso: OK
== bios
ok     0.2s wait boot:
ok     1.0s sleep 1
ok     0.0s shot menu
ok     0.1s send 
ok     8.0s sleep 8
ok     0.0s press spc
ok    60.1s sleep 60
ok     0.3s shot login
ok     0.9s type macaroni\tmacaroni
ok     5.0s sleep 5
ok     0.0s press ctrl-alt-f2
ok     2.0s sleep 2
ok     0.5s type macaroni
ok     2.0s sleep 2
ok     0.5s type macaroni
ok     2.0s sleep 2
ok     2.7s type sudo setsid -f agetty -a root -L 115200 ttyS0 dumb
ok     1.6s wait macaroni-phoenix.*#
ok     0.0s shot console
ok     1.4s run grep PRETTY_NAME /etc/os-release && uname -r
ok     1.1s run test -z "$(rc-status --crashed)"
ok    10.7s run timeout 60 sh -c 'until pgrep panel-; do sleep 1; done'
ok     0.0s press ctrl-alt-f7
ok    12.0s sleep 12
ok     0.1s shot desktop
ok     0.2s send poweroff
ok     6.6s off 
PASSED in 118.9s
== uefi
ok     3.7s wait Boot in
ok     1.0s sleep 1
ok     0.1s shot menu
ok     0.0s send 
ok    60.1s sleep 60
ok     0.3s shot login
ok     0.9s type macaroni\tmacaroni
ok     5.0s sleep 5
ok     0.0s press ctrl-alt-f2
ok     2.0s sleep 2
ok     0.5s type macaroni
ok     2.0s sleep 2
ok     0.5s type macaroni
ok     2.0s sleep 2
ok     2.6s type sudo setsid -f agetty -a root -L 115200 ttyS0 dumb
ok     1.1s wait macaroni-phoenix.*#
ok     0.0s shot console
ok     1.4s run grep PRETTY_NAME /etc/os-release && uname -r
ok     1.1s run test -z "$(rc-status --crashed)"
ok     9.7s run timeout 60 sh -c 'until pgrep panel-; do sleep 1; done'
ok     0.0s press ctrl-alt-f7
ok    12.0s sleep 12
ok     0.1s shot desktop
ok     0.2s send poweroff
ok     6.4s off 
PASSED in 112.9s
$> pawaanpuctl fetch $ws results ./results
$> pawaanpuctl workspace remove $ws
```

`console.log` contains the answers of the system:

```console
PRETTY_NAME="Macaroni OS Linux"
6.12.45-macaroni
[exit:0]
[exit:0]
[exit:0]
```

## 4. Look at the screens

- **The start can take some time, and it depends on the node.** CPU, disk and KVM change how long the system needs to reach the login screen and the desktop. If a screen is still black or incomplete, increase the `sleep` of that step.
- **The installer isn't tested.** This test covers only the live system.

### BIOS

{{< doc-image "images/pawaanpu/iso/macaroni-bios-menu.png" "Menu of the bootloader of Macaroni OS with BIOS." "720" "400" >}}
`menu.png`: the menu of SYSLINUX.
{{< /doc-image >}}

{{< doc-image "images/pawaanpu/iso/macaroni-bios-login.png" "Login screen of Macaroni OS with BIOS." "1280" "800" >}}
`login.png`: the login screen, 60 seconds after the bootloader.
{{< /doc-image >}}

{{< doc-image "images/pawaanpu/iso/macaroni-bios-desktop.png" "Xfce desktop of Macaroni OS with BIOS." "1280" "800" >}}
`desktop.png`: the desktop after the sign-in.
{{< /doc-image >}}

### UEFI

{{< doc-image "images/pawaanpu/iso/macaroni-uefi-menu.png" "Menu of the bootloader of Macaroni OS with UEFI." "1280" "800" >}}
`menu.png`: the menu of systemd-boot.
{{< /doc-image >}}

{{< doc-image "images/pawaanpu/iso/macaroni-uefi-login.png" "Login screen of Macaroni OS with UEFI." "1280" "800" >}}
`login.png`: the login screen, 60 seconds after the bootloader.
{{< /doc-image >}}

{{< doc-image "images/pawaanpu/iso/macaroni-uefi-desktop.png" "Xfce desktop of Macaroni OS with UEFI." "1280" "800" >}}
`desktop.png`: the desktop after the sign-in.
{{< /doc-image >}}
