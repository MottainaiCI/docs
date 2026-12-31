---
title: "Reach virtual machines from another computer"
linkTitle: "Virtual machines with hostd"
---

vsock connects a computer only to its own virtual machines. With `pawaanpu-hostd` on that computer, clients on the network reach each machine by name: `vm1`, `vm2`. The machines still need no network card and no open port.

{{< modules "One host, two machines" >}}
columns: 3
zones:
  - {title: "Host of the machines", at: [2, 1, 3, 2]}
nodes:
  - {id: c, title: pawaanpuctl, detail: [Certificate of alice, Asks for vm1 or vm2], at: [1, 1]}
  - {id: h, title: pawaanpu-hostd, detail: ["TCP 8443, 8444, 8445", Reads only the name], at: [2, 1], main: true}
  - {id: a, title: Machine vm1, detail: [vsock address 105, Certificate of vm1], at: [3, 1]}
  - {id: b, title: Machine vm2, detail: [vsock address 106, Certificate of vm2], at: [3, 2]}
edges:
  - {from: c, to: h, text: TLS}
  - {from: h, to: a, text: vsock}
  - {from: h, to: b, text: vsock}
{{< /modules >}}

You need the image `pawaanpu.qcow2` and the certificates in `pki`, created in steps 1 to 5 of [Run a node in a virtual machine](virtual-machine.md). From there on, this guide is complete. You can use one computer for everything, or a second one as the client.

Copy the commands in order, in the same terminal. The **Copy** button leaves out the prompt `$>` and the output.

## 1. Install pawaanpu-hostd

On the host of the machines. On Macaroni OS:

```console
$> sudo anise install dev-util/pawaanpu-hostd app-misc/jq-bin
```

