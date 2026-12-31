---
title: "Security: kernel, modules and Secure Boot"
linkTitle: "Kernel and Secure Boot"
---

Who controls the kernel controls every process, and can hide. A signature proves who built a file and that nobody changed it. This page explains where signatures help, and what the example machines don't have.

## Two different protections

{{< flow "Each step verifies the next one" >}}
- title: Firmware
  detail: With Secure Boot, UEFI starts only a program signed with a key that it knows.
- title: Bootloader
  detail: shim and GRUB verify the kernel.
- title: Kernel
  detail: With signed modules, it verifies each module before loading it.
- title: System
  detail: From here on, users, isolation and virtual machines protect.
{{< /flow >}}

- **Secure Boot** protects the start: a bootloader or a kernel changed on the disk doesn't start.
- **Signed modules** protect the kernel while it works: who becomes `root` can't load its own module.

Neither protects from a bug of a signed kernel, from a malicious program of a normal user, or from who has the private keys. The initrd is created on the machine, and usually nobody verifies it.

## What it changes for Pawaanpu

| Commands | Can they load a module? | Do signatures help? |
| --- | --- | --- |
| Without isolation, normal user | No | Little |
| With an [isolation profile](execution.md#isolation-profile), also with `root: true` | No, the system call is refused | As a second barrier |
| With [`sudo` or `allow_root`](execution.md#sudo-or-root-on-the-node) | Yes, on the kernel of the node | **Yes, here they matter most** |
| `root` in a [virtual machine](execution.md#temporary-virtual-machine) | Yes, but on the kernel of the machine | Little, if the machine is temporary |

For hostile code a temporary machine is therefore more useful than signatures. For a node or a host that stays, administered with `sudo`, they're a good addition.

## The options for the modules

| Option of the kernel | Module without a valid signature | Pros | Cons |
| --- | --- | --- | --- |
| Without `MODULE_SIG` | Loaded | Nothing to manage | `root` loads anything, without a trace |
| `MODULE_SIG` | Loaded, and the kernel is marked as *tainted* | It breaks nothing, and leaves a trace | It doesn't stop an attack |
| `MODULE_SIG_FORCE`, or `module.sig_enforce=1` at the start | Refused | Real protection | Drivers built apart must be signed too |

Who builds the kernel must also choose the key:

| Key | Pros | Cons |
| --- | --- | --- |
| New for each build, then deleted | Nobody can steal it | It can't sign modules built later, such as ZFS or NVIDIA |
| Stable, of the distribution | It also signs the packages built apart | You must protect it for years. Who steals it signs for everybody. |
| Of the owner of the computer | It signs what is built locally. With Secure Boot it's registered as MOK, *Machine Owner Key*. | A manual step at the next start. If the key is on the same computer, `root` can use it. |

The signature is at the end of the file: `strip` after it removes it. The details are in the [documentation of the kernel](https://docs.kernel.org/admin-guide/module-signing.html).

### What some distributions do

| Distribution | Choice | Source |
| --- | --- | --- |
| Gentoo | The user decides. `USE=modules-sign` signs the modules in the distribution kernels, and the binary kernels are already signed. | [Gentoo Wiki](https://wiki.gentoo.org/wiki/Signed_kernel_module_support) |
| Debian | In 2023 it announced a key created for each build and then deleted, instead of the one of Secure Boot | [Mailing list](https://lists.reproducible-builds.org/pipermail/rb-general/2023-September/003079.html) |
| Ubuntu | With Secure Boot, the kernels are signed by Canonical. Modules built with DKMS are signed on the computer, with a MOK. | [Ubuntu Wiki](https://wiki.ubuntu.com/UEFI/SecureBoot) |
| RHEL | Your own modules are signed with your key, registered in the MOK list | [Red Hat documentation](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/8/html/managing_monitoring_and_updating_the_kernel/signing-a-kernel-and-modules-for-secure-boot_managing-monitoring-and-updating-the-kernel) |

## The machines of the examples

The machines with [Macaroni OS Terragon](../use-cases/kubernetes/macaroni.md) don't have these protections. We checked the kernel 6.12.108:

```console
$> grep -E 'MODULE_SIG|LOCKDOWN' /boot/config-vanilla-x86_64-6.12.108-macaroni
# CONFIG_MODULE_SIG is not set
# CONFIG_SECURITY_LOCKDOWN_LSM is not set
```

| Start | Pros | Limits |
| --- | --- | --- |
| [Kernel from QEMU](../use-cases/kubernetes/macaroni.md#2-create-the-machines) | The kernel is a file of the host: `root` in the machine can't replace it for the next start | It can still load modules while it works |
| [Bootloader with BIOS](../use-cases/kubernetes/macaroni.md#alternative-start-with-the-bootloader-of-the-machine) | The machine updates its kernel by itself | `root` in the machine can replace the kernel and GRUB. BIOS verifies nothing. |
| [Bootloader with UEFI](../use-cases/kubernetes/macaroni.md#start-with-uefi) | The same, and it's the base for Secure Boot | GRUB and the kernel aren't signed, so **Secure Boot must stay off** |

`pawaanpu-hostd` passes the firmware to QEMU without saving its variables, where Secure Boot keeps the registered keys. We haven't tested machines with Secure Boot.

These limits are acceptable for clusters used in tests: a machine contains only its cluster, and the wall towards the host is KVM. To verify another system:

```console
$> cat /proc/sys/kernel/tainted                 # 0: no unsigned or external modules
$> cat /sys/module/module/parameters/sig_enforce # Y: signatures are mandatory
$> cat /sys/kernel/security/lockdown             # the active mode is in brackets
$> mokutil --sb-state
```

If the second or the third file doesn't exist, the kernel doesn't have that function.
