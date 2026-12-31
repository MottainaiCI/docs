---
title: "Remote connectivity"
---

Use these tools when a client can't connect to a runtime directly. With the relay and `pawaanpu-hostd`, TLS runs from the client to the runtime: the intermediate host sees the runtime name and encrypted traffic. The runtime certificate must carry the runtime ID as a name.

```console
$> pawaanpuctl pki -d pki server edge-1 edge-1 edge-1.relay.example.org
```

| Situation | Use |
| --- | --- |
| The runtime can't receive connections | [`pawaanpu-relay` and `pawaanpu-tunnel reverse`](#runtimes-behind-nat) |
| You can reach the machine with SSH | [`pawaanpu-tunnel forward`](#access-through-ssh) |
| The runtimes are guests of a hypervisor | [`pawaanpu-hostd`](#guests-of-a-hypervisor) |

## Runtimes behind NAT

For a complete example with its logs, follow [Reach a node behind a NAT](getting-started/relay.md).

Run `pawaanpu-relay` on a reachable host. Next to each runtime, `pawaanpu-tunnel` opens one SSH connection to the relay for each plane.

{{< sequence "Connection through a relay" >}}
actors:
  - {id: client, title: Client, detail: Certificate of alice}
  - {id: relay, title: pawaanpu-relay, detail: relay.example.org}
  - {id: tunnel, title: pawaanpu-tunnel, detail: Private network}
  - {id: node, title: Runtime edge-1, detail: Private network}
steps:
  - {from: tunnel, to: relay, text: Outbound SSH connections}
  - {from: client, to: relay, text: "TLS to edge-1"}
  - {from: relay, to: relay, text: Read only the name of the runtime}
  - {from: relay, to: tunnel, text: Encrypted traffic}
  - {from: tunnel, to: node, text: Encrypted traffic}
  - {from: node, to: client, text: "TLS ends on the runtime, which verifies alice", reply: true}
{{< /sequence >}}

On the relay, list the public key of each runtime in `/etc/mottainai-pawaanpu/relay.yml`:

```yaml
ssh:
  address: 0.0.0.0:2222
  host_key: /etc/mottainai-pawaanpu/relay/ssh_host_ed25519_key
public:
  ports: {control: 8443, data: 8444, events: 8445}
  domain: relay.example.org
runtimes:
  - id: edge-1
    keys: ["ssh-ed25519 AAAA..."]
```

On the runtime, `pawaanpu-tunnel` is the only program you need. It contains its own SSH client. Define the relay in `/etc/mottainai-pawaanpu/ssh/config.yml` and start the tunnel:

```yaml
version: "1"
default-remote: relay
remotes:
  relay:
    host: relay.example.org
    port: 2222
    protocol: tcp
    auth_type: publickey
    user: edge-1
    privatekey_file: /etc/mottainai-pawaanpu/ssh/edge-1
    options:
      host_key: ssh-ed25519 AAAA...    # Public key of the relay
```

```console
$> pawaanpu-tunnel reverse relay --remotes-confdir /etc/mottainai-pawaanpu/ssh
$> pawaanpuctl -e tcp:edge-1.relay.example.org health
```

The relay is a dedicated SSH server without a shell, and each key can open only the tunnels of its own runtime.

## Access through SSH

For a complete example with its logs, follow [Reach a node through SSH](getting-started/tunnel.md).

If you can reach the machine with SSH, use `pawaanpu-tunnel forward` on your computer. It connects to a remote of the same kind of `config.yml` and creates local sockets for `pawaanpuctl`. The machine needs only its SSH server.

```yaml
version: "1"
default-remote: vm1
remotes:
  vm1:
    host: vm1.example.org
    port: 22
    protocol: tcp
    auth_type: publickey
    user: alice
    privatekey_file: /home/alice/.ssh/id_ed25519
```

```console
$> pawaanpu-tunnel forward vm1 --remotes-confdir ~/.config/pawaanpu/ssh --dir /run/user/1000/vm1 &
$> pawaanpuctl -e unix:/run/user/1000/vm1 shell
```

The command keeps the tunnel open until you stop it, then removes the sockets. On the runtime, your identity is that of the remote SSH user. To use a client certificate instead, add `--runtime tcp:127.0.0.1` and connect with `unix-tls:<directory>`.

## SSH options of the tunnel

These options apply to both `reverse` and `forward`. Set them on a remote or on a hop of its `chain`.

| Option | Use |
| --- | --- |
| `chain` | Reach the remote through a list of SSH hosts, in order. |
| `options.host_key`, `host_keys` | Accept only these public keys. |
| `host_ca_keys` | Accept only host certificates signed by these CAs. |
| `known_hosts` | File with the known keys. Defaults to `~/.ssh/known_hosts` and the system file. `--known-hosts` replaces it. |
| `host_key_check` | `strict` refuses unknown hosts and is the default. `accept-new` records the key of an unknown host and refuses it if it later changes. |
| `proxy` | Reach the host through a SOCKS5 proxy, for example `socks5://user:pass@proxy.example.org:1080`. |

`known_hosts` and `host_key_check` can also go at the top level of `config.yml` to apply to every remote. `pawaanpu-tunnel` never connects to a host it can't verify, so `insecure` is treated as `strict`.

```yaml
version: "1"
default-remote: vm1
host_key_check: strict
known_hosts: /etc/mottainai-pawaanpu/ssh/known_hosts
remotes:
  vm1:
    host: 10.0.0.20
    port: 22
    protocol: tcp
    auth_type: publickey
    user: alice
    privatekey_file: /home/alice/.ssh/id_ed25519
    chain:
      - host: bastion.example.org
        port: 22
        protocol: tcp
        auth_type: publickey
        user: alice
        privatekey_file: /home/alice/.ssh/id_ed25519
        proxy: socks5://proxy.example.org:1080
```

The file uses the format of [ssh-compose](https://github.com/MottainaiCI/ssh-compose) remotes. You don't need to install ssh-compose, but if you already use it you can point `--remotes-confdir` to its remotes. For an encrypted file, supply the key in `PAWAANPU_SSHC_KEY`.

## Guests of a hypervisor

For a complete example with its logs, follow [Reach virtual machines from another computer](getting-started/hostd.md).

`pawaanpu-hostd` runs on the host of virtual machines and containers. It publishes each guest under a stable ID, so clients don't depend on a vsock CID that could change.

{{< modules "Guests under stable names" >}}
columns: 3
zones:
  - {title: Hypervisor host, at: [2, 1, 3, 2]}
nodes:
  - {id: c, title: Client, detail: [vm-1.host1.example.org], at: [1, 1]}
  - {id: h, title: pawaanpu-hostd, detail: [Selects the guest, from its name], at: [2, 1], main: true}
  - {id: vm, title: Guest vm-1, detail: [vsock], at: [3, 1]}
  - {id: ct, title: Container ct-1, detail: [Unix sockets], at: [3, 2]}
edges:
  - {from: c, to: h, text: TLS}
  - {from: h, to: vm}
  - {from: h, to: ct}
{{< /modules >}}

```yaml
public:
  ports: {control: 8443, data: 8444, events: 8445}
  domain: host1.example.org
guests:
  - id: vm-1
    endpoint: {transport: vsock, cid: 105}
  - id: ct-1
    endpoint: {transport: unix, directory: /srv/ct-1/run/mottainai-pawaanpu}
```

For containers, share the directory of the sockets and set a TLS profile on the Unix transport or [listener](access.md#one-listener-for-each-integration) of the runtime.

If a CID is reassigned, the client refuses the wrong guest because its certificate has another name.

### Find the guests automatically

In place of `guests`, or together with it, `discovery` runs one or more commands that write the list. Each command is a **source**, with its own name. For example, a host with both Incus and libvirt:

{{< modules "Each source has its commands and its scripts" >}}
columns: 3
nodes:
  - {id: i, title: Source incus, detail: [incus.py, incus.sh], at: [1, 1]}
  - {id: l, title: Source libvirt, detail: [libvirt.py, libvirt.sh], at: [1, 2]}
  - {id: h, title: pawaanpu-hostd, detail: [One list, of guests], at: [2, 1], main: true}
  - {id: c, title: Clients, detail: [guest list, guest stop], at: [3, 1]}
edges:
  - {from: i, to: h}
  - {from: l, to: h}
  - {from: c, to: h}
{{< /modules >}}

```yaml
discovery:
  - name: incus
    command: [/etc/mottainai-pawaanpu/discovery/incus.py]
    labels: {site: lab}
    hooks:
      start: /etc/mottainai-pawaanpu/hooks/incus.sh
      stop: /etc/mottainai-pawaanpu/hooks/incus.sh
      reboot: /etc/mottainai-pawaanpu/hooks/incus.sh
  - name: libvirt
    command: [/etc/mottainai-pawaanpu/discovery/libvirt.py]
    interval: 1m
    hooks:
      start: /etc/mottainai-pawaanpu/hooks/libvirt.sh
      stop: /etc/mottainai-pawaanpu/hooks/libvirt.sh
```

The commands for [Incus](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/discovery/incus.py) and [libvirt](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/discovery/libvirt.py) are in the repository. For LXD, add a source with `command: [env, LXC=lxc, /etc/mottainai-pawaanpu/discovery/incus.py]`.

| Option | Meaning |
| --- | --- |
| `name` | Mandatory and different for each source. |
| `command` | Program and arguments. It writes a JSON list, such as `[{"id": "vm-2", "state": "running", "endpoint": {"transport": "vsock", "cid": 106}}]`. |
| `interval` | Time between two executions. Default `30s`, minimum `1s`. |
| `timeout` | Maximum time of an execution. Default `20s`. |
| `labels` | Labels added to all the guests of the source. |
| `hooks` | [Scripts](#start-and-stop-the-guests) for the guests of the source. They replace all the general ones: here nobody can reboot a machine of libvirt. Without this option, the general `hooks` apply. |

With more sources, `guest list` shows where each guest comes from:

```console
$> pawaanpuctl guest list
ID    STATE    HEALTHY  OWNER  EXPIRES  SOURCE   ACTIONS
ct-1  running  true     -      -        incus    start,stop,reboot,drain,undrain
db-1  stopped  false    -      -        libvirt  start,stop,drain,undrain
vm-1  running  true     -      -        incus    start,stop,reboot,drain,undrain
```

- **The sources are independent.** If a command fails, its known guests remain and the others are still updated.
- **An ID belongs to one source only.** If two sources return the same ID, the guest stays with the first that found it. At the start, the order of the list decides. The other one is ignored, with an error in the log, so a `stop` can't reach the wrong hypervisor.
- **`guests` has the priority:** the discovery doesn't change the address of a guest that you wrote there, only its state and its scripts.
- **To check the sources,** read `discovery` at the `status` address of the host, by default `http://127.0.0.1:9465/status`. It contains the number of guests, the last update and the error of each one.

### Start and stop the guests

`pawaanpu-hostd` can also start, stop, reboot, pause and resume the guests. It doesn't know your hypervisor: for each action it runs a script that you choose.

{{< sequence "Reboot a machine from another computer" >}}
actors:
  - {id: c, title: pawaanpuctl, detail: Certificate of alice}
  - {id: h, title: pawaanpu-hostd, detail: Port 8446}
  - {id: s, title: Your script, detail: vm.sh vm-1}
  - {id: v, title: Hypervisor, detail: "Incus, libvirt…"}
steps:
  - {from: c, to: h, text: Reboot vm-1}
  - {from: h, to: h, text: "Check the certificate and the rule"}
  - {from: h, to: s, text: Run it}
  - {from: s, to: v, text: incus restart vm-1}
  - {from: s, to: h, text: Exit code, reply: true}
  - {from: h, to: c, text: Result, reply: true}
{{< /sequence >}}

Add two sections to the configuration. `hooks` contains the scripts, all optional. `manage` opens a separate port, because the other ports only forward connections and don't know who the client is:

```yaml
hooks:
  start: /etc/mottainai-pawaanpu/hooks/vm.sh
  stop: /etc/mottainai-pawaanpu/hooks/vm.sh
  reboot: /etc/mottainai-pawaanpu/hooks/vm.sh
  pause: /etc/mottainai-pawaanpu/hooks/vm.sh
  resume: /etc/mottainai-pawaanpu/hooks/vm.sh
  timeout: 2m
manage:
  address: 0.0.0.0:8446
  cert: /etc/mottainai-pawaanpu/tls/host1.crt
  key: /etc/mottainai-pawaanpu/tls/host1.key
  client_ca: /etc/mottainai-pawaanpu/tls/ca.crt
  access:
    - users: [alice]
      guests: ["vm-*"]
      actions: ["*"]
    - users: [bob]
      guests: ["vm-1"]
      actions: [reboot]
```

The first rule that matches the user and the guest applies. Without a rule, the guest isn't visible.

Create the certificate of the host with `pawaanpuctl pki server host1 host1.example.org`. Then use the guests from any computer with a client certificate:

```console
$> export PAWAANPU_HOST=host1.example.org:8446
$> export PAWAANPU_CERT=pki/alice.crt PAWAANPU_KEY=pki/alice.key PAWAANPU_CA=pki/ca.crt
$> pawaanpuctl guest start vm-1
$> pawaanpuctl guest list
ID    STATE    HEALTHY  OWNER  EXPIRES  ACTIONS
vm-1  running  true     -      -        start,stop,reboot,pause,resume
vm-2  stopped  false    -      -        start,stop,reboot,pause,resume
$> pawaanpuctl guest start vm-1
ERROR: HOOK_FAILED: start of vm-1 failed: exit status 1
```

A script receives the guest ID as its argument, and these variables:

| Variable | Content |
| --- | --- |
| `PAWAANPU_ACTION` | `start`, `stop`, `reboot`, `pause` or `resume`, so one script can handle them all |
| `PAWAANPU_CONFIG` | Configuration file of the host that runs the script |
| `PAWAANPU_USER` | Name on the client certificate |
| `PAWAANPU_GUEST`, `PAWAANPU_GUEST_CID` | ID of the guest and its vsock address |
| `PAWAANPU_GUEST_STATE`, `PAWAANPU_GUEST_LABELS` | State from the discovery, and labels in JSON |
| `PAWAANPU_GUEST_SOURCE` | Name of the source that found the guest. Empty if it's only in `guests`. |

An exit code other than 0 means that the action failed. The client sees the code, and the log of the host has the output. The repository has ready scripts for Incus, LXD and libvirt in [`integrations/examples/hooks`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/examples/hooks).

`pawaanpu-hostd` never removes a machine that it didn't create: `destroy` is refused, and when the service stops, those machines keep running. `stop` only runs your script. The ready scripts refuse to stop an ephemeral instance of Incus or LXD and a transient domain of libvirt, because the stop would delete them.

To let the work end before a reboot, use `pawaanpuctl guest drain vm-1 --reboot`. The host waits until the guest has no connections, then runs your `reboot` script. The rule must permit both `drain` and `reboot`; `"*"` includes them. See [Reboot without breaking the tasks](getting-started/persistent-vms.md#5-reboot-without-breaking-the-tasks).

The guest is available again when it answers, at least 10 seconds after the end of the script. If your script only requests the reboot and returns, as `virsh reboot` does, a guest that takes longer to turn off can look ready too early. If the script fails, the guest stays in `drain`.

Each action leaves a line in the log with its author:

```json
{"time":"2026-12-29T23:47:15.34312967Z","level":"INFO","msg":"guest action","audit":true,"user":"alice","address":"127.0.0.1:52542","guest":"vm-1","action":"reboot","status":200,"error_code":"","duration_ms":345}
{"time":"2026-12-29T23:47:19.594555316Z","level":"INFO","msg":"guest action","audit":true,"user":"bob","address":"127.0.0.1:52590","guest":"vm-1","action":"stop","status":403,"error_code":"PERMISSION_DENIED","duration_ms":0}
```

Before you use it:

- **Permissions:** the script runs as the user of `pawaanpu-hostd`, which needs access to the hypervisor. With systemd, add it for example with `SupplementaryGroups=incus-admin` in `systemctl edit pawaanpu@hostd`. That group controls all the machines: only the rules of `manage` limit your clients.
- **Stopped guests:** a `discovery` command must also list them, with `"state": "stopped"`. Otherwise they disappear from the list, and nobody can start them. The included examples do it.
- **Plain QEMU:** don't start it directly from the script, because it would stop together with the service. Start a systemd unit for each machine instead.
- **Other ports:** the rules of `manage` don't limit who can work inside the machines. Each machine decides it with `allowed`. See [Who checks the user](access.md#who-checks-the-user).

### Create virtual machines

`pawaanpu-hostd` can also create machines on request and destroy them. Follow the complete example in [Create virtual machines on request](getting-started/vm-flavors.md). This section describes the settings.

You define the available machines under `flavors`. Clients choose one by name and can't change anything else:

```yaml
flavors:
  small:
    type: qemu
    description: Alpine Linux without network
    qemu:
      image: /var/lib/pawaanpu-hostd/images/pawaanpu.qcow2
      cpus: 2
      memory: 2048
      args: [-smbios, "type=1,product={name}"]
vms:
  max: 4
  max_per_user: 2
  ttl: 1h
  max_ttl: 8h
  ca_validity: 30d
  member_validity: 1h
manage:
  # address, cert, key and client_ca as above
  access:
    - users: [alice]
      flavors: [small]
    - users: [olga]
      persistent: [small]
      guests: ["*"]
      actions: ["*", destroy, events]
```

`type` is the hypervisor. Only `qemu` is available today, and its options are in the section `qemu`:

| Option | Meaning | Default |
| --- | --- | --- |
| `image`, `format` | [Image with the daemon](virtual-machines.md#prepare-an-image), never modified. It's a path, or [an image to download](getting-started/image-remotes.md#3-write-the-flavor) with `name`, `url` and `sha256`. | `qcow2` |
| `setup` | [Hooks that prepare the image](getting-started/image-remotes.md#prepare-the-image-with-the-hooks), one time | None |
| `disk` | Size of the temporary disk | That of the image |
| `cpus`, `memory` | Resources, memory in MiB | `2`, `2048` |
| `arch`, `firmware`, `machine`, `qemu` | [Another architecture](virtual-machines.md) and its program | Those of the host |
| `accel` | `auto`, `kvm` or `tcg` | `auto` |
| `transport` | `vsock` or `tcp` | `vsock` |
| `network` | `none` or `user`. With `user`, the machine can also reach the networks of the host. | `none` |
| `boot_timeout` | Maximum time for the start | `2m` |
| `args` | Your arguments for QEMU, after the generated ones. `{name}` and `{dir}` are the name of the machine and the directory of its files. | None |

To block the creation and removal of machines, set `enabled` to `false`. `pawaanpu-hostd` then ignores the flavors, doesn't need QEMU, and does only the rest: it forwards the connections and runs the hooks. You can leave the flavors in the file. Without flavors, the effect is the same.

```yaml
vms:
  enabled: false
```

Good to know:

- **Owner:** only the person who created a machine can enter it, renew it and destroy it. The owner can [share it](getting-started/vm-flavors.md#8-share-a-machine), so that others can enter. To destroy the machines of others, you need a rule with `destroy`, which `"*"` doesn't include.
- **Image:** don't set `allowed` in the image of a flavor. Each machine has its own authority, so only its owner has a valid certificate. With `allowed`, an owner who isn't in the list couldn't enter their own machine.
- **Expiration:** the host removes each machine after its `ttl`, unless the owner renews it. [The four durations](lifetimes.md#the-four-durations-of-a-host) are `ttl`, `max_ttl`, `ca_validity` and `member_validity`.
- **Restart:** the machines are processes of `pawaanpu-hostd`. When it stops or restarts, the temporary ones are destroyed. The [persistent ones](getting-started/persistent-vms.md) are turned off and start again with it.
- **Persistent machines:** only the users of a rule with `persistent` can create them, up to `vms.max_persistent` (4) and `vms.max_persistent_per_user` (2). They are in `persistent` under `vms.state_dir`, and each has a complete copy of the image.
- **Events and drains:** they are saved in `state_dir`, by default `/var/lib/pawaanpu-hostd`. The [events](events.md#follow-the-virtual-machines-of-a-host) take up to `events.max_size` bytes, 8 MiB by default.
- **Gateway:** these machines aren't published with `announce`. Use `pawaanpuctl --guest`, the [MCP server](mcp.md#virtual-machines-for-ai-clients) or the [Mottainai CI agent](getting-started/mottainai-ci.md#6-take-the-machines-from-another-host).
- **Service:** with systemd, the unit needs access to the two devices. Copy [`contrib/systemd/examples/hostd-vms.conf`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/contrib/systemd/examples/hostd-vms.conf) to `/etc/systemd/system/pawaanpu@hostd.service.d/vms.conf`, and put the images outside `/home`. If you raise `vms.stop_timeout`, raise `TimeoutStopSec` too, so that systemd doesn't interrupt the machines while they turn off.
