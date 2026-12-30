---
title: "Reach a node through SSH"
linkTitle: "A node through SSH with tunnel"
---

If you can already sign in to a machine with SSH, `pawaanpu-tunnel` is all you need to use its daemon. The node opens no other port, and you create no certificate: your identity is that of the SSH user.

{{< modules "Local sockets, remote daemon" >}}
columns: 4
zones:
  - {title: Your computer, at: [1, 1, 2, 1]}
  - {title: Node, at: [3, 1, 4, 1]}
nodes:
  - {id: c, title: pawaanpuctl, detail: [Uses the sockets, in ./node1], at: [1, 1]}
  - {id: t, title: pawaanpu-tunnel, detail: [SSH key, of deploy], at: [2, 1], main: true}
  - {id: s, title: SSH server, detail: [Port 22, User deploy], at: [3, 1]}
  - {id: n, title: Daemon, detail: ["Unix sockets,", listener ssh], at: [4, 1]}
edges:
  - {from: c, to: t}
  - {from: t, to: s, text: SSH}
  - {from: s, to: n}
{{< /modules >}}

| | `forward`, this guide | `reverse` |
| --- | --- | --- |
| Who opens the connection | You, towards the node | The node, towards a relay |
| Use it when | The node accepts SSH | The node can't receive connections |
| Guide | You are here | [Reach a node behind a NAT](relay.md) |

This guide is complete: you don't need the previous ones. You can try it on **one computer** by copying the commands in order, in the same terminal. For real use, run each step on the machine that it names. The **Copy** button leaves out the prompt `$>` and the output.

## 1. Install the programs

On the node you need the daemon and a running SSH server. On your computer you need `pawaanpuctl` and `pawaanpu-tunnel`, which contains its own SSH client. On Macaroni OS, for a test on one computer:

```console
$> sudo anise install dev-util/mottainai-pawaanpu dev-util/pawaanpuctl dev-util/pawaanpu-tunnel app-misc/jq-bin
$> id mottainai-pawaanpu 2> /dev/null || sudo useradd --system --shell /sbin/nologin mottainai-pawaanpu
```

