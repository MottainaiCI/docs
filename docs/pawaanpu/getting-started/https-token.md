---
title: "Run commands over HTTPS with a token"
linkTitle: "HTTPS and tokens"
---

Let a CI job or a script use the node with `curl`, one HTTPS port and a token. The gateway verifies the token and presents the user to the node with a short-lived certificate, so the node never receives tokens.

You need the [node](first-node.md) of the first guide, its `pki` directory and a machine for the gateway, here `gateway.example.org`.

{{< sequence "A request through the gateway" >}}
actors:
  - {id: job, title: CI job, detail: curl and token}
  - {id: gw, title: Gateway, detail: pawaanpu-gateway}
  - {id: node, title: Node, detail: Listener gateway}
steps:
  - {from: job, to: gw, text: HTTPS request with the token}
  - {from: gw, to: gw, text: "Check the hash and the access rules"}
  - {from: gw, to: gw, text: "Sign a certificate for delegated:token:ci"}
  - {from: gw, to: node, text: gRPC with that certificate}
  - {from: node, to: node, text: "Apply policy build and profile closed"}
  - {from: node, to: gw, text: Result, reply: true}
  - {from: gw, to: job, text: "JSON, or a stream of output", reply: true}
{{< /sequence >}}

## 1. Create the certificates

The gateway needs a server certificate and a separate CA that signs the certificates of its users:

```console
$> pawaanpuctl pki -d pki server gateway gateway.example.org
$> pawaanpuctl pki -d delegation ca
$> ls delegation
ca.crt
ca.key
```

| File | Copy to | As |
| --- | --- | --- |
| `delegation/ca.crt` | Node and gateway | `/etc/mottainai-pawaanpu/tls/delegation-ca.crt` |
| `delegation/ca.key` | Gateway only | `/etc/mottainai-pawaanpu/tls/delegation-ca.key` |
| `pki/gateway.crt`, `pki/gateway.key`, `pki/ca.crt` | Gateway | The same names in `/etc/mottainai-pawaanpu/tls` |

## 2. Open a listener on the node

On the node, trust the new CA for delegated users and open a listener for them. The `build` policy limits their operations. The `closed` profile [isolates](../isolation.md) their commands and gives them no network:

```yaml
policies:
  build:
    allow: [runtime.read, workspace.*, execution.*, archive.*, filesystem.*]
tls_profiles:
  default-mtls:
    delegation_ca: /etc/mottainai-pawaanpu/tls/delegation-ca.crt
isolation_profiles:
  closed:
    mode: workspace
    network: none
listeners:
  - name: gateway
    transport: tcp
    ports: {control: 9443, data: 9444, events: 9445}
    access:
      allowed: ["delegated:*"]
      delegated_policy: build
      delegated_isolation: closed
```

Restart the daemon and open the three ports to the gateway.

## 3. Configure the gateway