On another distribution, install `jq` and use [the binary or the sources](../setup.md#install-the-programs) of Pawaanpu.

## 2. Create a certificate for each machine

The name in the certificate must be the name that clients ask for. The first argument is the name of the files, the others are the names in the certificate. This also replaces the certificate of `vm1` of the previous guide, which didn't contain its name:

```console
$> cd ~/pawaanpu-vm
$> rm -f pki/vm1.crt pki/vm1.key
$> pawaanpuctl pki -d pki server vm1 vm1
$> pawaanpuctl pki -d pki server vm2 vm2
$> ls pki/vm*
pki/vm1.crt
pki/vm1.key
pki/vm2.crt
pki/vm2.key
```

## 3. Start two machines

Each machine has a name, a vsock address and its certificate. `-smbios` writes the name in the machine, to recognize it later:

```console
$> cat > start-guest.sh <<'EOF'
#!/bin/sh
# Usage: start-guest.sh <name> <vsock address>
set -e
P=opt/org.mottainai.pawaanpu
qemu-img create -q -f qcow2 -b pawaanpu.qcow2 -F qcow2 $1.qcow2
qemu-system-x86_64 -machine pc -accel kvm -accel tcg -cpu max -smp 1 -m 512 \
  -display none -daemonize -pidfile $1.pid -smbios type=1,product=$1 \
  -drive file=$1.qcow2,if=virtio \
  -nic none -device vhost-vsock-pci,guest-cid=$2 \
  -fw_cfg name=$P/server.crt,file=pki/$1.crt \
  -fw_cfg name=$P/server.key,file=pki/$1.key \
  -fw_cfg name=$P/ca.crt,file=pki/ca.crt
EOF
$> sh start-guest.sh vm1 105
$> sh start-guest.sh vm2 106
```

If `vm1` of the previous guide is still running, stop it first with `kill $(cat vm1.pid)`.

## 4. Start pawaanpu-hostd

The configuration gives a stable name to each address:

```console
$> cat > hostd.yml <<'EOF'
public:
  address: 0.0.0.0
  ports: {control: 8443, data: 8444, events: 8445}
  domain: host1.example.org
guests:
  - id: vm1
    endpoint: {transport: vsock, cid: 105}
  - id: vm2
    endpoint: {transport: vsock, cid: 106}
health_interval: 5s
status: 127.0.0.1:9465
EOF
$> pawaanpu-hostd -c hostd.yml 2> hostd.log &
$> hostd=$!
```

`pawaanpu-hostd` needs no privileges, no certificate and no key: it doesn't open the TLS connections, it only forwards them. Only the optional port to [start and stop the machines](../remote.md#start-and-stop-the-guests) needs a certificate.

It also can't limit the users: each machine decides whom to admit with `allowed`, here only `alice`. Without `allowed`, a machine admits every certificate of its authority.

Wait until both machines answer, then read the log:

```console
$> until [ $(grep -c '"healthy":true' hostd.log) -ge 2 ]; do sleep 1; done
$> cat hostd.log
{"time":"2026-12-29T23:24:58.246429172Z","level":"INFO","msg":"host daemon started","planes":[{"plane":"control","address":"[::]:8443","active":0,"total":0,"refused":0,"received_bytes":0,"sent_bytes":0},{"plane":"data","address":"[::]:8444","active":0,"total":0,"refused":0,"received_bytes":0,"sent_bytes":0},{"plane":"events","address":"[::]:8445","active":0,"total":0,"refused":0,"received_bytes":0,"sent_bytes":0}]}
{"time":"2026-12-29T23:25:03.248090516Z","level":"INFO","msg":"guest state changed","guest":"vm2","healthy":true,"error":null}
{"time":"2026-12-29T23:25:03.248393448Z","level":"INFO","msg":"guest state changed","guest":"vm1","healthy":true,"error":null}
```

| Message | Meaning |
| --- | --- |
| `host daemon started` | The ports are open. `planes` shows their addresses and the connections in progress. |
| `guest state changed`, `healthy: true` | All three planes of the machine answer. |
| `guest state changed`, `healthy: false` | At least one doesn't. `error` explains why. This is normal while a machine starts. |

## 5. Connect by name

{{< sequence "How hostd finds the machine" >}}
actors:
  - {id: c, title: pawaanpuctl, detail: Certificate of alice}
  - {id: h, title: pawaanpu-hostd, detail: host1.example.org}
  - {id: v, title: Machine vm2, detail: vsock address 106}
steps:
  - {from: c, to: h, text: "TLS connection for the name vm2"}
  - {from: h, to: h, text: "Read the name, find address 106"}
  - {from: h, to: v, text: Forward the encrypted bytes}
  - {from: v, to: c, text: Certificate of vm2, reply: true}
  - {from: c, to: v, text: "Certificate of alice, then the commands"}
  - {from: v, to: c, text: Output, reply: true}
{{< /sequence >}}

On the client you need `pawaanpuctl` and the files `alice.crt`, `alice.key` and `ca.crt`. If the client is another computer, copy them there and set `HOST` to the address of the host:

```console
$> export HOST=127.0.0.1
$> export PAWAANPU_CERT=pki/alice.crt PAWAANPU_KEY=pki/alice.key PAWAANPU_CA=pki/ca.crt
$> mkdir -p hello
$> pawaanpuctl -e tcp:$HOST --server-name vm1 run --workspace-from ./hello -- cat /sys/class/dmi/id/product_name
vm1
$> pawaanpuctl -e tcp:$HOST --server-name vm2 run --workspace-from ./hello -- cat /sys/class/dmi/id/product_name
vm2
```

Same address and same ports, but two machines. `--server-name` is needed only without DNS. With a DNS record for `*.host1.example.org`, and that name in the certificates, the endpoint is enough:

```text
pawaanpuctl pki -d pki server vm1 vm1 vm1.host1.example.org
pawaanpuctl -e tcp:vm1.host1.example.org info
```

## 6. Check the state

The address `status` answers only on the host:

```console
$> curl -s http://127.0.0.1:9465/status | jq -c '.guests[]'
{"id":"vm1","labels":null,"endpoint":{"transport":"vsock","cid":105},"healthy":true,"checked_at":"2026-12-29T23:25:03.248418816Z"}
{"id":"vm2","labels":null,"endpoint":{"transport":"vsock","cid":106},"healthy":true,"checked_at":"2026-12-29T23:25:03.248136353Z"}
```

Ask for a machine that doesn't exist. `pawaanpu-hostd` closes the connection:

```console
$> pawaanpuctl -e tcp:$HOST --server-name vm9 info
ERROR: connection error: desc = "transport: authentication handshake failed: EOF"
```

## 7. See what happens when a machine stops

```console
$> kill $(cat vm2.pid)
$> until tail -n 1 hostd.log | grep -q '"healthy":false'; do sleep 1; done
$> tail -n 1 hostd.log
{"time":"2026-12-29T23:25:08.248923365Z","level":"INFO","msg":"guest state changed","guest":"vm2","healthy":false,"error":"control: dial vsock vm(106):5000: connect: no such device\ndata: dial vsock vm(106):5001: connect: no such device\nevents: dial vsock vm(106):5002: connect: no such device"}
$> pawaanpuctl -e tcp:$HOST --server-name vm1 health | jq -r .status
STATUS_SERVING
```

`vm1` isn't affected. Now start `vm2` again. Its disk is new, but its name is the same:

```console
$> rm vm2.qcow2
$> sh start-guest.sh vm2 106
$> until tail -n 1 hostd.log | grep -q '"healthy":true'; do sleep 1; done
$> tail -n 1 hostd.log
{"time":"2026-12-29T23:25:13.251082868Z","level":"INFO","msg":"guest state changed","guest":"vm2","healthy":true,"error":null}
```

## 8. Try a wrong address

Suppose that someone exchanges the two addresses in the configuration, or that the host reuses an address for another machine:

```console
$> kill $hostd
$> sed 's/cid: 105/cid: 0/; s/cid: 106/cid: 105/; s/cid: 0/cid: 106/' hostd.yml > wrong.yml
$> pawaanpu-hostd -c wrong.yml 2> wrong.log &
$> hostd=$!
$> until [ $(grep -c '"healthy":true' wrong.log) -ge 2 ]; do sleep 1; done
$> pawaanpuctl -e tcp:$HOST --server-name vm1 info
ERROR: connection error: desc = "transport: authentication handshake failed: tls: failed to verify certificate: x509: certificate is valid for vm2, mottainai-pawaanpu, not vm1"
```

The client asked for `vm1` and received the certificate of `vm2`, so it refused the machine before sending anything. The name in the certificate protects you, not the configuration of `pawaanpu-hostd`.

## 9. Keep it running

Install the configuration and use the service instead of the terminal:

```console
$> kill $hostd
$> sudo install -D -m 0644 hostd.yml /etc/mottainai-pawaanpu/hostd.yml
$> sudo systemctl enable --now pawaanpu@hostd     # or rc-update add pawaanpu-hostd; rc-service pawaanpu-hostd start
```

The service runs as the user `mottainai-pawaanpu`: [create it](../setup.md#create-the-user-of-the-commands) if it doesn't exist. With systemd, read the log with `journalctl -u pawaanpu@hostd`. With OpenRC, it's in `/var/log/mottainai/pawaanpu-hostd.log`.

If you create machines often, replace `guests` with a [`discovery` command](../remote.md#find-the-guests-automatically) that asks libvirt or Incus for the list.

## 10. Remove everything

```console
$> sudo systemctl disable --now pawaanpu@hostd     # or rc-service pawaanpu-hostd stop
$> kill $(cat vm1.pid) $(cat vm2.pid)
$> rm vm1.qcow2 vm2.qcow2 hostd.yml wrong.yml hostd.log wrong.log
```

## If something doesn't work

| Symptom | What to check |
| --- | --- |
| `healthy: false` doesn't change | The machine is running, and `cid` is its `guest-cid`. Test it on the host with `pawaanpuctl -e vsock:105 health`. |
| `address already in use` | Another program uses the ports, for example a Pawaanpu daemon on the host. Change `public.ports` and set the same ones on the client in `PAWAANPU_PORTS`. |
| The client reports a certificate for another name | The `cid` belongs to another machine, or the certificate was created with another name. |
| The client can't connect from another computer | The firewall of the host must allow the three ports. |

## Next steps

- [Start, stop and reboot the machines](../remote.md#start-and-stop-the-guests) from the client.
- Reach nodes behind a NAT with [a relay](relay.md).
- [Control who can do what](gateway-hostd.md) with a gateway in front of the machines.
- See the other options in [Remote connectivity](../remote.md#guests-of-a-hypervisor).
