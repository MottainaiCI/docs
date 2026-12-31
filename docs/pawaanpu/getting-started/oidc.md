---
title: "Sign in with OIDC"
linkTitle: "OIDC"
---

Admit the people and services that already have an account on an identity provider such as Keycloak. The provider issues the token, and the gateway verifies its signature, issuer, audience, expiration and scopes. This example uses a service, an AI agent, that signs in with the client credentials flow.

To see the whole chain first, with a provider that runs on your computer, [try OIDC with Dex](oidc-demo.md).

You need the gateway of the [previous guide](https-token.md), with its `api` variable and the `run.sh` script.

{{< sequence "From the identity provider to the workspace" >}}
actors:
  - {id: ai, title: AI agent, detail: Client ai-agent}
  - {id: idp, title: Identity provider, detail: sso.example.org}
  - {id: gw, title: Gateway, detail: pawaanpu-gateway}
  - {id: node, title: Node, detail: Listener gateway}
steps:
  - {from: ai, to: idp, text: Client ID and secret}
  - {from: idp, to: ai, text: Access token, reply: true}
  - {from: ai, to: gw, text: HTTPS request with the token}
  - {from: gw, to: idp, text: Get the public keys}
  - {from: gw, to: gw, text: "Verify the token, read sub and groups"}
  - {from: gw, to: node, text: "delegated:oidc:8f3a…"}
  - {from: node, to: node, text: "Apply profile ai"}
{{< /sequence >}}

## 1. Prepare the provider

Create a client for the agent, here `ai-agent`, and make sure that its *access tokens* contain:

| Claim | Value in this example | Matches on the gateway |
| --- | --- | --- |
| `iss` | `https://sso.example.org/realms/build` | `issuer`, exactly the same text |
| `aud` | `pawaanpu` | `audience` |
| `sub` | Assigned by the provider | `username_claim` |
| `groups` | `ai` | `groups_claim` |
| `scope` | `pawaanpu` | `required_scopes` |

Many providers don't add the audience or the groups by themselves. In Keycloak, add an audience mapper and a group membership mapper, without the full group path, to a client scope named `pawaanpu`.

## 2. Request a token

Request a token and look at its content. Store the client secret in `ai.secret`, without a final newline.

```console
$> curl -sf -d grant_type=client_credentials -d client_id=ai-agent -d scope=pawaanpu \
    --data-urlencode client_secret@ai.secret \
    https://sso.example.org/realms/build/protocol/openid-connect/token | jq -r .access_token > ai-token
$> jq -R 'split(".")[1] | gsub("-"; "+") | gsub("_"; "/") | @base64d | fromjson' ai-token
{
  "aud": "pawaanpu",
  "exp": 1798565128,
  "groups": [
    "ai"
  ],
  "iat": 1798564828,
  "iss": "https://sso.example.org/realms/build",
  "preferred_username": "service-account-ai-agent",
  "scope": "pawaanpu",
  "sub": "8f3a52c1-6d0e-4b7a-9f21-3c5de8a47b90"
}
```

## 3. Configure the gateway

Use those values in `gateway.yml` and restart the gateway. It must be able to reach the provider over HTTPS. You can keep the token `ci` next to it.

```yaml
authentication:
  oidc:
    - issuer: https://sso.example.org/realms/build
      audience: pawaanpu
      username_claim: sub
      groups_claim: groups
      required_scopes: [pawaanpu]
access:
  - groups: ["token:builders", "oidc:ai"]
    runtimes: ["build1"]
    allow: ["*"]
```

`username_claim` decides the name of the user. Prefer `sub`: it never changes and is never assigned to someone else. `preferred_username` is easier to read, but use it only if users can't change it.

## 4. Give this user its own rules

This step is optional: without it, the agent has the same policy and the same `closed` profile as the other users of the gateway. Its name on the node is `delegated:oidc:` followed by the claim. On the node, here it gets a profile with [a network that you prepare](../isolation.md#a-network-that-you-prepare):

```yaml
isolation_profiles:
  closed:
    mode: workspace
    network: none
  ai:
    mode: workspace
    network: "netns:ai"
listeners:
  - name: gateway
    transport: tcp
    ports: {control: 9443, data: 9444, events: 9445}
    access:
      allowed: ["delegated:*"]
      delegated_policy: build
      delegated_isolation: closed
      identities:
        - name: "delegated:oidc:8f3a52c1-6d0e-4b7a-9f21-3c5de8a47b90"
          policy: build
          isolation: ai
```

## 5. Use the token

It works like the token of the service account:

```console
$> printf "Authorization: Bearer %s" "$(cat ai-token)" > ai.header
$> ai=$(curl -sf -X POST -H @ai.header $api/workspaces | jq -r .id)
$> curl -sf -H @ai.header $api/workspaces/$ai | jq "{id, owner, isolation}"
{
  "id": "ws-c8686469cc5d242ac0b5",
  "owner": "delegated:oidc:8f3a52c1-6d0e-4b7a-9f21-3c5de8a47b90",
  "isolation": {
    "profile": "ai",
    "mode": "workspace",
    "network": "netns:ai"
  }
}
$> ./run.sh ai.header $ai "id -un; echo ok"
pawaanpu
ok
```

## 6. Check the separation

The workspace of `ci` is invisible to the agent, even though both use the same gateway and listener:

```console
$> curl -s -H @ai.header $api/workspaces/$ws
{"error":{"code":"NOT_FOUND","message":"workspace ws-da206a3df1bd350d2386 not found"}}
```

Access tokens usually last a few minutes. Request a new one when the gateway answers `401`: the user stays the same, so its workspaces remain available.

On the node, root sees the workspaces of everyone with their owner and isolation:

```console
$> sudo pawaanpuctl workspace list
ID                       NAME         OWNER                                                ISOLATION              CREATED
ws-0b8157a4bfc89ef10ce5  local-build  uid:1001                                             -                      2026-12-29 17:20:27
ws-c8686469cc5d242ac0b5               delegated:oidc:8f3a52c1-6d0e-4b7a-9f21-3c5de8a47b90  ai (network netns:ai)  2026-12-29 17:20:28
ws-da206a3df1bd350d2386               delegated:token:ci                                   closed (network none)  2026-12-29 17:20:27
ws-e832b95652f005d27ca1               delegated:mtls:alice                                 closed (network none)  2026-12-29 17:20:28
```

## If a sign-in doesn't work

When a sign-in doesn't work, the log of the gateway contains the reason:

| Answer | Likely cause |
| --- | --- |
| `401` and `expected audience "pawaanpu" got ["account"]` in the log | The provider doesn't add the audience to the access token. |
| `401` and `scope pawaanpu missing` | The client didn't request the scope, or can't have it. |
| `401` and `OIDC provider not available` | The gateway can't reach `issuer`, or doesn't trust its certificate. |
| `404` on the runtime | No `access` rule of the gateway matches the user or its groups. |
| `503` | The gateway can't connect to the node. Check the ports, `server_name` and `delegation_ca`. |

## Next steps

- [Give each user of the gateway its own isolation](delegated-isolation.md), in one complete example.
- [Prepare the network](../isolation.md#a-network-that-you-prepare) of the `ai` profile.
- [Give AI clients the MCP tools](../mcp.md#remote-clients) with the same sign-in.
