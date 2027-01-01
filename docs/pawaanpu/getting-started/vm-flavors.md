---
title: "Create virtual machines on request"
linkTitle: "Virtual machines on request"
---

`pawaanpu-hostd` can create a virtual machine for whoever asks, and remove it at the end. You define the types of machine, called **flavors**. A person, a CI job or an AI client chooses one by name, works in the machine and throws it away.

In this guide you create machines first from the command line, then from an AI client.

{{< modules "Who creates the machines" >}}
columns: 3
zones:
  - {title: "Host with QEMU", at: [2, 1, 3, 3]}
nodes:
  - {id: c, title: pawaanpuctl, detail: [Certificate of alice], at: [1, 1]}
  - {id: m, title: pawaanpu-mcp, detail: [For an AI client], at: [1, 2]}
  - {id: a, title: mottainai-agent, detail: [For a CI task], at: [1, 3]}
  - {id: h, title: pawaanpu-hostd, detail: ["Flavors, limits", and expirations], at: [2, 2], main: true}
  - {id: v1, title: small-3f9a21c0, detail: [Only for alice], at: [3, 1]}
  - {id: v2, title: small-b07d44e8, detail: [Only for the, AI client], at: [3, 3]}
edges:
  - {from: c, to: h, text: Flavor}
  - {from: m, to: h}
  - {from: a, to: h}
  - {from: h, to: v1, text: QEMU}
  - {from: h, to: v2, text: QEMU}
{{< /modules >}}

This guide is complete: you don't need the previous ones. You can try it on **one computer** by copying the commands in order, in the same terminal. The **Copy** button leaves out the prompt `$>` and the output.

## 1. Install the programs

You need Linux on an AMD64 computer with `/dev/kvm` and `/dev/vhost-vsock`. On Macaroni OS:

```console
$> sudo anise install dev-util/mottainai-pawaanpu dev-util/pawaanpuctl dev-util/pawaanpu-hostd dev-util/pawaanpu-mcp
$> sudo anise install app-emulation/qemu dev-libs/libisoburn net-misc/curl app-misc/jq-bin
$> sudo modprobe vhost_vsock
$> sudo setfacl -m u:$(id -un):rw /dev/kvm /dev/vhost-vsock
```

