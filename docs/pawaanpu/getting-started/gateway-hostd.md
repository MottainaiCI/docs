---
title: "Control who can do what on your machines"
linkTitle: "Access rules with gateway and hostd"
---

Two virtual machines, three people, different rights. The gateway decides who can work in the machines, and `pawaanpu-hostd` who can start and stop them. In this guide you build the whole chain, then try to break each rule.

| Person | On `vm-dev` | On `vm-prod` | Start and stop |
| --- | --- | --- | --- |
| `alice`, developer | Everything | Only read the state | Only reboot `vm-dev` |
| `bob`, release manager | Everything | Everything | Nothing |
| `olga`, operator | Nothing | Nothing | Everything, on both |

{{< modules "Two paths, two sets of rules" >}}
columns: 4
zones:
  - {title: "Host of the machines", at: [3, 1, 4, 2]}
nodes:
  - {id: a, title: "alice, bob", detail: [Work in the, machines], at: [1, 1]}
  - {id: o, title: olga, detail: [Starts and stops, the machines], at: [1, 2]}
  - {id: g, title: Gateway, detail: ["Port 7443", Rules on users], at: [2, 1], main: true}
  - {id: h, title: hostd, detail: ["8443–8445: forward", "8446: manage"], at: [3, 1], main: true}
  - {id: d, title: vm-dev, detail: [Admits only the, gateway], at: [4, 1]}
  - {id: p, title: vm-prod, detail: [Admits only the, gateway], at: [4, 2]}
edges:
  - {from: a, to: g}
  - {from: g, to: h}
  - {from: o, to: h}
  - {from: h, to: d}
  - {from: h, to: p}
{{< /modules >}}

Each control works on its own. If one is wrong, the others remain:

| # | Where | Question | Setting |
| --- | --- | --- | --- |
| 1 | Gateway | What can this user do, and on which machines? | `access` |
| 2 | Gateway | Which host can publish which machines? | `registrars` |
| 3 | hostd | Who can start and stop which machines? | `manage.access` |
| 4 | Machine | Does the request come from the gateway? Which operations are possible at all? | `allowed`, `delegated_policy`, `delegated_isolation` |
| 5 | Network | Who can reach the ports of hostd? | Firewall |

This guide is complete: you don't need the previous ones. You can try it on **one computer** by copying the commands in order, in the same terminal. For real use, run each step on the machine that it names. The **Copy** button leaves out the prompt `$>` and the output.

## 1. Install the programs

You need Linux on an AMD64 computer with `/dev/kvm` and `/dev/vhost-vsock`. On Macaroni OS:

```console
$> sudo anise install dev-util/mottainai-pawaanpu dev-util/pawaanpuctl dev-util/pawaanpu-gateway dev-util/pawaanpu-hostd
$> sudo anise install app-emulation/qemu dev-libs/libisoburn net-misc/curl app-misc/jq-bin
$> sudo modprobe vhost_vsock
$> sudo setfacl -m u:$(id -un):rw /dev/kvm /dev/vhost-vsock
```

