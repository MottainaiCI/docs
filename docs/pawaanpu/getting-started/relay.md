---
title: "Reach a node behind a NAT"
linkTitle: "A node behind a NAT with relay"
---

A node in an office, a home or a private cloud often can't receive connections. With a relay, the node connects outwards to a public server, and clients reach it through that server. You don't open ports on the node or on its router.

{{< modules "The node calls, the relay connects" >}}
columns: 3
zones:
  - {title: Public server, at: [2, 1, 2, 1]}
  - {title: Private network, at: [3, 1, 3, 2]}
nodes:
  - {id: c, title: pawaanpuctl, detail: [Certificate of alice], at: [1, 1]}
  - {id: r, title: pawaanpu-relay, detail: ["TCP 9443, 9444, 9445", SSH 2222], at: [2, 1], main: true}
  - {id: t, title: pawaanpu-tunnel, detail: [Key of edge-1], at: [3, 1]}
  - {id: n, title: mottainai-pawaanpu, detail: [Listens on 127.0.0.1, Certificate of edge-1], at: [3, 2]}
edges:
  - {from: c, to: r, text: TLS}
  - {from: t, to: r, text: SSH}
  - {from: t, to: n}
{{< /modules >}}

| Machine | Programs | Files |
| --- | --- | --- |
| Relay, with a public address | `pawaanpu-relay` | Its SSH key and `relay.yml` |
| Node, behind the NAT | `mottainai-pawaanpu`, `pawaanpu-tunnel` | Server certificate, SSH key of the tunnel |
| Client | `pawaanpuctl` | Certificate of `alice` |

This guide is complete: you don't need the previous ones. You can try it on **one computer** by copying the commands in order, in the same terminal. For real use, run each step on the machine that it names. The **Copy** button leaves out the prompt `$>` and the output.

## 1. Install the programs

On Macaroni OS, for a test on one computer:

```console
$> sudo anise install dev-util/mottainai-pawaanpu dev-util/pawaanpuctl dev-util/pawaanpu-relay dev-util/pawaanpu-tunnel
$> sudo anise install net-misc/openssh app-misc/jq-bin
$> id mottainai-pawaanpu 2> /dev/null || sudo useradd --system --shell /sbin/nologin mottainai-pawaanpu
```

On three machines, install on each one only the programs of the table. `ssh-keygen`, from OpenSSH, only creates the keys: neither the relay nor the node needs an SSH server.