On another distribution, use [the binaries or the sources](../setup.md#install-the-programs) of Pawaanpu.

## 2. Create the SSH user

On the node, create the user `deploy`. On your computer, create a key for it:

```console
$> mkdir -p ~/pawaanpu-tunnel && cd ~/pawaanpu-tunnel
$> ssh-keygen -q -t ed25519 -N '' -C deploy -f deploy_key
$> sudo useradd -m deploy
$> sudo install -d -o deploy -m 0700 /home/deploy/.ssh
$> sudo install -o deploy -m 0600 deploy_key.pub /home/deploy/.ssh/authorized_keys
```

If the node is another machine, copy `deploy_key.pub` there before the last command. You can also use an SSH user and a key that you already have.

## 3. Prepare the node

On the node, open a listener for this user. `owner` lets the group `deploy` open the sockets, `allowed` admits the user:

```console
$> sudo tee /etc/mottainai-pawaanpu/config.yml > /dev/null <<EOF
agent:
  name: node1
policies:
  build:
    allow: [runtime.read, workspace.*, execution.*, archive.*, filesystem.*]
transports:
  vsock:
    enabled: false
listeners:
  - name: ssh
    transport: unix
    directory: /run/pawaanpu-ssh
    owner: root:deploy
    access:
      allowed: ["$(id -u deploy)"]
      policy: build
execution:
  user: mottainai-pawaanpu
EOF
$> sudo systemctl restart mottainai-pawaanpu     # or rc-service mottainai-pawaanpu restart
$> sudo ls -l /run/pawaanpu-ssh
total 0
srw-rw---- 1 root deploy 0 Dec 29 23:23 control.sock
srw-rw---- 1 root deploy 0 Dec 29 23:23 data.sock
srw-rw---- 1 root deploy 0 Dec 29 23:23 events.sock
```

This replaces the configuration of the daemon. If you already use it, add the listener to yours.

## 4. Open the tunnel

On your computer. `NODE` is the address of the node. `host_keys` contains the public key of its SSH server, so the tunnel refuses any other machine:

```console
$> export NODE=127.0.0.1
$> cat > config.yml <<EOF
version: "1"
default-remote: node1
remotes:
  node1:
    host: $NODE
    port: 22
    protocol: tcp
    auth_type: publickey
    user: deploy
    privatekey_file: $PWD/deploy_key
    host_keys:
      - $(cat /etc/ssh/ssh_host_ed25519_key.pub)
EOF
$> pawaanpu-tunnel forward node1 --remotes-confdir $PWD --runtime unix:/run/pawaanpu-ssh --dir $PWD/node1 2> tunnel.log &
$> tunnel=$!
$> until [ $(grep -c 'plane connected' tunnel.log) -ge 3 ]; do sleep 1; done
$> cat tunnel.log
{"time":"2026-12-29T23:23:50.243428681Z","level":"INFO","msg":"plane connected","plane":"control","remote":"node1"}
{"time":"2026-12-29T23:23:50.267578163Z","level":"INFO","msg":"plane connected","plane":"events","remote":"node1"}
{"time":"2026-12-29T23:23:50.267660468Z","level":"INFO","msg":"plane connected","plane":"data","remote":"node1"}
$> ls node1
control.sock
data.sock
events.sock
```

If the node is another machine, copy its `/etc/ssh/ssh_host_ed25519_key.pub` and put its content in `host_keys`.

There is one socket and one SSH connection for each plane, so a large transfer doesn't slow down the commands.

## 5. Use the node

{{< sequence "A command through SSH" >}}
actors:
  - {id: c, title: pawaanpuctl, detail: No credentials}
  - {id: t, title: pawaanpu-tunnel, detail: Your computer}
  - {id: s, title: SSH server, detail: User deploy}
  - {id: d, title: Daemon, detail: Listener ssh}
steps:
  - {from: c, to: t, text: Open a socket in ./node1}
  - {from: t, to: s, text: New channel in the SSH connection}
  - {from: s, to: d, text: "Open the socket as deploy"}
  - {from: d, to: d, text: "The kernel says who it is: apply the policy build"}
  - {from: d, to: c, text: Output, reply: true}
{{< /sequence >}}

```console
$> export PAWAANPU_ENDPOINT=unix:$PWD/node1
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
$> pawaanpuctl workspace list
ID                       NAME   OWNER     ISOLATION  CREATED
ws-8f8c3a53e62440debf3a  hello  uid:1000  -          2026-12-29 23:23:51
```

The owner is the UID of `deploy` on the node. The command itself ran as `mottainai-pawaanpu`, an unprivileged user.

## 6. Use a certificate instead

If several people share the same SSH user, a certificate tells them apart. The tunnel carries TLS, which ends at the daemon. Create the certificates and add a TCP listener that only the node itself can reach:

```console
$> pawaanpuctl pki -d pki ca
$> pawaanpuctl pki -d pki server server node1
$> pawaanpuctl pki -d pki client alice
$> sudo install -d -m 0700 /etc/mottainai-pawaanpu/tls
$> sudo install -m 0644 pki/ca.crt pki/server.crt /etc/mottainai-pawaanpu/tls
$> sudo install -m 0600 pki/server.key /etc/mottainai-pawaanpu/tls
$> sudo sed -i '/^  vsock:/i\  tcp:\n    enabled: true\n    bind_address: 127.0.0.1\n    access: {allowed: [alice]}' /etc/mottainai-pawaanpu/config.yml
$> sudo systemctl restart mottainai-pawaanpu     # or rc-service mottainai-pawaanpu restart
```

Open a second tunnel to `127.0.0.1` as seen from the node, and connect with `unix-tls`:

```console
$> pawaanpu-tunnel forward node1 --remotes-confdir $PWD --runtime tcp:127.0.0.1 --dir $PWD/node1-tls 2> tls.log &
$> tls=$!
$> until [ $(grep -c 'plane connected' tls.log) -ge 3 ]; do sleep 1; done
$> export PAWAANPU_CERT=pki/alice.crt PAWAANPU_KEY=pki/alice.key PAWAANPU_CA=pki/ca.crt
$> pawaanpuctl -e unix-tls:$PWD/node1-tls --server-name node1 workspace create of-alice
ws-b170685496ba1fac55ed
$> sudo pawaanpuctl -e unix:/run/mottainai-pawaanpu workspace list
ID                       NAME      OWNER       ISOLATION  CREATED
ws-8f8c3a53e62440debf3a  hello     uid:1000    -          2026-12-29 23:23:51
ws-b170685496ba1fac55ed  of-alice  cert:alice  -          2026-12-29 23:23:54
```

`uid:…` and `cert:alice` are two different clients: neither sees the workspaces of the other.

## 7. Read the logs when something fails

**The SSH server isn't the right one.** Use another key in `host_keys`:

```console
$> mkdir -p wrong
$> sed "s#- ssh-ed25519 .*#- $(cat deploy_key.pub)#" config.yml > wrong/config.yml
$> timeout 2 pawaanpu-tunnel forward node1 --remotes-confdir $PWD/wrong --dir $PWD/node1-wrong 2>&1 | head -n 1
{"time":"2026-12-29T23:23:55.049653186Z","level":"WARN","msg":"plane disconnected","plane":"data","remote":"node1","error":"error on connect to 127.0.0.1:22: ssh: handshake failed: host key verification failed for 127.0.0.1:22 (ssh-ed25519 SHA256:CCswC8cY5i0eZnpfCCKGAiEhrHcGyA7X2w+949qwcpk): the key isn't one of those of the remote"}
```

**The daemon isn't running.** The tunnel stays open, and the log says what is missing:

```console
$> sudo systemctl stop mottainai-pawaanpu     # or rc-service mottainai-pawaanpu stop
$> pawaanpuctl health
ERROR: connection error: desc = "error reading server preface: connection reset by peer"
$> tail -n 1 tunnel.log
{"time":"2026-12-29T23:23:55.535143901Z","level":"WARN","msg":"runtime not reachable from the remote","plane":"control","error":"ssh: rejected: connect failed (\"open failed\")"}
$> sudo systemctl start mottainai-pawaanpu     # or rc-service mottainai-pawaanpu start
$> sleep 1; pawaanpuctl health | jq -r .status
STATUS_SERVING
```

| Message | Meaning |
| --- | --- |
| `plane connected` | The SSH connection of this plane is open. |
| `plane disconnected` | SSH failed: network, key or host key. `error` explains why. The tunnel tries again by itself. |
| `runtime not reachable from the remote` | SSH works, but the daemon doesn't answer, or the SSH user can't open its sockets. |

## 8. Close the tunnel

Stop `pawaanpu-tunnel`: it also removes the sockets that it created.

```console
$> kill $tunnel $tls
$> sleep 1; ls -d node1
ls: cannot access 'node1': No such file or directory
```

To remove also the rest of this guide:

```console
$> sudo systemctl stop mottainai-pawaanpu     # or rc-service mottainai-pawaanpu stop
$> sudo userdel -r deploy
$> cd && rm -r ~/pawaanpu-tunnel
```

This leaves the files in `/etc/mottainai-pawaanpu`.

## If something doesn't work

| Symptom | What to check |
| --- | --- |
| `the directory … is not empty` | A previous tunnel was interrupted. Remove its directory. |
| `unable to authenticate` | The key must be in `authorized_keys`, readable only by its user. If the SSH server says `account is locked`, run `sudo usermod -p '*' deploy`: it allows the key, not a password. |
| `connect failed` in `runtime not reachable` | The daemon must be running, and the SSH user must be in the group of `owner`. |
| `administratively prohibited` in `runtime not reachable` | The SSH server refuses the forwarding: check `AllowTcpForwarding` and `AllowStreamLocalForwarding` in `sshd_config`. |
| `client not authorized` | `allowed` must contain the UID of the SSH user on the node, not that on your computer. |

## Next steps

- Cross [an intermediate host or a SOCKS5 proxy](../remote.md#ssh-options-of-the-tunnel).
- Reach a node that doesn't accept SSH with [a relay](relay.md).
- Give the SSH user an [isolation profile](../isolation.md).