On another distribution, install QEMU, `xorriso`, `curl` and `jq`, and [the binaries or the sources](../setup.md#install-the-programs) of Pawaanpu with its OpenRC files. In an Incus or LXD container, [add the devices with a profile](../virtual-machines.md#run-qemu-in-an-incus-or-lxd-container).

## 2. Create the certificates

```console
$> mkdir -p ~/pawaanpu-acl && cd ~/pawaanpu-acl
$> pawaanpuctl pki -d pki ca
$> for user in alice bob olga host1; do pawaanpuctl pki -d pki client $user; done
$> for vm in vm-dev vm-prod; do pawaanpuctl pki -d pki server $vm $vm; done
$> pawaanpuctl pki -d pki server gateway localhost 127.0.0.1
$> pawaanpuctl pki -d pki server hostd localhost 127.0.0.1
$> pawaanpuctl pki -d delegation ca
```

`host1` is the identity of hostd when it publishes its machines on the gateway. `delegation` is a separate authority that only the gateway uses: it signs a short-lived certificate for each user. For real use, replace `localhost 127.0.0.1` with the DNS names of the two servers.

## 3. Create the image

The configuration of the machine contains control number 4. `allowed` admits only the users of the gateway, `delegated_policy` limits them to building, and `delegated_isolation` runs their commands without network.

```console
$> mkdir -p seed
$> cp /usr/bin/mottainai-pawaanpu /usr/bin/pawaanpuctl delegation/ca.crt seed/
$> cp /etc/init.d/mottainai-pawaanpu seed/mottainai-pawaanpu.initd
$> cp /etc/conf.d/mottainai-pawaanpu seed/mottainai-pawaanpu.confd
$> echo "instance-id: pawaanpu-acl" > seed/meta-data
$> cat > seed/config.yml <<'EOF'
agent:
  name: vm
policies:
  build:
    allow: [runtime.read, workspace.*, execution.*, archive.*, filesystem.*]
isolation_profiles:
  closed:
    network: none
tls_profiles:
  default-mtls:
    delegation_ca: /etc/mottainai-pawaanpu/delegation-ca.crt
transports:
  vsock:
    enabled: true
    access:
      allowed: ["delegated:*"]
      delegated_policy: build
      delegated_isolation: closed
execution:
  user: mottainai-pawaanpu
EOF
```

Never leave `allowed` empty on a shared network. Without it, the machine admits **every** certificate of your authority, so `alice` could skip the gateway and its rules.

Create the image. Alpine Linux runs this script at its first start, then the machine stops:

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
install -m 0644 config.yml /etc/mottainai-pawaanpu/config.yml
install -m 0644 ca.crt /etc/mottainai-pawaanpu/delegation-ca.crt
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

## 4. Write the script for the machines

hostd doesn't know QEMU: it runs this script for every action. The action is in `PAWAANPU_ACTION`, the machine is the argument.

```console
$> cat > vm.sh <<'EOF'
#!/bin/sh
# Hook of pawaanpu-hostd: vm.sh <machine>
set -e
cd "$(dirname "$0")"
P=opt/org.mottainai.pawaanpu

start() {
  if [ -e $1.pid ]; then echo "$1 is already running" >&2; exit 1; fi
  [ -e $1.qcow2 ] || qemu-img create -q -f qcow2 -b pawaanpu.qcow2 -F qcow2 $1.qcow2
  qemu-system-x86_64 -machine pc -accel kvm -accel tcg -cpu max -smp 1 -m 512 \
    -display none -daemonize -pidfile $1.pid -smbios type=1,product=$1 \
    -drive file=$1.qcow2,if=virtio \
    -nic none -device vhost-vsock-pci,guest-cid=$PAWAANPU_GUEST_CID \
    -fw_cfg name=$P/server.crt,file=pki/$1.crt \
    -fw_cfg name=$P/server.key,file=pki/$1.key \
    -fw_cfg name=$P/ca.crt,file=pki/ca.crt
}

stop() {
  kill $(cat $1.pid)
  while [ -e $1.pid ]; do sleep 0.2; done
}

case $PAWAANPU_ACTION in
start) start $1 ;;
stop) stop $1 ;;
reboot) stop $1; start $1 ;;
pause) kill -STOP $(cat $1.pid) ;;
resume) kill -CONT $(cat $1.pid) ;;
esac
EOF
$> chmod 755 vm.sh
```

This script is only for the guide: `stop` is like removing the power, and with the systemd service the machines would stop together with hostd. The repository has scripts for Incus, LXD and libvirt in [`integrations/examples/hooks`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/develop/integrations/examples/hooks).

## 5. Start the gateway

```console
$> cat > gateway.yml <<EOF
address: 127.0.0.1:7443
cert: $PWD/pki/gateway.crt
key: $PWD/pki/gateway.key
runtime_ca: $PWD/pki/ca.crt
delegation:
  ca: $PWD/delegation/ca.crt
  key: $PWD/delegation/ca.key
authentication:
  client_ca: $PWD/pki/ca.crt
registrars:                       # Control 2
  - users: ["mtls:host1"]
    runtimes: ["vm-*"]
access:                           # Control 1
  - users: ["mtls:bob"]
    runtimes: ["vm-*"]
    allow: ["*"]
  - users: ["mtls:alice"]
    runtimes: ["vm-dev"]
    allow: ["*"]
  - users: ["mtls:alice"]
    runtimes: ["vm-prod"]
    allow: ["runtime.read"]
EOF
$> pawaanpu-gateway -c gateway.yml 2> gateway.log &
$> gateway=$!
```

There are no machines here: hostd will publish them. The first rule that matches the user and the machine applies, and without a rule the machine is invisible. To use groups or an identity provider instead of names, see [Sign in with OIDC](oidc.md).

## 6. Start hostd

hostd publishes its machines with an address that the gateway can reach. The gateway refuses `127.0.0.1`, also on one computer: otherwise a host could direct it to its internal services. Take the address of this computer on the network:

```console
$> host_ip=$(ip -4 route get 192.0.2.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')
$> echo $host_ip
192.0.2.10
$> cat > hostd.yml <<EOF
public:
  address: $host_ip
guests:
  - id: vm-dev
    endpoint: {transport: vsock, cid: 105}
  - id: vm-prod
    endpoint: {transport: vsock, cid: 106}
health_interval: 2s
hooks:
  start: $PWD/vm.sh
  stop: $PWD/vm.sh
  reboot: $PWD/vm.sh
  pause: $PWD/vm.sh
  resume: $PWD/vm.sh
manage:                           # Control 3
  address: 127.0.0.1:8446
  cert: $PWD/pki/hostd.crt
  key: $PWD/pki/hostd.key
  client_ca: $PWD/pki/ca.crt
  access:
    - users: [olga]
      guests: ["vm-*"]
      actions: ["*"]
    - users: [alice]
      guests: [vm-dev]
      actions: [reboot]
announce:
  url: https://localhost:7443
  cert: $PWD/pki/host1.crt
  key: $PWD/pki/host1.key
  ca: $PWD/pki/ca.crt
  host: $host_ip
  interval: 5s
EOF
$> pawaanpu-hostd -c hostd.yml 2> hostd.log &
$> hostd=$!
$> sleep 1; grep 'management started' hostd.log
{"time":"2026-12-29T23:57:50.61933543Z","level":"INFO","msg":"management started","address":"127.0.0.1:8446","actions":["start","stop","reboot","pause","resume"],"flavors":[]}
```

The ports 8443–8445 are now open on your network. Only the gateway can use the machines, as you check in step 9. To use `manage` from other computers, set its address to `0.0.0.0:8446`.

## 7. Start the machines as Olga

These two functions choose the person for each command. `ctl` uses the management of hostd, `api` the gateway:

```console
$> ctl() { who=$1; shift; pawaanpuctl guest --host localhost:8446 --cert pki/$who.crt --key pki/$who.key --ca pki/ca.crt "$@"; }
$> api() { who=$1; path=$2; shift 2; curl -s --cacert pki/ca.crt --cert pki/$who.crt --key pki/$who.key "https://localhost:7443/api/v1/runtimes$path" "$@"; }
$> ctl olga list
ID       STATE  HEALTHY  OWNER  EXPIRES  ACTIONS
vm-dev   -      false    -      -        start,stop,reboot,pause,resume
vm-prod  -      false    -      -        start,stop,reboot,pause,resume
$> ctl olga start vm-dev
$> ctl olga start vm-prod
```

Wait until hostd has published both on the gateway:

```console
$> until [ "$(api bob '' | jq '.runtimes | length')" = 2 ]; do sleep 1; done
$> ctl olga list
ID       STATE  HEALTHY  OWNER  EXPIRES  ACTIONS
vm-dev   -      true     -      -        start,stop,reboot,pause,resume
vm-prod  -      true     -      -        start,stop,reboot,pause,resume
$> api bob '' | jq -c '.runtimes[] | {id, status}'
{"id":"vm-dev","status":"online"}
{"id":"vm-prod","status":"online"}
```

{{< sequence "From the start to the first command" >}}
actors:
  - {id: o, title: olga, detail: Certificate}
  - {id: h, title: hostd, detail: host1}
  - {id: g, title: Gateway, detail: Rules on users}
  - {id: v, title: vm-dev, detail: vsock 105}
steps:
  - {from: o, to: h, text: Start vm-dev}
  - {from: h, to: h, text: "Control 3, then vm.sh"}
  - {from: v, to: h, text: The daemon answers, reply: true}
  - {from: h, to: g, text: Publish vm-dev}
  - {from: g, to: g, text: "Control 2"}
  - {from: g, to: h, text: "Request of alice, after control 1"}
  - {from: h, to: v, text: Encrypted bytes}
  - {from: v, to: v, text: "Control 4"}
{{< /sequence >}}

## 8. Work as Alice and Bob

Alice works on `vm-dev`:

```console
$> json='Content-Type: application/json'
$> ws=$(api alice /vm-dev/workspaces -X POST | jq -r .id)
$> api alice /vm-dev/workspaces/$ws | jq -c '{id, owner, isolation: .isolation.profile}'
{"id":"ws-46bc819ed048904d8dd2","owner":"delegated:mtls:alice","isolation":"closed"}
$> run=$(api alice /vm-dev/executions -H "$json" -d '{"workspace_id": "'$ws'", "command": ["id", "-un"]}' | jq -r .id)
$> api alice "/vm-dev/executions/$run/logs?follow=true" -H 'Accept: text/plain'
pawaanpu
```

The machine knows that the owner is Alice, and assigned the isolation `closed` by itself. Bob does the same on `vm-prod`:

```console
$> api bob /vm-prod/workspaces -X POST | jq -c '{id, owner}'
{"id":"ws-a28dec9b27d996ea01d0","owner":"delegated:mtls:bob"}
```

## 9. Try to break the rules

**Control 1: Alice on `vm-prod`.** She can read its state, but not work there. Olga doesn't see any machine from the gateway:

```console
$> api alice /vm-prod/health | jq -c '{status}'
{"status":"STATUS_SERVING"}
$> api alice /vm-prod/workspaces -X POST | jq -c .
{"error":{"code":"PERMISSION_DENIED","message":"operation not permitted: permission workspace.create missing"}}
$> api olga '' | jq -c .
{"runtimes":[]}
```

**Control 2: a false machine.** Alice tries to publish a machine, then `host1` tries a name that isn't its own:

```console
$> body='{"endpoint": {"transport": "tcp", "host": "203.0.113.7"}}'
$> api alice /vm-dev/registration -X PUT -H "$json" -d "$body" | jq -c .
{"error":{"code":"PERMISSION_DENIED","message":"operation not permitted"}}
$> api host1 /db-1/registration -X PUT -H "$json" -d "$body" | jq -c .
{"error":{"code":"PERMISSION_DENIED","message":"operation not permitted"}}
```

Even if hostd were compromised and published a wrong address, the gateway would refuse the connection: that computer doesn't have the certificate of `vm-dev`.

**Control 3: the power button.** Alice can only reboot `vm-dev`, and `vm-prod` doesn't exist for her. Bob has no rule at all:

```console
$> ctl alice list
ID      STATE  HEALTHY  OWNER  EXPIRES  ACTIONS
vm-dev  -      true     -      -        reboot
$> ctl alice stop vm-dev
ERROR: PERMISSION_DENIED: stop of vm-dev not permitted
$> ctl alice stop vm-prod
ERROR: NOT_FOUND: guest vm-prod not found
$> ctl bob list
ID  STATE  HEALTHY  OWNER  EXPIRES  ACTIONS
```

**Control 4: skip the gateway.** Alice has a valid certificate and connects to the machine directly through hostd. The machine refuses her:

```console
$> pawaanpuctl -e tcp:$host_ip --server-name vm-dev --cert pki/alice.crt --key pki/alice.key --ca pki/ca.crt workspace list
ERROR: client not authorized
```

The policy of the machine also wins over the gateway. Bob has `allow: ["*"]`, but `build` doesn't include the secrets:

```console
$> api bob /vm-prod/secrets -H "$json" -d '{"name": "key", "value": "c2VjcmV0"}' | jq -c .
{"error":{"code":"PERMISSION_DENIED","reason":"ERROR_REASON_POLICY","message":"operation not permitted by the policy of the client: secrets.inject"}}
```

## 10. Close the ports

Control 5. hostd can't recognize the users on the ports 8443–8445, because it only forwards encrypted connections. The machines refuse who isn't admitted, but anyone could still occupy the connections. On the host, let only the gateway use them, here `10.0.0.5`. Save this as `pawaanpu.nft`:

```text
table inet pawaanpu {
  chain input {
    type filter hook input priority filter; policy accept;
    tcp dport 8443-8445 ip saddr 10.0.0.5 accept
    tcp dport 8443-8445 drop
  }
}
```

On a real host, load it with `sudo nft -f pawaanpu.nft`. **Don't load it now** if you use one computer for this guide: it would also block your gateway. Port 8446 needs no rule: it asks for a certificate.

## 11. Stop a machine

When Olga stops `vm-prod`, hostd removes it from the gateway:

```console
$> ctl olga stop vm-prod
$> until [ "$(api bob '' | jq '.runtimes | length')" = 1 ]; do sleep 1; done
$> api bob /vm-prod/workspaces | jq -c .
{"error":{"code":"NOT_FOUND","message":"runtime not found"}}
```

`pause` has the same effect, but the machine keeps its memory. After `resume`, the workspace of Alice is still there:

```console
$> ctl olga pause vm-dev
$> until [ "$(api bob '' | jq '.runtimes | length')" = 0 ]; do sleep 1; done
$> ctl olga resume vm-dev
$> until [ "$(api bob '' | jq '.runtimes | length')" = 1 ]; do sleep 1; done
$> api alice /vm-dev/workspaces | jq -c '.workspaces[] | {id, owner}'
{"id":"ws-46bc819ed048904d8dd2","owner":"delegated:mtls:alice"}
```

## 12. Read who did what

The gateway records the work in the machines, hostd their starts and stops:

```console
$> jq -r 'select(.audit and .status >= 400) | [.time[11:19], .user, .status, .route, .runtime] | join("  ")' gateway.log
23:58:01  mtls:alice  403  POST /api/v1/runtimes/{runtime}/workspaces  vm-prod
23:58:01  mtls:alice  403  PUT /api/v1/runtimes/{runtime}/registration  vm-dev
23:58:01  mtls:host1  403  PUT /api/v1/runtimes/{runtime}/registration  db-1
23:58:01  mtls:bob  403  POST /api/v1/runtimes/{runtime}/secrets  vm-prod
23:58:06  mtls:bob  404  GET /api/v1/runtimes/{runtime}/workspaces  vm-prod
$> jq -r 'select(.audit) | [.time[11:19], .user, .status, .action, .guest] | join("  ")' hostd.log
23:57:51  olga  200  start  vm-dev
23:57:51  olga  200  start  vm-prod
23:58:01  alice  403  stop  vm-dev
23:58:01  alice  404  stop  vm-prod
23:58:02  olga  200  stop  vm-prod
23:58:06  olga  200  pause  vm-dev
23:58:16  olga  200  resume  vm-dev
```

When something is refused, the answer tells you which control to look at:

| Answer | Control |
| --- | --- |
| Gateway: `PERMISSION_DENIED`, or a machine that you don't see | 1, `access`. If the rule is right, 4: the policy of the machine. |
| hostd log: `registration failed` | 2, `registrars` |
| `pawaanpuctl guest`: `PERMISSION_DENIED` or `NOT_FOUND` | 3, `manage.access` |
| `client not authorized` | 4, `allowed` in the machine |
| Timeout on 8443–8445 | 5, the firewall |

## 13. Remove a person

There's no list of revoked certificates. To exclude `alice` immediately, remove her rules from `gateway.yml` and `hostd.yml`, then restart both. You don't touch the machines, because they trust only the gateway. Without a gateway, you would have to change `allowed` in every machine.

## 14. Remove everything

```console
$> ctl olga stop vm-dev
$> kill $hostd $gateway
$> cd && rm -r ~/pawaanpu-acl
```

## Next steps

- Keep them running with the services `pawaanpu@gateway` and `pawaanpu@hostd`. Give hostd [access to the hypervisor](../remote.md#start-and-stop-the-guests).
- Give each user a [different isolation](../isolation.md#assign-a-profile) inside the machines.
- Read all the settings in [Access and listeners](../access.md).
