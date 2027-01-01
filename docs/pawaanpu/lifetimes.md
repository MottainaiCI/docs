---
title: "What lasts, and until when"
linkTitle: "Durations and expirations"
---

A workspace, a rootfs and a virtual machine separate the work in different ways, and they also last differently. This page says what remains after a command, after a restart and after an expiration, and which certificate can stop your work.

{{< modules "Three things that are easy to confuse" >}}
columns: 3
nodes:
  - {id: w, title: Workspace with rootfs, detail: ["A directory of a node,", "kernel of the node.", Never expires], at: [1, 1]}
  - {id: t, title: Temporary machine, detail: ["Its own kernel.", "Expires: the owner", can renew it], at: [2, 1], main: true}
  - {id: p, title: Persistent machine, detail: ["Its own kernel and disk.", "Never expires, starts", again with the host], at: [3, 1]}
{{< /modules >}}

A rootfs isn't a machine: it's the system that the commands of a workspace see. This is true also for [another architecture](isolation.md#another-architecture), where QEMU in user mode translates the programs without starting a machine. You can use workspaces, with or without a rootfs, also inside a virtual machine. In this case they disappear with it.

## Compare them

| | [Workspace](isolation.md), also with a [rootfs](rootfs.md) | [Temporary machine](getting-started/vm-flavors.md) | [Persistent machine](getting-started/persistent-vms.md) |
| --- | --- | --- | --- |
| Created with | `workspace create`, or `run` | `guest create <flavor>` | `guest create <flavor> --persistent` |
| Expiration | None | `--ttl`, by default `vms.ttl` | None |
| Can it be renewed? | Not needed | `guest renew`, until the end of its CA | Not needed |
| Restart of the daemon of the node | The files and the packages installed remain. The commands end. | The same, inside the machine | The same, inside the machine |
| Restart of `pawaanpu-hostd` or of the host | The workspace isn't managed by `pawaanpu-hostd` | **Destroyed**, also if it hasn't expired | Turned off, then started again with its disk |
| Reboot from inside | – | The machine ends and is removed | It starts again |
| Removed by | `workspace remove` | The expiration, or `guest destroy` | Only `guest destroy` |
| Use it for | Builds on a node that you already have | Tests, CI tasks, code that you don't know | Services, caches, work of weeks |

A command doesn't restart by itself in any of them. For a service that must always be active, use a persistent machine and a service of its system, with systemd or OpenRC.

## The four durations of a host

The administrator of `pawaanpu-hostd` chooses them in `hostd.yml`:

```yaml
vms:
  ttl: 1h                # Life of a machine, if the user doesn't ask for another
  max_ttl: 8h            # The most that a user can ask, at each creation and renewal
  ca_validity: 30d       # The most that a temporary machine can live, with all its renewals
  member_validity: 1h    # How long a member can stay connected without interruptions
```

These are the default values. Write them in minutes, hours or days: `90m`, `12h`, `7d`, `1d12h`. A day is always 24 hours. There is no maximum: choose the values for your host.

| Value | If you don't write it | The host doesn't start if |
| --- | --- | --- |
| `ttl` | `1h`, or `max_ttl` if it's lower | It's greater than `max_ttl`, or less than a minute |
| `max_ttl` | `8h` | – |
| `ca_validity` | `30d`, or `max_ttl` if it's greater | It's lower than `max_ttl` |
| `member_validity` | `1h` | It's less than a minute |

Low values of `ttl` and `max_ttl` are a good choice: a forgotten machine disappears soon and frees memory and disk, and who needs it renews it. Raise `max_ttl` if your users have work that lasts longer, for example a build of ten hours during the night.

`ca_validity` and `ttl` are only for the temporary machines. `member_validity` is for both.

## How a renewal works

Each machine has a certificate that ends together with it, a few minutes later. A renewal moves both:

{{< sequence "Renew a temporary machine" >}}
actors:
  - {id: a, title: alice, detail: Owner}
  - {id: h, title: pawaanpu-hostd, detail: CA of the machine}
  - {id: v, title: Machine, detail: Its daemon}
steps:
  - {from: a, to: h, text: "create --ttl 1h"}
  - {from: h, to: v, text: "Certificate, 1 hour"}
  - {from: a, to: h, text: "renew --ttl 8h"}
  - {from: h, to: v, text: "New certificate, 8 hours"}
  - {from: v, to: h, text: Verified and installed, reply: true}
  - {from: h, to: a, text: The machine expires in 8 hours, reply: true}
{{< /sequence >}}

- **The time starts from now.** `renew --ttl 2h` means two hours from this moment, also if the machine had more time.
- **Nobody is disconnected.** The open connections and the running commands continue.
- **The private key doesn't travel.** The machine keeps its key and receives only a new certificate. Its daemon accepts it only from the CA of the machine, and only for the same key and name.
- **If the machine doesn't confirm, nothing changes.** `renew` fails and the old expiration remains, so you never have a machine that is on but that nobody can reach.
- **The end of the CA is the limit.** The CA is created with the machine and can't be renewed. After `ca_validity`, create another machine.

A request over a limit is refused:

```console
$> pawaanpuctl guest renew $vm --ttl 3d
ERROR: INVALID_ARGUMENT: the duration must be between 1m and 2d
$> pawaanpuctl guest renew $vm --ttl 2d
ERROR: FAILED_PRECONDITION: the machine can't live after 2027-01-02T16:41:45Z, the end of its CA (vms.ca_validity 2d): use a shorter duration or create another machine
$> pawaanpuctl guest renew $vm --ttl 1d12h
new-854fafd8
```

In this example `max_ttl` and `ca_validity` are both `2d`.

When they are equal, a renewal for the whole `max_ttl` is always refused, because it would end after the CA. If you raise `max_ttl`, for example to `90d`, write also a greater `ca_validity`.

### Renew during a long work

A machine that expires is destroyed **with everything in it**, also if a command is running. For a work longer than `max_ttl`, renew it from a script:

```console
$> while sleep 4h; do pawaanpuctl guest renew $vm --ttl 8h || break; done
```

## The certificates that can stop your work

| Certificate | It lasts | Renewed by | If it expires |
| --- | --- | --- | --- |
| Of a temporary machine | As the machine | `guest renew` | It doesn't happen: the machine is removed before |
| Of a persistent machine | A year | Each start of the machine | Nobody can enter until a reboot. The event `vm.certificate_expiring` arrives 30 days before. |
| Of the owner, in a machine | 30 days, or `ca_validity` in a temporary one | Each command of `pawaanpuctl` | The connection closes |
| Of a member, in a machine | `member_validity` | Each command of `pawaanpuctl` | The connection closes and the command that it was following ends |
| [Of a service](#the-certificates-of-the-services): a normal node, `pawaanpu-hostd`, the gateway, the MCP server | A year, or `pki --validity` | You, with [`pki renew`](#renew-a-certificate) | The clients refuse the new connections. The commands on the node continue. |
| Of a client of a normal node | A year, or `pki --validity` | You, with [`pki renew`](#renew-a-certificate) | The connections and the sessions close, and the client can't enter |
| Of a user of the gateway | `delegation.lifetime`, one hour | The gateway | A terminal or an output that is open closes |

`member_validity` isn't how long a person is invited: a member can enter until the owner uses `unshare`, that [works immediately](getting-started/vm-flavors.md#8-share-a-machine) if the machine answers. If it doesn't, a certificate saved by the member is valid at most for this time, or nobody can connect with [`strict_revocation`](getting-started/vm-flavors.md#if-the-machine-doesnt-confirm). It's only how long a single connection can stay open.

## The certificates of the services

Each service shows its own certificate to the clients. Nobody renews it automatically: [renew it](#renew-a-certificate) before the end.

| Service | Files |
| --- | --- |
| `mottainai-pawaanpu` | `cert` and `key` of `tls_profiles.<name>`, for vsock, TCP and the metrics with TLS |
| `pawaanpu-hostd` | `manage.cert` and `manage.key` |
| `pawaanpu-gateway` | `cert` and `key` |
| `pawaanpu-mcp http` | `http.cert` and `http.key` |

**No restart is needed**: each new connection reads the files, and those already open continue. In a virtual machine created by `pawaanpu-hostd` you have nothing to do: the first two rows of the table above explain it.

### The warning in the log

From 30 days before the end, each service writes a warning at its start and then once a day:

```
the certificate /etc/mottainai-pawaanpu/tls/server.crt expires on 2027-01-31: replace it
```

- **After the end** the message becomes `expired on …, the clients refuse it`.
- **A certificate of less than three months** is reported in the last third of its life.
- **A certificate of less than 31 days** is reported only when it's expired, because who uses it renews it with a program.

### Renew a certificate

`pki renew` works on the computer that has the CA, where you used `pki server` and `pki client`:

```console
$> pawaanpuctl pki -d pki renew server
pki/server.crt: renewed, it expires on 2028-01-01
$> scp pki/server.crt root@build1.example.org:/etc/mottainai-pawaanpu/tls/server.crt
```

Only `server.crt` changes. The names, the addresses and the key remain the same, so **you copy one file, and it isn't secret**. Then verify what the clients receive:

```console
$> openssl s_client -connect build1.example.org:8443 </dev/null 2>/dev/null | openssl x509 -noout -enddate
notAfter=Jan  1 14:17:02 2028 GMT
```

For a client it's the same: `pki renew alice`, then give `alice.crt` to the person. The name doesn't change, so the workspaces still belong to `alice`.

| Option | Meaning |
| --- | --- |
| `--before 30d` | Renew only if the certificate ends within 30 days. Without it, always. |
| `--validity 90d` | The new duration. Without it, that of the old certificate. |

With `--before` you can execute it every day, for more certificates together:

```bash
#!/bin/sh -e
cd /srv/pawaanpu
pawaanpuctl pki -d pki renew server gateway --before 30d
scp pki/server.crt root@build1.example.org:/etc/mottainai-pawaanpu/tls/
scp pki/gateway.crt root@gateway.example.org:/etc/mottainai-pawaanpu/tls/
```

The copy of a certificate that didn't change has no effect.

- **Keep `ca.key` away from the nodes**, also if it would be easier to renew there: who has it can create any client.
- **A certificate never lasts longer than its CA.** When nothing is left, the command says `it already lasts until the end of the CA`.
- **An expired certificate** can be renewed in the same way.
- **The old certificate remains valid** until its end.

### When you need a new key

If the key was stolen, or a name or an address changes, `renew` isn't enough: create another certificate. `pki` never overwrites a key, so use another directory:

```console
$> mkdir -m 700 new
$> cp pki/ca.crt pki/ca.key new/
$> pawaanpuctl pki -d new server server build1.example.org 192.0.2.10
```

Copy `new/server.key` and `new/server.crt` to a private directory of the node, and there:

```console
$> cp server.key /etc/mottainai-pawaanpu/tls/server.key
$> cp server.crt /etc/mottainai-pawaanpu/tls/server.crt
```

`cp` on a file that exists keeps its owner and its permissions. Between the two commands the key and the certificate don't match: the gateway and the MCP server continue with the previous certificate, while the daemon and `pawaanpu-hostd` refuse the new connections. At the end keep the new files in `pki`, and remove `new`, that contains a copy of the key of the CA.

Who stole the key of a server can still use it with the old certificate, until its end. To exclude it, [change the CA](#when-the-ca-changes).

### With another CA

The program that renews the certificates of Let's Encrypt or of your company can write the same files, without a restart. Use the file with the whole chain, `fullchain.pem` for certbot. The clients must know that CA, with `--ca`. Don't use a public CA as `client_ca`: who has one of its certificates could enter.

### When the CA changes

`client_ca` and `delegation_ca` are read only at the start. To change the CA without an interruption, write the old and the new one in the same file, restart the service, replace the certificates, and at the end remove the old CA and restart it again.

## Secrets

A [secret](secrets.md) lasts 30 minutes, or its `--ttl`. It doesn't depend on the workspace, unless you [bind it](secrets.md#bind-a-secret-to-a-workspace): then it's deleted with it. A restart of the daemon deletes all of them, while the workspaces remain. The administrator can set the longest duration with `secrets.max_ttl`.

## Commands that last hours

A normal `run` is tied to your connection: if the network goes down for too long, you close the computer or the certificate expires, the command can be interrupted. Start a long command with `--detach`:

```console
$> id=$(pawaanpuctl --guest $vm run --detach $ws -- make)
$> pawaanpuctl --guest $vm logs $id
$> pawaanpuctl --guest $vm wait $id
```

The command continues also without you, for the owner and for the members. If `logs` or `wait` stop, repeat them. The machine must still be alive: `--detach` doesn't move its expiration.

## Which one do I choose?

| Your work | Choose |
| --- | --- |
| Compile a project, with the programs of the node | A workspace |
| Install packages for one build, on the kernel of the node | A workspace with a [rootfs](getting-started/install-packages.md) |
| Try something for minutes or hours, with your own kernel | A temporary machine with the right `--ttl` |
| A build longer than `max_ttl` | A temporary machine with a renewal, and `run --detach` |
| Work of weeks, or that must survive a restart of the host | A persistent machine |
| A service that is always active | A persistent machine, and a service of its system |