On another distribution, use [the binaries or the sources](../setup.md#install-the-programs) of Pawaanpu.

## 2. Create the certificates

On the client. `edge-1` is the name of the node. In the last command, the first `edge-1` is the name of the files, the others are the names in the certificate:

```console
$> mkdir -p ~/pawaanpu-relay && cd ~/pawaanpu-relay
$> pawaanpuctl pki -d pki ca
$> pawaanpuctl pki -d pki client alice
$> pawaanpuctl pki -d pki server edge-1 edge-1 edge-1.relay.example.org
$> ls pki
alice.crt
alice.key
ca.crt
ca.key
edge-1.crt
edge-1.key
```

The relay needs none of these files.

## 3. Prepare the node

Copy `ca.crt`, `edge-1.crt` and `edge-1.key` to the node, then install them there with the configuration. The daemon listens only on `127.0.0.1`: nobody can reach it from the network. If you already use the daemon, add these settings to yours.

```console
$> sudo install -d -m 0700 /etc/mottainai-pawaanpu/tls
$> sudo install -m 0644 pki/ca.crt /etc/mottainai-pawaanpu/tls/ca.crt
$> sudo install -m 0644 pki/edge-1.crt /etc/mottainai-pawaanpu/tls/server.crt
$> sudo install -m 0600 pki/edge-1.key /etc/mottainai-pawaanpu/tls/server.key
$> sudo tee /etc/mottainai-pawaanpu/config.yml > /dev/null <<'EOF'
agent:
  name: edge-1
transports:
  vsock:
    enabled: false
  tcp:
    enabled: true
    bind_address: 127.0.0.1
    access:
      allowed: [alice]
execution:
  user: mottainai-pawaanpu
EOF
$> sudo systemctl restart mottainai-pawaanpu     # or rc-service mottainai-pawaanpu restart
```

## 4. Create the SSH keys

One key identifies the relay, the other identifies the node. They have nothing to do with the SSH users of the machines:

```console
$> ssh-keygen -q -t ed25519 -N '' -C relay -f relay_key
$> ssh-keygen -q -t ed25519 -N '' -C edge-1 -f edge-1_key
$> ls *_key*
edge-1_key
edge-1_key.pub
relay_key
relay_key.pub
```

| File | Stays on | Its `.pub` goes to |
| --- | --- | --- |
| `relay_key` | Relay | Node, to recognize the relay |
| `edge-1_key` | Node | Relay, to recognize the node |

## 5. Start the relay

On the relay. Each node has its own key and name:

```console
$> cat > relay.yml <<EOF
ssh:
  address: 0.0.0.0:2222
  host_key: $PWD/relay_key
public:
  address: 0.0.0.0
  ports: {control: 9443, data: 9444, events: 9445}
  domain: relay.example.org
runtimes:
  - id: edge-1
    keys: ["$(cat edge-1_key.pub)"]
status: 127.0.0.1:9466
EOF
$> pawaanpu-relay -c relay.yml 2> relay.log &
$> relay=$!
$> sleep 1; cat relay.log
{"time":"2026-12-29T23:25:49.602112361Z","level":"INFO","msg":"relay started","ssh":"[::]:2222","planes":[{"plane":"control","address":"[::]:9443","active":0,"total":0,"refused":0,"received_bytes":0,"sent_bytes":0},{"plane":"data","address":"[::]:9444","active":0,"total":0,"refused":0,"received_bytes":0,"sent_bytes":0},{"plane":"events","address":"[::]:9445","active":0,"total":0,"refused":0,"received_bytes":0,"sent_bytes":0}]}
```

The firewall of the relay must allow port 2222 from the nodes, and 9443, 9444 and 9445 from the clients. This guide doesn't use 8443 because on one computer the daemon already uses it.

## 6. Open the tunnel

On the node. `RELAY` is the address of the relay:

```console
$> export RELAY=127.0.0.1
$> mkdir -p ssh
$> cat > ssh/config.yml <<EOF
version: "1"
default-remote: relay
remotes:
  relay:
    host: $RELAY
    port: 2222
    protocol: tcp
    auth_type: publickey
    user: edge-1
    privatekey_file: $PWD/edge-1_key
    host_keys:
      - $(cat relay_key.pub)
EOF
$> pawaanpu-tunnel reverse relay --remotes-confdir $PWD/ssh 2> tunnel.log &
$> tunnel=$!
$> until [ $(grep -c 'plane connected' tunnel.log) -ge 3 ]; do sleep 1; done
```

`host_keys` makes the tunnel refuse a server that isn't your relay.

Read the logs of both sides. The tunnel opens one SSH connection for each plane, so a large transfer doesn't slow down the commands:

```console
$> cat tunnel.log
{"time":"2026-12-29T23:25:50.648189199Z","level":"INFO","msg":"plane connected","plane":"data","remote":"relay"}
{"time":"2026-12-29T23:25:50.64824266Z","level":"INFO","msg":"plane connected","plane":"control","remote":"relay"}
{"time":"2026-12-29T23:25:50.648312812Z","level":"INFO","msg":"plane connected","plane":"events","remote":"relay"}
$> cat relay.log
{"time":"2026-12-29T23:25:49.602112361Z","level":"INFO","msg":"relay started","ssh":"[::]:2222","planes":[{"plane":"control","address":"[::]:9443","active":0,"total":0,"refused":0,"received_bytes":0,"sent_bytes":0},{"plane":"data","address":"[::]:9444","active":0,"total":0,"refused":0,"received_bytes":0,"sent_bytes":0},{"plane":"events","address":"[::]:9445","active":0,"total":0,"refused":0,"received_bytes":0,"sent_bytes":0}]}
{"time":"2026-12-29T23:25:50.64804131Z","level":"INFO","msg":"tunnel open","runtime":"edge-1","plane":"data","address":"127.0.0.1:33852"}
{"time":"2026-12-29T23:25:50.648090783Z","level":"INFO","msg":"tunnel open","runtime":"edge-1","plane":"control","address":"127.0.0.1:33848"}
{"time":"2026-12-29T23:25:50.648095021Z","level":"INFO","msg":"tunnel open","runtime":"edge-1","plane":"events","address":"127.0.0.1:33850"}
```

`address` is the public address of the node, as the relay sees it.

## 7. Connect

{{< sequence "A command through the relay" >}}
actors:
  - {id: c, title: pawaanpuctl, detail: Certificate of alice}
  - {id: r, title: pawaanpu-relay, detail: Public server}
  - {id: t, title: pawaanpu-tunnel, detail: On the node}
  - {id: n, title: Daemon edge-1, detail: 127.0.0.1}
steps:
  - {from: t, to: r, text: "SSH, open since step 6"}
  - {from: c, to: r, text: "TLS connection for the name edge-1"}
  - {from: r, to: r, text: "Read the name, find the tunnel"}
  - {from: r, to: t, text: Encrypted bytes inside SSH}
  - {from: t, to: n, text: Encrypted bytes}
  - {from: n, to: c, text: "Certificate of edge-1", reply: true}
  - {from: c, to: n, text: "Certificate of alice, then the command"}
  - {from: n, to: c, text: Output, reply: true}
{{< /sequence >}}

On the client:

```console
$> export PAWAANPU_ENDPOINT=tcp:$RELAY PAWAANPU_PORTS=9443,9444,9445 PAWAANPU_SERVER_NAME=edge-1
$> export PAWAANPU_CERT=pki/alice.crt PAWAANPU_KEY=pki/alice.key PAWAANPU_CA=pki/ca.crt
$> pawaanpuctl health | jq -r .status
STATUS_SERVING
$> mkdir -p hello
$> echo 'echo "Built by $(id -un)" > result.txt' > hello/build.sh
$> ws=$(pawaanpuctl workspace create hello)
$> pawaanpuctl upload $ws ./hello src
$> pawaanpuctl run $ws -- sh -c "cd src && sh build.sh"
$> pawaanpuctl fetch $ws src/result.txt ./result.txt
$> cat result.txt
Built by mottainai-pawaanpu
```

`PAWAANPU_SERVER_NAME` tells the relay which node you want. With a DNS record for `*.relay.example.org`, you don't need it: use `tcp:edge-1.relay.example.org` as the endpoint.

The node sees `alice`, not the relay:

```console
$> sudo pawaanpuctl -e unix:/run/mottainai-pawaanpu workspace list
ID                       NAME   OWNER       ISOLATION  CREATED
ws-d69aa5c1c778c71b0f7b  hello  cert:alice  -          2026-12-29 23:25:51
```

## 8. Check what the relay can do

The relay knows the names, the addresses and the state of the tunnels, but not the content:

```console
$> curl -s http://127.0.0.1:9466/status | jq -c '.runtimes[]'
{"id":"edge-1","connected":true,"planes":{"control":"2026-12-29T23:25:50Z","data":"2026-12-29T23:25:50Z","events":"2026-12-29T23:25:50Z"}}
```

Ask for a node that it doesn't know:

```console
$> pawaanpuctl --server-name edge-9 health
ERROR: connection error: desc = "transport: authentication handshake failed: EOF"
```

Try to open the tunnel with a key that the relay doesn't know:

```console
$> ssh-keygen -q -t ed25519 -N '' -C other -f other_key
$> mkdir -p ssh-other
$> sed 's/edge-1_key/other_key/' ssh/config.yml > ssh-other/config.yml
$> timeout 1 pawaanpu-tunnel reverse relay --remotes-confdir $PWD/ssh-other 2>&1 | head -n 1
{"time":"2026-12-29T23:25:51.941278914Z","level":"WARN","msg":"plane disconnected","plane":"data","remote":"relay","error":"error on connect to 127.0.0.1:2222: ssh: handshake failed: ssh: unable to authenticate, attempted methods [none publickey], no supported methods remain"}
$> grep -m 1 'key not authorized' relay.log
{"time":"2026-12-29T23:25:51.941301086Z","level":"WARN","msg":"runtime connection refused","address":{"IP":"127.0.0.1","Port":39554,"Zone":""},"error":"[ssh: no auth passed yet, key not authorized]"}
```

## 9. Interrupt the connection

Stop the relay, as if the network failed, and start it again:

```console
$> kill $relay
$> sleep 2; tail -n 1 tunnel.log
{"time":"2026-12-29T23:25:54.48637641Z","level":"WARN","msg":"plane disconnected","plane":"control","remote":"relay","error":"error on connect to 127.0.0.1:2222: dial tcp 127.0.0.1:2222: connect: connection refused"}
$> pawaanpuctl health
ERROR: connection error: desc = "transport: Error while dialing: dial tcp 127.0.0.1:9443: connect: connection refused"
$> pawaanpu-relay -c relay.yml 2>> relay.log &
$> relay=$!
$> until pawaanpuctl health > /dev/null 2>&1; do sleep 1; done
$> tail -n 3 tunnel.log
{"time":"2026-12-29T23:25:54.709694032Z","level":"INFO","msg":"plane connected","plane":"data","remote":"relay"}
{"time":"2026-12-29T23:25:56.565896851Z","level":"INFO","msg":"plane connected","plane":"events","remote":"relay"}
{"time":"2026-12-29T23:25:56.988895741Z","level":"INFO","msg":"plane connected","plane":"control","remote":"relay"}
```

`pawaanpu-tunnel` tries again by itself, waiting a little longer after each failure. The workspace is still on the node:

```console
$> pawaanpuctl run $ws -- cat src/result.txt
Built by mottainai-pawaanpu
```

## 10. Read the logs

All the programs write one JSON object on each line. With `jq` you can select what you need, for example the tunnels opened and closed:

```console
$> jq -r 'select(.msg | startswith("tunnel")) | [.time[11:19], .msg, .runtime, .plane] | join("  ")' relay.log
23:25:50  tunnel open  edge-1  data
23:25:50  tunnel open  edge-1  control
23:25:50  tunnel open  edge-1  events
23:25:52  tunnel closed  edge-1  events
23:25:52  tunnel closed  edge-1  data
23:25:52  tunnel closed  edge-1  control
23:25:54  tunnel open  edge-1  data
23:25:56  tunnel open  edge-1  events
23:25:56  tunnel open  edge-1  control
```

| Program | Message | Meaning |
| --- | --- | --- |
| Relay | `tunnel open`, `tunnel closed` | A node connected or disconnected a plane. |
| Relay | `runtime connection refused` | Someone without a known key tried to open a tunnel. On a public address, expect also attempts by strangers. |
| Tunnel | `plane connected` | The plane is reachable through the relay. |
| Tunnel | `plane disconnected` | The connection failed. `error` explains why. The tunnel tries again. |

## 11. Keep it running

On the relay, install the configuration and use the service:

```console
$> kill $relay $tunnel
$> sudo install -d -o mottainai-pawaanpu -m 0700 /etc/mottainai-pawaanpu/relay
$> sudo install -o mottainai-pawaanpu -m 0600 relay_key /etc/mottainai-pawaanpu/relay/ssh_host_ed25519_key
$> sed "s#host_key: .*#host_key: /etc/mottainai-pawaanpu/relay/ssh_host_ed25519_key#" relay.yml | sudo tee /etc/mottainai-pawaanpu/relay.yml > /dev/null
$> sudo systemctl enable --now pawaanpu@relay     # or rc-update add pawaanpu-relay; rc-service pawaanpu-relay start
```

On the node:

```console
$> sudo install -d -o mottainai-pawaanpu -m 0700 /etc/mottainai-pawaanpu/ssh
$> sudo install -o mottainai-pawaanpu -m 0600 edge-1_key /etc/mottainai-pawaanpu/ssh/edge-1
$> sed "s#privatekey_file: .*#privatekey_file: /etc/mottainai-pawaanpu/ssh/edge-1#" ssh/config.yml | sudo tee /etc/mottainai-pawaanpu/ssh/config.yml > /dev/null
$> sudo systemctl enable --now pawaanpu-tunnel
```

With systemd, read the logs with `journalctl -u pawaanpu@relay` and `journalctl -u pawaanpu-tunnel`. With OpenRC, the log of the relay is in `/var/log/mottainai/pawaanpu-relay.log`.

To add a node, repeat steps 2, 3, 4 and 6 with another name, then add it to `runtimes` and restart the relay.

## 12. Remove everything

```console
$> sudo systemctl disable --now pawaanpu-tunnel pawaanpu@relay mottainai-pawaanpu     # or rc-service <name> stop
$> cd && rm -r ~/pawaanpu-relay
```

This leaves the files in `/etc/mottainai-pawaanpu`.

## If something doesn't work

| Symptom | What to check |
| --- | --- |
| `plane disconnected` with `connection refused` or a timeout | The relay is running, and its firewall allows port 2222. |
| `plane disconnected` with a host key error | `host_keys` must contain `relay_key.pub` of this relay. |
| `runtime connection refused` in the log of the relay | `runtimes` must contain `edge-1_key.pub`. Restart the relay after a change. |
| The tunnel is connected, but `pawaanpuctl` fails | The daemon must be running on the node: test it there with `sudo pawaanpuctl health`. |
| The client reports a certificate for another name | The certificate of the node must contain the name in `runtimes`. |

## Next steps

- Give each client only what it needs with [policies](../access.md) and [isolation](../isolation.md).
- Publish the nodes of the relay on a [REST gateway](../gateway.md) with `announce`.
- Reach the virtual machines of a host with [hostd](hostd.md).
- See the other options of the tunnel in [Remote connectivity](../remote.md).