On the gateway, install `pawaanpu-gateway`, on Macaroni OS with `sudo anise install dev-util/pawaanpu-gateway` or else from [the binaries or the sources](../setup.md#install-the-programs). Then write `/etc/mottainai-pawaanpu/gateway.yml`. It starts only with at least one sign-in method, which you add in the next step.

```yaml
address: 0.0.0.0:443
cert: /etc/mottainai-pawaanpu/tls/gateway.crt
key: /etc/mottainai-pawaanpu/tls/gateway.key
runtime_ca: /etc/mottainai-pawaanpu/tls/ca.crt
delegation:
  ca: /etc/mottainai-pawaanpu/tls/delegation-ca.crt
  key: /etc/mottainai-pawaanpu/tls/delegation-ca.key
runtimes:
  - id: build1
    endpoint:
      transport: tcp
      host: build1.example.org
      ports: {control: 9443, data: 9444, events: 9445}
      server_name: build1.example.org
```

## 4. Create a token

The gateway stores only the hash of the token. Give `ci-token` to the job and keep the hash for the gateway.

```console
$> openssl rand -hex 32 > ci-token
$> tr -d "\n" < ci-token | sha256sum
84d69cd3ea126acb5adb2c703c907d6d5930b617912664fddf17c36c078efbb4  -
```

Add the hash to `gateway.yml` and start the gateway, or restart it. `name` becomes the identity, `groups` are used by the rules in `access`.

```yaml
authentication:
  tokens:
    - name: ci
      sha256: "84d69cd3ea126acb5adb2c703c907d6d5930b617912664fddf17c36c078efbb4"
      groups: [builders]
      # expires: 2027-12-31T00:00:00Z
access:
  - groups: ["token:builders"]
    runtimes: ["build1"]
    allow: ["*"]
```

## 5. Create a workspace

The examples use `curl` and `jq`. If the gateway uses your own CA, tell `curl` with `export CURL_CA_BUNDLE=$PWD/pki/ca.crt`. Set the address of the API once:

```console
$> export api=https://gateway.example.org/api/v1/runtimes/build1
```

A header file keeps the token out of the process list.

```console
$> printf "Authorization: Bearer %s" "$(cat ci-token)" > ci.header
$> ws=$(curl -sf -X POST -H @ci.header $api/workspaces | jq -r .id)
$> curl -sf -H @ci.header $api/workspaces/$ws | jq "{id, owner, isolation}"
{
  "id": "ws-da206a3df1bd350d2386",
  "owner": "delegated:token:ci",
  "isolation": {
    "profile": "closed",
    "mode": "workspace",
    "network": "none"
  }
}
```

## 6. Run a command

Save this script as `run.sh`. It starts a command and follows its output:

```bash
#!/bin/sh
# Usage: run.sh <header file> <workspace> <script>
id=$(jq -n --arg ws "$2" --arg script "$3" '{workspace_id: $ws, command: ["sh", "-c", $script]}' |
  curl -sf -X POST -H "@$1" -H 'Content-Type: application/json' -d @- "$api/executions" | jq -r .id)
curl -sfN -H "@$1" -H 'Accept: text/plain' "$api/executions/$id/logs?follow=true"
```

With the `closed` profile, the command sees only its own processes and its workspace, not the data of the daemon:

```console
$> ./run.sh ci.header $ws "id -un; pwd; ps ax; ls /var/lib/mottainai-pawaanpu"
pawaanpu
/workspace
  PID TTY      STAT   TIME COMMAND
    1 ?        Ssl    0:00 pawaanpu-sandbox
    6 ?        S      0:00 sh -c id -un; pwd; ps ax; ls /var/lib/mottainai-pawaanpu
    9 ?        R      0:00 ps ax
ls: cannot access '/var/lib/mottainai-pawaanpu': No such file or directory
```

To revoke the token, remove it from the configuration and restart the gateway.

## 7. Accept certificates too

To accept the certificates of your CA over HTTPS, set `client_ca` on the gateway and admit the user:

```yaml
authentication:
  client_ca: /etc/mottainai-pawaanpu/tls/ca.crt
access:
  - users: ["mtls:alice"]
    runtimes: ["build1"]
    allow: ["*"]
```

```console
$> curl -sf --cert pki/alice.crt --key pki/alice.key -X POST $api/workspaces | jq "{id, owner, isolation}"
{
  "id": "ws-e832b95652f005d27ca1",
  "owner": "delegated:mtls:alice",
  "isolation": {
    "profile": "closed",
    "mode": "workspace",
    "network": "none"
  }
}
```

The node treats `delegated:mtls:alice` and `cert:alice` as two different clients, so each one sees only its own workspaces.

## Next steps

- [Give each user of the gateway its own isolation](delegated-isolation.md).
- [Sign in with OIDC](oidc.md) on the same gateway.
- [Give each user a different profile](../isolation.md#assign-a-profile).
- See the other options of the [REST gateway](../gateway.md).
