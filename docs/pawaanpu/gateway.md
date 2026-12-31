---
title: "REST gateway"
---

`pawaanpu-gateway` offers one HTTPS API for several runtimes. It supports REST calls, Server-Sent Events for logs and events, and WebSocket terminals. The full API is available from the gateway at `/openapi.yaml`.

For a complete example with its logs, follow [Offer a REST API with the gateway](getting-started/gateway.md).

On Macaroni OS, install it with `sudo anise install dev-util/pawaanpu-gateway`. For another distribution, see [Install the programs](setup.md#install-the-programs).

## Authenticate users

Users sign in with a client certificate, a service account token or an OIDC access token. The gateway never forwards these credentials. It signs a short-lived certificate for each user with a dedicated delegation CA, and the runtime sees the user as `delegated:<user>`.

{{< modules "One gateway, several nodes" >}}
columns: 3
nodes:
  - {id: token, title: CI job, detail: [Token], at: [1, 1]}
  - {id: gw, title: pawaanpu-gateway, detail: [Verifies the user, "Signs delegated:<user>"], at: [2, 1], main: true}
  - {id: n1, title: Node build-1, detail: ["Applies policy", and isolation], at: [3, 1]}
  - {id: oidc, title: Person or service, detail: [OIDC access token], at: [1, 2]}
  - {id: idp, title: Identity provider, detail: [Public keys], at: [2, 2]}
  - {id: n2, title: Node build-2, at: [3, 2]}
edges:
  - {from: token, to: gw, text: HTTPS}
  - {from: oidc, to: gw}
  - {from: gw, to: idp}
  - {from: gw, to: n1, text: gRPC}
  - {from: gw, to: n2}
{{< /modules >}}

```console
$> pawaanpuctl pki -d delegation ca
```

Give the CA certificate and key to the gateway. On each runtime, install only the certificate and limit what delegated users can do:

```yaml
policies:
  build:
    allow: [workspace.*, execution.*, archive.*, filesystem.*]
tls_profiles:
  default-mtls:
    delegation_ca: /etc/mottainai-pawaanpu/tls/delegation-ca.crt
listeners:
  - name: gateway
    transport: tcp
    ports: {control: 9443, data: 9444, events: 9445}
    access:
      allowed: ["delegated:*"]
      delegated_policy: build
```

To separate the commands of the users, also set [`delegated_isolation`](isolation.md#assign-a-profile). [Give each user of the gateway its own isolation](getting-started/delegated-isolation.md) is a complete example.

A delegated user is never an administrator of the runtime.

## Configure the gateway

```yaml
address: 0.0.0.0:9443
cert: /etc/mottainai-pawaanpu/tls/gateway.crt
key: /etc/mottainai-pawaanpu/tls/gateway.key
authentication:
  client_ca: /etc/mottainai-pawaanpu/tls/ca.crt
  tokens:
    - name: ci
      sha256: "<SHA-256 of the token>"
      groups: [builders]
  oidc:
    - issuer: https://sso.example.org/realms/build
      audience: pawaanpu
      username_claim: sub
      groups_claim: groups
      required_scopes: [pawaanpu]
runtime_ca: /etc/mottainai-pawaanpu/tls/ca.crt
delegation:
  ca: /etc/mottainai-pawaanpu/tls/delegation-ca.crt
  key: /etc/mottainai-pawaanpu/tls/delegation-ca.key
runtimes:
  - id: build-1
    endpoint:
      transport: tcp
      host: build1.example.org
      ports: {control: 9443, data: 9444, events: 9445}
access:
  - groups: ["token:builders", "oidc:builders"]
    runtimes: ["build-*"]
    allow: ["*"]
```

Configure only the sign-in methods you need. Follow the step-by-step guides for [tokens and certificates](getting-started/https-token.md) and for [OIDC](getting-started/oidc.md), or start a [complete OIDC example](getting-started/oidc-demo.md) on your computer.

| Method | User on the gateway | Groups |
| --- | --- | --- |
| Client certificate | `mtls:<common name>` | `mtls:<organization>` |
| Service account token | `token:<name>` | `token:<group>` |
| OIDC access token | `oidc:<username claim>` | `oidc:<group>` |

On the node, the same user is `delegated:<user>`. Groups apply only to the `access` rules of the gateway.

The gateway accepts one OIDC issuer. With `username_claim: email`, the token must also contain `email_verified: true`.

Create the hash with `printf %s "$TOKEN" | sha256sum`. The certificate of a runtime must carry its `id` as a name, unless the endpoint sets `server_name`. Runtimes without a matching `access` rule aren't visible to the user. The policy of the runtime always applies too.

## Run a command

```console
$> api=https://gateway.example.org:9443/api/v1/runtimes/build-1
$> auth="Authorization: Bearer $TOKEN"
$> json='Content-Type: application/json'

$> ws=$(curl -sf -X POST -H "$auth" $api/workspaces | jq -r .id)
$> run=$(curl -sf -X POST -H "$auth" -H "$json" \
  -d "{\"workspace_id\": \"$ws\", \"command\": [\"uname\", \"-a\"]}" $api/executions | jq -r .id)
$> curl -sfN -H "$auth" -H 'Accept: text/plain' "$api/executions/$run/logs?follow=true"
$> curl -sf -H "$auth" $api/executions/$run/wait | jq .exit_code
```

To choose an [isolation profile that the node allows](isolation.md#let-clients-choose), create the workspace with a body such as `{"isolation": "debian-arm64"}`. `GET $api/isolation-profiles` lists those available and their state. The gateway can't change them.

An execution request returns `202` with its ID. A `404` can also mean that the user can't access the resource, `429` that a limit was reached and `503` that the runtime is unavailable.

## Register runtimes dynamically

A [relay](remote.md#runtimes-behind-nat) or [`pawaanpu-hostd`](remote.md#guests-of-a-hypervisor) can register the runtimes it reaches. List its identity and permitted runtime IDs under `registrars`. A registration can't replace a static runtime or one from another registrar.

The gateway refuses the registration of loopback addresses such as `127.0.0.1`, so a registrar can't direct it to its internal services. Use the network address of the host.

See a complete example with rules on the gateway, on the host and in the machines in [Control who can do what on your machines](getting-started/gateway-hostd.md).