On another distribution, install QEMU, `xorriso`, `curl` and `jq`, and [the binaries or the sources](../setup.md#install-the-programs) of Pawaanpu with its OpenRC files. In an Incus or LXD container, [add the devices with a profile](../virtual-machines.md#run-qemu-in-an-incus-or-lxd-container).

## 2. Create the image

You can create the image in two ways:

- **By hand**, as in this step, to see what it contains.
- **With `setup.hooks`**: `pawaanpu-hostd` downloads a public image, installs the daemon and runs your commands, for example to install packages. See [Prepare the image with the hooks](image-remotes.md#prepare-the-image-with-the-hooks), and [the files that `use: daemon` checks and changes](image-remotes.md#what-use-daemon-does).

In both cases the preparation happens **one time for each image**, not at the creation of each machine: every machine starts with the packages already installed. For something that only one machine needs, use `pawaanpuctl run` after `guest create`.

Every machine starts from the same image, which contains the daemon but no certificate. Alpine Linux runs this script at its first start, then the machine stops:

```console
$> mkdir -p ~/pawaanpu-flavors && cd ~/pawaanpu-flavors
$> mkdir -p seed
$> cp /usr/bin/mottainai-pawaanpu /usr/bin/pawaanpuctl seed/
$> cp /etc/init.d/mottainai-pawaanpu seed/mottainai-pawaanpu.initd
$> cp /etc/conf.d/mottainai-pawaanpu seed/mottainai-pawaanpu.confd
$> echo "instance-id: pawaanpu-flavors" > seed/meta-data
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
execution:
  user: mottainai-pawaanpu
CONFIG
sed -i 's/^TIMEOUT .*/TIMEOUT 1/' /boot/extlinux.conf
rc-update del sshd default
rc-update add mottainai-pawaanpu default
echo "PAWAANPU IMAGE READY"
poweroff
EOF
$> export IMG=generic_alpine-3.24.1-x86_64-bios-tiny-r0.qcow2
$> curl -fO https://dl-cdn.alpinelinux.org/alpine/v3.24/releases/cloud/$IMG
$> curl -fO https://dl-cdn.alpinelinux.org/alpine/v3.24/releases/cloud/$IMG.sha512
$> echo "$(cat $IMG.sha512)  $IMG" | sha512sum -c
generic_alpine-3.24.1-x86_64-bios-tiny-r0.qcow2: OK
$> xorriso -as mkisofs -quiet -V cidata -J -r -o seed.iso seed
$> cp $IMG pawaanpu.qcow2
$> qemu-img resize -q pawaanpu.qcow2 2G
$> qemu-system-x86_64 -machine pc -accel kvm -accel tcg -cpu max -smp 2 -m 1024 \
  -display none -serial file:image.log -nic none \
  -drive file=pawaanpu.qcow2,if=virtio \
  -drive file=seed.iso,format=raw,if=virtio,readonly=on
$> grep READY image.log
PAWAANPU IMAGE READY
```

`PAWAANPU_PROVISION` makes each machine take its certificates from QEMU at boot. The configuration has no `allowed` list, because each machine trusts an authority of its own: only the person who created it gets a valid certificate.

## 3. Create the certificates

Alice and Bob are two people, `assistant` is the AI client:

```console
$> pawaanpuctl pki -d pki ca
$> pawaanpuctl pki -d pki server hostd localhost 127.0.0.1
$> for user in alice bob assistant; do pawaanpuctl pki -d pki client $user; done
```

For real use, replace `localhost 127.0.0.1` with the DNS name of the host.

## 4. Define the flavors

```console
$> cat > hostd.yml <<EOF
public:
  address: 127.0.0.1
flavors:
  small:
    type: qemu
    description: Alpine Linux, 1 CPU, without network
    labels: {os: alpine}
    qemu:
      image: $PWD/pawaanpu.qcow2
      cpus: 1
      memory: 512
      args: [-smbios, "type=1,product={name}"]
  build:
    type: qemu
    description: Alpine Linux, 4 CPUs, 20 GB disk, with network
    labels: {os: alpine}
    qemu:
      image: $PWD/pawaanpu.qcow2
      cpus: 4
      memory: 4096
      disk: 20G
      network: user
vms:
  state_dir: $PWD/vms
  max: 4
  max_per_user: 2
  ttl: 1h
  max_ttl: 8h
manage:
  address: 127.0.0.1:8446
  cert: $PWD/pki/hostd.crt
  key: $PWD/pki/hostd.key
  client_ca: $PWD/pki/ca.crt
  access:
    - users: [alice]
      flavors: ["*"]
    - users: [bob, assistant]
      flavors: [small]
EOF
$> pawaanpu-hostd -c hostd.yml 2> hostd.log &
$> hostd=$!
$> sleep 1; grep 'management started' hostd.log
{"time":"2026-12-30T00:17:07.160503198Z","level":"INFO","msg":"management started","address":"127.0.0.1:8446","actions":[],"flavors":["build","small"]}
```

| Setting | Meaning |
| --- | --- |
| `type` | The hypervisor of the flavor. Only `qemu` is available. Its options are in the section with the same name. |
| `qemu.args` | More arguments for QEMU, added after the generated ones. Here the machine receives its name. `{name}` is replaced by the name of the machine, `{dir}` by the directory of its files. |
| `vms.enabled` | `false` blocks the creation and removal of machines, without deleting the flavors. The default is `true`. |
| `vms.max`, `max_per_user` | How many machines can exist at the same time. |
| `vms.ttl`, `max_ttl` | How long a machine lives, by default and at most for each request: `90m`, `12h`, `7d`. The owner can renew it. |
| `vms.ca_validity` | How long a machine can live with all its renewals. The default is `30d`. |
| `vms.member_validity` | How long [a member](#8-share-a-machine) can stay connected without interruptions. The default is `1h`. |
| `vms.strict_revocation` | `true` refuses the connections to a machine until it confirms [the removal of a member](#if-the-machine-doesnt-confirm). The default is `false`. |
| `access.flavors` | Who can create which flavors. |

Clients choose only the name of a flavor. They can't change its image, its resources or the arguments of QEMU.

## 5. Create a machine

These variables tell `pawaanpuctl` where the host is and who you are:

```console
$> export PAWAANPU_HOST=localhost:8446 PAWAANPU_CA=pki/ca.crt
$> export PAWAANPU_CERT=pki/alice.crt PAWAANPU_KEY=pki/alice.key
$> pawaanpuctl guest flavors
FLAVOR  TYPE  ARCH   CPUS  MEMORY    NETWORK  DESCRIPTION
build   qemu  amd64  4     4096 MiB  user     Alpine Linux, 4 CPUs, 20 GB disk, with network
small   qemu  amd64  1     512 MiB   none     Alpine Linux, 1 CPU, without network
$> time vm=$(pawaanpuctl guest create small --ttl 30m)

real	0m4.572s
user	0m0.008s
sys	0m0.014s
$> pawaanpuctl guest list
ID              STATE    HEALTHY  OWNER  EXPIRES              CPU     DISK         ACTIONS
small-08c8febf  running  true     alice  2026-12-31 09:11:18  0.00/1  0.2/1.9 GiB  drain,undrain,renew,share,destroy
```

`create` returns when the daemon in the machine answers.

If the host must still download or prepare an image, `guest flavors` also shows the column `STATE`. See [Wait for the image](image-remotes.md#4-wait-for-the-image).

### Addresses, CPU and disk

The machines without a network don't have the column with the addresses. This is the list of two machines with a card on a bridge:

```console
$> pawaanpuctl guest list
ID                   STATE    HEALTHY  OWNER  EXPIRES              ADDRESSES   CPU     DISK          ACTIONS
terragon-1-6969d06e  running  true     alice  2026-12-31 08:55:59  10.77.0.11  0.84/2  3.6/11.7 GiB  drain,undrain,renew,share,destroy
terragon-2-90b4903a  running  true     alice  2026-12-31 08:55:59  10.77.0.12  0.26/2  3.1/11.7 GiB  drain,undrain,renew,share,destroy
```

| Column | Content |
| --- | --- |
| `ADDRESSES` | The IPv4 addresses of the cards and of the interfaces with a default route, or the IPv6 ones if there are no others. It's absent if no machine has them. |
| `CPU` | Load of the last minute, and number of CPUs. If the first is greater than the second, the machine is overloaded. With a previous version of the daemon in the image, there's only the second. |
| `DISK` | Space used and total, of the disk with the workspaces. |

With `--json`, `system` also contains the memory and the other interfaces, for example the bridge of the containers.

- **They're read only when somebody asks for the list**, at most every 10 seconds. The host opens a session in the machine as `pawaanpu-hostd`. A machine that doesn't answer delays the list by up to 2 seconds.
- **`network: user` has no address:** it's `10.0.2.15` for every machine, and nobody can reach it.
- **The guests found by a discovery command don't have these values**, because the host has no credentials for them.
- **The machine declares them:** who is `root` inside can change them. Don't use them to decide who can access.

{{< sequence "What happens when you create a machine" >}}
actors:
  - {id: c, title: pawaanpuctl, detail: Certificate of alice}
  - {id: h, title: pawaanpu-hostd, detail: Ports 8443–8446}
  - {id: v, title: New machine, detail: QEMU}
steps:
  - {from: c, to: h, text: "Create small, 8446"}
  - {from: h, to: h, text: "Check rule, limits and duration"}
  - {from: h, to: v, text: "Temporary disk, own CA"}
  - {from: v, to: h, text: The daemon answers, reply: true}
  - {from: h, to: c, text: "Certificate for the key of alice", reply: true}
  - {from: c, to: h, text: "Commands, 8443–8445"}
  - {from: h, to: v, text: Encrypted bytes}
{{< /sequence >}}

The host signs a certificate for the key that Alice already has, so no private key travels.

## 6. Work in the machine

Add `--guest` to any command of `pawaanpuctl`:

```console
$> mkdir -p hello && echo 'echo "Built by $(id -un) on $(cat /sys/class/dmi/id/product_name)"' > hello/build.sh
$> pawaanpuctl --guest $vm run --workspace-from ./hello -- sh build.sh
Built by mottainai-pawaanpu on mottainai-small-08c8febf
```

The name comes from the custom argument `-smbios` of the flavor.

## 7. Check the limits

Bob can't see the machine, use it or destroy it:

```console
$> bob="--cert pki/bob.crt --key pki/bob.key"
$> pawaanpuctl $bob guest list
ID  STATE  HEALTHY  OWNER  EXPIRES  ACTIONS
$> pawaanpuctl $bob --guest $vm workspace list
ERROR: NOT_FOUND: guest small-08c8febf not found
$> pawaanpuctl $bob guest destroy $vm
ERROR: NOT_FOUND: guest small-08c8febf not found
$> pawaanpuctl $bob guest create build
ERROR: NOT_FOUND: flavor build not found
```

Alice has a limit of two machines:

```console
$> second=$(pawaanpuctl guest create small)
$> pawaanpuctl guest create small
ERROR: RESOURCE_EXHAUSTED: limit of 2 machines of the user reached
$> pawaanpuctl guest destroy $second
```

Without a renewal, the host removes the machine when it expires. Move the expiration if you need more time:

```console
$> pawaanpuctl guest renew $vm --ttl 2h
small-08c8febf
$> pawaanpuctl guest destroy $vm
```

`renew` also extends the certificate of the machine, without disconnecting anybody. The time starts from now, up to `vms.max_ttl` for each renewal and to `vms.ca_validity` in total. [What lasts, and until when](../lifetimes.md) compares the durations of temporary machines, persistent machines and workspaces.

At the expiration, as with `destroy`, the disk is deleted with everything in it. Download the results before.

## 8. Share a machine

The owner can let other people in, with `--share` at the creation or later with `share`. Each person uses their own certificate:

{{< modules "Who enters the machine of Alice" >}}
columns: 3
nodes:
  - {id: a1, title: "alice, computer 1", detail: [Certificate alice, Key 1], at: [1, 1]}
  - {id: a2, title: "alice, computer 2", detail: [Certificate alice, Key 2], at: [1, 2]}
  - {id: b, title: bob, detail: [Certificate bob, Key 3], at: [1, 3]}
  - {id: h, title: pawaanpu-hostd, detail: ["Owner: alice", "Shared with: bob"], at: [2, 2], main: true}
  - {id: wa, title: Workspaces of alice, detail: [Same user from, both computers], at: [3, 1]}
  - {id: wb, title: Workspaces of bob, detail: [Certificate valid, for 1 hour], at: [3, 3]}
zones:
  - {title: "One machine: small-18e13e13", at: [3, 1, 3, 3]}
edges:
  - {from: a1, to: h}
  - {from: a2, to: h}
  - {from: b, to: h}
  - {from: h, to: wa, text: alice}
  - {from: h, to: wb, text: bob}
{{< /modules >}}

```console
$> vm=$(pawaanpuctl guest create small --share bob)
$> pawaanpuctl $bob guest list
ID              STATE    HEALTHY  OWNER  EXPIRES              CPU     DISK         ACTIONS
small-18e13e13  running  true     alice  2026-12-31 09:41:21  0.00/1  0.2/1.9 GiB  -
$> pawaanpuctl workspace create --guest $vm > /dev/null
$> pawaanpuctl $bob --guest $vm run --workspace-from ./hello -- sh build.sh
Built by mottainai-pawaanpu on mottainai-small-18e13e13
$> pawaanpuctl $bob --guest $vm workspace list
ID  NAME  OWNER  ISOLATION  CREATED
$> pawaanpuctl $bob guest destroy $vm
ERROR: PERMISSION_DENIED: destroy of small-18e13e13 not permitted
```

Bob enters as `bob`: he doesn't see the workspaces of Alice, and he can't renew, share or destroy the machine. Their commands still run as the same system user. To separate those too, set an [isolation profile](../isolation.md) in the image.

{{< sequence "Bob enters, then is removed" >}}
actors:
  - {id: a, title: alice, detail: Owner}
  - {id: h, title: pawaanpu-hostd, detail: List of the users}
  - {id: b, title: bob, detail: His own key}
  - {id: v, title: Machine, detail: Trusts only its CA}
steps:
  - {from: a, to: h, text: share bob}
  - {from: b, to: h, text: Ask to enter}
  - {from: h, to: b, text: "Certificate, 1 hour", reply: true}
  - {from: b, to: v, text: Commands as bob}
  - {from: a, to: h, text: unshare bob}
  - {from: h, to: v, text: List of revoked certificates}
  - {from: v, to: b, text: Commands and connections closed, reply: true}
  - {from: b, to: h, text: Ask to enter}
  - {from: h, to: b, text: NOT_FOUND, reply: true}
{{< /sequence >}}

Remove him when he has finished:

```console
$> pawaanpuctl guest unshare $vm bob
$> pawaanpuctl $bob --guest $vm workspace list
ERROR: NOT_FOUND: guest small-18e13e13 not found
$> pawaanpuctl guest destroy $vm
```

If the machine answers, Bob is out immediately, also if he saved his certificate. `pawaanpu-hostd` signs a list of revoked certificates with the CA of the machine, and the daemon inside verifies the signature, then:

- refuses the certificates of Bob, on new connections and on those already open;
- ends his sessions, his terminals and **all his running commands**, also those that he started to continue alone;
- leaves Alice and the others connected.

If Alice shares the machine with Bob again, he receives a new certificate and enters.

| Case | What happens |
| --- | --- |
| The machine is suspended, or its daemon doesn't answer | Bob is removed, but [the revocation is pending](#if-the-machine-doesnt-confirm). |
| The host can't save the change, for example because the disk is full | `unshare` fails with `INTERNAL` and nothing changes: Bob is still in the list. Free some space and repeat it. |
| Nobody removes Bob | His certificate lasts `vms.member_validity`, by default an hour. `pawaanpuctl` asks for a new one at each command, but **a `run` of a member that stays connected ends after this time**: at the end of the certificate its connection is closed and the command is terminated. For a longer one raise `member_validity`, or use `run --detach`: it continues, and `logs` and `wait` connect again with a new certificate. The commands of the owner don't have this limit. |

### If the machine doesn't confirm

Bob is removed in any case: the host doesn't give him other certificates. But the machine doesn't know it yet, so the host closes all its connections, also those of Alice, that can connect again, and retries: after 5 seconds, then at most every 30. `unshare` writes a warning and waits for the confirmation, up to `--wait` (5 minutes). If it doesn't arrive the command fails, and the host continues to try, also after a restart of `pawaanpu-hostd`. To try immediately, repeat `unshare`.

In the meantime, choose what is more important with `vms.strict_revocation`:

| `strict_revocation` | Until the machine confirms |
| --- | --- |
| `false`, the default | Alice and the others can work. A certificate saved by Bob works too, until its end: at most `vms.member_validity`. |
| `true` | **Nobody can connect through the host**, not even Alice, until the machine confirms or the certificates of Bob expire. Also when the machine answers, the new connections are refused for a moment during `unshare`. |

- **To end it at once:** `guest reboot`, for a [persistent machine](persistent-vms.md). At each start the machine has a new CA, so the old certificates aren't valid anymore. Destroy a temporary one.
- **With an older daemon**, that doesn't know the lists, the confirmation never arrives: the revocation is completed when the certificates of Bob expire.
- **To follow it:** the events `vm.unshared`, with the state `revocation_pending`, and `vm.access_revoked` at the end. With `guest list --json`, Alice sees `revocation_pending` with the names, and `access_blocked` if the host refuses the connections.
- `strict_revocation` protects only the ports of `pawaanpu-hostd`. If your `args` make the machine reachable in another way, those connections aren't blocked.

### Use more computers

You can also use the same machine **from several computers**. The host recognizes a person by the name in the certificate, so create a certificate with the same name for each computer. For the same reason, be careful who can get a certificate with your name.

## 9. Give the machines to an AI client

`pawaanpu-mcp` has six tools for the machines: `vm_flavors`, `vm_create`, `vm_list`, `vm_status`, `vm_renew` and `vm_destroy`. A new machine becomes a runtime, so the other tools work on it as on any node.

Add the host to `mcp.yml`. No runtime is necessary:

```console
$> cat > mcp.yml <<EOF
runtime_ca: $PWD/pki/ca.crt
hosts:
  - {name: host1, address: "localhost:8446"}
tools: ["vm_*", "runtime_*", "workspace_*", "exec_*", "file_*", "archive_*", "transfer_*"]
local:
  cert: $PWD/pki/assistant.crt
  key: $PWD/pki/assistant.key
  roots:
    - {name: hello, path: $PWD/hello}
EOF
```

Try the tools by hand. This script sends one call, as an AI client does:

```console
$> cat > tool.sh <<'EOF'
#!/bin/sh
# Usage: tool.sh <tool> <arguments in JSON>
{
  echo '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"test","version":"1"}}}'
  echo '{"jsonrpc":"2.0","method":"notifications/initialized"}'
  printf '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"%s","arguments":%s}}\n' "$1" "$2"
  sleep ${WAIT:-2}
} | pawaanpu-mcp stdio -c mcp.yml 2> mcp.log | jq 'select(.id == 2) | .result | .structuredContent // .content[0].text'
EOF
$> chmod +x tool.sh
$> ./tool.sh vm_flavors '{}' | jq -c '.flavors[] | {host, flavor, cpus, memory_mib, network}'
{"host":"host1","flavor":"small","cpus":1,"memory_mib":512,"network":"none"}
$> WAIT=12 ./tool.sh vm_create '{"flavor": "small", "ttl_minutes": 10}' | tee vm.json
{
  "expires_at": "2026-12-30T00:27:19Z",
  "flavor": "small",
  "host": "host1",
  "labels": {
    "flavor": "small",
    "os": "alpine"
  },
  "runtime_id": "small-8a336b16",
  "state": "running"
}
$> vm=$(jq -r .runtime_id vm.json)
$> ./tool.sh workspace_create '{"runtime_id": "'$vm'"}' | jq -c '{id, owner}'
{"id":"ws-2622daaa955c04b80ce1","owner":"cert:assistant"}
$> ./tool.sh vm_destroy '{"runtime_id": "'$vm'"}' | jq -c .
{"ok":true}
```

Now ask an AI client. This example uses [Claude Code](ai-client/claude-code.md). For Codex, OpenCode, Pi or a local model, use the commands of [their chapters](ai-client/_index.md#8-choose-your-ai-client) with this `mcp.yml` and this request:

```console
$> cat > request.txt <<'EOF'
Use only the pawaanpu tools:
1. Create a virtual machine with the smallest flavor, for 10 minutes.
2. In that machine create a workspace, upload the local directory hello:. to src, run "sh src/build.sh" and read its log.
3. Destroy the machine and check with vm_list that nothing remains.
Answer with the id of the machine, the exit code and the output of the command.
EOF
$> cat > mcp.json <<EOF
{"mcpServers": {"pawaanpu": {"command": "pawaanpu-mcp", "args": ["stdio", "-c", "$PWD/mcp.yml"]}}}
EOF
$> claude -p "$(cat request.txt)" --mcp-config mcp.json --strict-mcp-config \
    --tools "" --allowedTools "mcp__pawaanpu" --no-session-persistence < /dev/null
```

This is a real answer. The words change every time:

````text
- **Machine id:** `small-698eebcf` (flavor `small`, 10 minutes)
- **Exit code:** 0
- **Output of `sh src/build.sh`:**
  ```
  Built by mottainai-pawaanpu on mottainai-small-698eebcf
  ```

The machine is destroyed, and `vm_list` now returns no machines.
````

To see every tool that Claude calls to create, use and destroy the machine, read [the recorded example](ai-client/claude-code.md#let-claude-create-and-destroy-its-machine).

If the AI client forgets the machine, it expires after its `ttl`. Leave the confirmation on for `vm_create` and `vm_destroy` if you work interactively, and give the AI client only small flavors without network.

## 10. Read what happened

The log of the host records who created and removed each machine, and why:

```console
$> jq -r 'select(.audit) | [.time[11:19], .user, .status, .action, .guest] | join("  ")' hostd.log
00:17:08  alice  202  create  small-08c8febf
00:17:12  bob  404  destroy  small-08c8febf
00:17:12  bob  404  create
00:17:12  alice  202  create  small-c5f40f60
00:17:17  alice  429  create
00:17:17  alice  200  destroy  small-c5f40f60
00:17:17  alice  200  renew  small-08c8febf
00:17:17  alice  200  destroy  small-08c8febf
00:17:19  assistant  202  create  small-8a336b16
00:17:34  assistant  200  destroy  small-8a336b16
00:17:39  assistant  202  create  small-698eebcf
00:17:56  assistant  200  destroy  small-698eebcf
$> grep '"msg":"vm' hostd.log | tail -n 2
{"time":"2026-12-30T00:17:43.959142872Z","level":"INFO","msg":"vm ready","guest":"small-698eebcf","flavor":"small","owner":"assistant","endpoint":"vsock","duration_ms":4345}
{"time":"2026-12-30T00:17:56.282963351Z","level":"INFO","msg":"vm removed","guest":"small-698eebcf","owner":"assistant","reason":"destroyed by assistant","age":"17s"}
```

### If the service is interrupted

`pawaanpu-hostd` writes the owner and the expiration of each temporary machine in its directory, `machine.yml` inside `vms.state_dir`. If the service is killed, at the next start it destroys the temporary machines that remain, **also those that haven't expired yet**: it terminates QEMU if it's still running, removes the disk and adds the event `vm.removed`, with the reason `host daemon interrupted`. For a machine that must survive, use a [persistent one](persistent-vms.md).

## 11. Remove everything

Stopping `pawaanpu-hostd` also destroys the temporary machines that remain:

```console
$> kill $hostd
$> cd && rm -r ~/pawaanpu-flavors
```

## If something doesn't work

| Symptom | What to check |
| --- | --- |
| `the machine can't live after …, the end of its CA` | The total life is limited by `vms.ca_validity`. Use a shorter `--ttl`, or create another machine. |
| `the daemon of the machine can't renew its certificate` | The image contains an old daemon. [Prepare the image](image-remotes.md#prepare-the-image-with-the-hooks) again with the new one. |
| `VM_FAILED: the machine didn't renew its certificate` | The daemon in the machine doesn't answer. The expiration hasn't changed: retry before it. |
| `VM_FAILED: the machine didn't start` | The reason is in the log of the host, on the line `vm creation failed`, with the last messages of the console. |
| `flavor …: no such file or directory` at start | The path of `image`, and that the user of `pawaanpu-hostd` can read it. |
| `RESOURCE_EXHAUSTED` | A limit of `vms`: see the machines with `guest list`. If the message is about the requests, a limit of [`manage.limits`](../remote.md#start-and-stop-the-guests). |
| `didn't confirm the revocation` | The machine doesn't answer: [what you can do](#if-the-machine-doesnt-confirm). |
| `NOT_AVAILABLE: the creation and the removal of the machines aren't enabled on this host` | `vms.enabled` is `false`, or there are no flavors. |
| `NOT_FOUND: flavor …` | The rules `flavors` in `manage.access`. |
| `vsock not available` | Load `vhost_vsock`, or set `transport: tcp` in the flavor for an image that listens on TCP. |

## Next steps

- [Find other images](image-remotes.md) on the public servers.
- [Keep a machine](persistent-vms.md) without an expiration, and reboot it without breaking the work.
- Use the same host for the [tasks of Mottainai CI](mottainai-ci.md#6-take-the-machines-from-another-host).
- Keep it running [as a service](../remote.md#create-virtual-machines).
- [Serve remote AI clients](../mcp.md#virtual-machines-for-ai-clients): each user sees only their own machines.
