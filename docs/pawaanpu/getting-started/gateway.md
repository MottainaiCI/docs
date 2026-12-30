---
title: "Offer a REST API with the gateway"
linkTitle: "A REST API with gateway"
---

With `pawaanpu-gateway`, scripts and web applications use the nodes over HTTPS with only `curl` and a token. They need no `pawaanpuctl`, no client certificate and no access to the nodes.

{{< modules "One HTTPS address for all the nodes" >}}
columns: 3
nodes:
  - {id: ci, title: CI job, detail: ["Token ci", Builds], at: [1, 1]}
  - {id: mon, title: Dashboard, detail: ["Token monitor", Only reads the state], at: [1, 2]}
  - {id: gw, title: pawaanpu-gateway, detail: [HTTPS 7443, Users and rules], at: [2, 1], main: true}
  - {id: n1, title: Node build1, detail: ["Policy: build", "Isolation: closed"], at: [3, 1]}
edges:
  - {from: ci, to: gw, text: HTTPS}
  - {from: mon, to: gw, text: HTTPS}
  - {from: gw, to: n1, text: TLS}
{{< /modules >}}

This guide is complete: you don't need the previous ones. You can try it on **one computer** by copying the commands in order, in the same terminal. For real use, run each step on the machine that it names. The **Copy** button leaves out the prompt `$>` and the output.

## 1. Install the programs

On Macaroni OS, for a test on one computer:

```console
$> sudo anise install dev-util/mottainai-pawaanpu dev-util/pawaanpuctl dev-util/pawaanpu-gateway app-misc/jq-bin
$> id mottainai-pawaanpu 2> /dev/null || sudo useradd --system --shell /sbin/nologin mottainai-pawaanpu
```

On separate machines, the node needs only `mottainai-pawaanpu`, and the gateway only `pawaanpu-gateway`.

On another distribution, use [the binaries or the sources](../setup.md#install-the-programs) of Pawaanpu.

## 2. Create the certificates

There are two certificate authorities. The first identifies the servers. The second, `delegation`, belongs to the gateway: it signs a short-lived certificate for each user, so the node knows who is behind every request.

```console
$> mkdir -p ~/pawaanpu-gateway && cd ~/pawaanpu-gateway
$> pawaanpuctl pki -d pki ca
$> pawaanpuctl pki -d pki server server build1
$> pawaanpuctl pki -d pki server gateway localhost 127.0.0.1
$> pawaanpuctl pki -d delegation ca
```

In the `server` commands, the first name is that of the files, the others are the names in the certificate. For a real gateway, use its DNS name, such as `gateway.example.org`.

## 3. Prepare the node

On the node, install the certificates and the public part of the delegation CA:

```console
$> sudo install -d -m 0700 /etc/mottainai-pawaanpu/tls
$> sudo install -m 0644 pki/ca.crt pki/server.crt /etc/mottainai-pawaanpu/tls
$> sudo install -m 0600 pki/server.key /etc/mottainai-pawaanpu/tls
$> sudo install -m 0644 delegation/ca.crt /etc/mottainai-pawaanpu/tls/delegation-ca.crt
$> sudo tee /etc/mottainai-pawaanpu/config.yml > /dev/null <<'EOF'
agent:
  name: build1
policies:
  build:
    allow: [runtime.read, workspace.*, execution.*, archive.*, filesystem.*]
isolation_profiles:
  closed:
    network: none
tls_profiles:
  default-mtls:
    delegation_ca: /etc/mottainai-pawaanpu/tls/delegation-ca.crt
transports:
  vsock:
    enabled: false
  tcp:
    enabled: true
    bind_address: 127.0.0.1
    access:
      allowed: ["delegated:*"]
      delegated_policy: build
      delegated_isolation: closed
execution:
  user: mottainai-pawaanpu
EOF
$> sudo systemctl restart mottainai-pawaanpu     # or rc-service mottainai-pawaanpu restart
```

This replaces the configuration of the daemon. If you already use it, add these settings to yours. If the gateway is on another machine, set `bind_address` to an address that it can reach.

## 4. Create the tokens

The gateway stores only the hash of each token:

```console
$> for name in ci monitor; do openssl rand -hex 32 > $name.token; done
$> chmod 600 *.token
$> hash() { tr -d '\n' < $1.token | sha256sum | cut -d' ' -f1; }
$> hash ci
4f0be8989e1550e6d52b5acb6adfd1a97c314f90093c9dadb06037ae6fdf435d
```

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
  tokens:
    - {name: ci, sha256: "$(hash ci)", groups: [builders]}
    - {name: monitor, sha256: "$(hash monitor)"}
runtimes:
  - id: build1
    labels: {architecture: amd64}
    endpoint: {transport: tcp, host: 127.0.0.1}
access:
  - groups: ["token:builders"]
    runtimes: ["build*"]
    allow: ["*"]
  - users: ["token:monitor"]
    runtimes: ["*"]
    allow: ["runtime.read"]
EOF
$> pawaanpu-gateway -c gateway.yml 2> gateway.log &
$> gateway=$!
$> sleep 1; cat gateway.log
{"time":"2026-12-29T23:24:33.969546868Z","level":"INFO","msg":"gateway started","address":"127.0.0.1:7443"}
```

| Setting | Meaning |
| --- | --- |
| `authentication.tokens` | Who can sign in. The user is `token:<name>`, the groups are `token:<group>`. |
| `access` | What each one can do, and on which nodes. The first rule that matches applies. Without a rule, the user sees nothing. |
| `runtimes` | The nodes. `id` must be the name in the certificate of the node, unless you set `server_name`. |

For clients on other computers, set `address` to `0.0.0.0:7443`.

## 6. Read the state

A header file keeps the token out of the process list:

```console
$> api=https://localhost:7443/api/v1/runtimes
$> export CURL_CA_BUNDLE=$PWD/pki/ca.crt
$> for name in ci monitor; do printf 'Authorization: Bearer %s' "$(cat $name.token)" > $name.header; done
$> curl -s -H @monitor.header $api | jq -c '.runtimes[]'
{"id":"build1","labels":{"architecture":"amd64"},"endpoint":{"transport":"tcp"},"static":true,"status":"unknown","registered_at":"2026-12-29T23:24:33.960910106Z"}
$> curl -s -H @monitor.header $api/build1/health | jq -r .status
STATUS_SERVING
```

## 7. Build a project

{{< sequence "A build over HTTPS" >}}
actors:
  - {id: c, title: curl, detail: Token of ci}
  - {id: g, title: pawaanpu-gateway, detail: Rules of access}
  - {id: n, title: Node build1, detail: "delegated:token:ci"}
steps:
  - {from: c, to: g, text: POST workspaces}
  - {from: g, to: g, text: "Check the token and the rule, sign a certificate"}
  - {from: g, to: n, text: Create an isolated workspace}
  - {from: c, to: g, text: "POST transfers, then PUT the archive"}
  - {from: g, to: n, text: "Archive, without storing it"}
  - {from: c, to: g, text: POST executions}
  - {from: g, to: n, text: Start the command}
  - {from: c, to: g, text: GET logs?follow=true}
  - {from: n, to: c, text: "Output, while the command runs", reply: true}
{{< /sequence >}}

Create a project and a workspace:

```console
$> mkdir -p hello
$> echo 'for i in 1 2 3; do echo "step $i"; sleep 1; done; mkdir dist; id -un > dist/user.txt' > hello/build.sh
$> ws=$(curl -s -X POST -H @ci.header $api/build1/workspaces | jq -r .id)
$> curl -s -H @ci.header $api/build1/workspaces/$ws | jq -c '{id, owner, isolation}'
{"id":"ws-79360c210c5c3a2ace9e","owner":"delegated:token:ci","isolation":{"profile":"closed","mode":"workspace","network":"none","arch":"","root":false}}
```

The owner is the user of the gateway, and the node assigned the isolation by itself.

Upload the project. The first request prepares the transfer, the second sends the archive:

```console
$> json='Content-Type: application/json'
$> url=$(curl -s -X POST -H @ci.header -H "$json" $api/build1/transfers \
    -d '{"direction": "upload", "workspace_id": "'$ws'"}' | jq -r .content_url)
$> tar -C hello -czf - . | curl -s -T - -H @ci.header -H 'Content-Encoding: gzip' https://localhost:7443$url | jq -r .state
completed
```

Run the build and follow its output while it runs:

```console
$> run=$(curl -s -X POST -H @ci.header -H "$json" $api/build1/executions \
    -d '{"workspace_id": "'$ws'", "command": ["sh", "build.sh"]}' | jq -r .id)
$> curl -sN -H @ci.header -H 'Accept: text/plain' "$api/build1/executions/$run/logs?follow=true"
step 1
step 2
step 3
$> curl -s -H @ci.header $api/build1/executions/$run/wait | jq -c '{state, exit_code}'
{"state":"EXECUTION_STATE_EXITED","exit_code":0}
```

Download the result:

```console
$> url=$(curl -s -X POST -H @ci.header -H "$json" $api/build1/transfers \
    -d '{"direction": "fetch", "workspace_id": "'$ws'", "path": "dist"}' | jq -r .content_url)
$> mkdir -p dist && curl -s -H @ci.header https://localhost:7443$url | tar -C dist -xf -
$> cat dist/user.txt
pawaanpu
```

## 8. Check the limits

`monitor` can read the state, but not create anything. Without a valid token, there's no answer at all:

```console
$> curl -s -X POST -H @monitor.header $api/build1/workspaces | jq -c .
{"error":{"code":"PERMISSION_DENIED","message":"operation not permitted: permission workspace.create missing"}}
$> curl -s -H 'Authorization: Bearer wrong' $api | jq -c .
{"error":{"code":"UNAUTHENTICATED","message":"credentials not valid"}}
```

## 9. Read the logs

The gateway writes one JSON object for each request, with the user, the operation and the result. The tokens never appear:

```console
$> grep '"status":403' gateway.log | jq .
{
  "time": "2026-12-29T23:24:38.310249485Z",
  "level": "INFO",
  "msg": "request",
  "audit": true,
  "user": "token:monitor",
  "address": "127.0.0.1:56090",
  "route": "POST /api/v1/runtimes/{runtime}/workspaces",
  "runtime": "build1",
  "resource": "",
  "status": 403,
  "error_code": "PERMISSION_DENIED",
  "duration_ms": 0
}
$> jq -r 'select(.audit) | [.time[11:19], .user, .route, .status] | join("  ")' gateway.log
23:24:34  token:monitor  GET /api/v1/runtimes  200
23:24:35  token:monitor  GET /api/v1/runtimes/{runtime}/health  200
23:24:35  token:ci  POST /api/v1/runtimes/{runtime}/workspaces  201
23:24:35  token:ci  GET /api/v1/runtimes/{runtime}/workspaces/{id}  200
23:24:35  token:ci  POST /api/v1/runtimes/{runtime}/transfers  201
23:24:35  token:ci  PUT /api/v1/runtimes/{runtime}/transfers/{id}/content  200
23:24:35  token:ci  POST /api/v1/runtimes/{runtime}/executions  202
23:24:38  token:ci  GET /api/v1/runtimes/{runtime}/executions/{id}/logs  200
23:24:38  token:ci  GET /api/v1/runtimes/{runtime}/executions/{id}/wait  200
23:24:38  token:ci  POST /api/v1/runtimes/{runtime}/transfers  201
23:24:38  token:ci  GET /api/v1/runtimes/{runtime}/transfers/{id}/content  200
23:24:38  token:monitor  POST /api/v1/runtimes/{runtime}/workspaces  403
23:24:38    GET /api/v1/runtimes  401
$> grep 'authentication failed' gateway.log
{"time":"2026-12-29T23:24:38.328510984Z","level":"WARN","msg":"authentication failed","address":"127.0.0.1:56104","error":"credentials not valid"}
```

The node knows the same user, so you can compare the two logs:

```console
$> sudo pawaanpuctl workspace list
ID                       NAME  OWNER               ISOLATION              CREATED
ws-79360c210c5c3a2ace9e        delegated:token:ci  closed (network none)  2026-12-29 23:24:35
```

## 10. Keep it running

Install the files of the gateway and use the service:

```console
$> kill $gateway
$> sudo install -m 0644 pki/gateway.crt /etc/mottainai-pawaanpu/tls/gateway.crt
$> sudo install -o mottainai-pawaanpu -m 0600 pki/gateway.key /etc/mottainai-pawaanpu/tls/gateway.key
$> sudo install -o mottainai-pawaanpu -m 0600 delegation/ca.key /etc/mottainai-pawaanpu/tls/delegation-ca.key
$> sudo chown mottainai-pawaanpu /etc/mottainai-pawaanpu/tls
$> sed "s#$PWD/pki#/etc/mottainai-pawaanpu/tls#; s#$PWD/delegation/ca#/etc/mottainai-pawaanpu/tls/delegation-ca#" gateway.yml | sudo tee /etc/mottainai-pawaanpu/gateway.yml > /dev/null
$> sudo systemctl enable --now pawaanpu@gateway     # or rc-update add pawaanpu-gateway; rc-service pawaanpu-gateway start
```

With systemd, read the log with `journalctl -u pawaanpu@gateway`. With OpenRC, it's in `/var/log/mottainai/pawaanpu-gateway.log`. Keep `delegation/ca.key` only on the gateway: whoever has it can act as any user.

## 11. Remove everything

```console
$> sudo systemctl disable --now pawaanpu@gateway mottainai-pawaanpu     # or rc-service <name> stop
$> cd && rm -r ~/pawaanpu-gateway
```

This leaves the files in `/etc/mottainai-pawaanpu`.

## If something doesn't work

| Symptom | What to check |
| --- | --- |
| `curl` prints nothing | Repeat it without `-s`. Often `CURL_CA_BUNDLE` isn't set, or the address isn't in the certificate of the gateway. |
| Status 401 | The hash must be that of the token without the final newline. |
| Status 403, or a node that doesn't appear | The rules in `access`. |
| `the isolation required by the profile closed is not available` | The node can't isolate the workspaces, and the message says why. In a container, see the [requirements](../isolation.md#requirements). |
| Status 503 | The node is running, its name is in its certificate, and `delegation_ca` is the CA of this gateway. |

## Next steps

- Sign in with [your identity provider](oidc.md) instead of a token.
- Use the gateway from a [script or CI job](https-token.md) with a node on another machine.
- Put it in front of virtual machines and [control who can do what](gateway-hostd.md).
- See the full API at `https://localhost:7443/openapi.yaml` and the options of the [REST gateway](../gateway.md).
