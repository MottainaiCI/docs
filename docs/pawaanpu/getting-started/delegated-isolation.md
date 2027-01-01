---
title: "Give each user of the gateway its own isolation"
linkTitle: "Isolation for each delegate"
---

The gateway signs in the users and presents them to the node as **delegates**. The node then gives an isolation profile to each one: the users share the address, the gateway and the listener, but not the network or the files of their commands.

This guide is complete: it creates the certificates, the node, the gateway and four users, then tries to go around the rules. You need one computer with [the programs](../setup.md#install-the-programs) `mottainai-pawaanpu`, `pawaanpuctl` and `pawaanpu-gateway`, `curl`, `jq`, and access to the Internet for two of the profiles.

| User of the gateway | Name on the node | Profile | Its commands reach |
| --- | --- | --- | --- |
| `ci` | `delegated:token:ci` | `closed`, the default of the delegates | Nothing |
| `shop` | `delegated:token:shop` | `build`, and `closed` on request | The Go modules |
| `assistant` | `delegated:token:assistant` | `ai` | The Python packages |
| `newcomer` | `delegated:token:newcomer` | `closed`: nobody wrote a rule for it | Nothing |

{{< sequence "From the token to the profile" >}}
actors:
  - {id: u, title: User, detail: Token of shop}
  - {id: gw, title: Gateway, detail: Key of the delegation CA}
  - {id: n, title: Node, detail: Certificate of the delegation CA}
  - {id: w, title: Workspace, detail: Profile build}
steps:
  - {from: u, to: gw, text: Request with the token}
  - {from: gw, to: gw, text: "Who is it? Can it use this node?"}
  - {from: gw, to: n, text: "Certificate for delegated:token:shop"}
  - {from: n, to: n, text: "Look for its policy and its profile"}
  - {from: n, to: w, text: "Create it with the profile build"}
{{< /sequence >}}

The gateway decides **who enters**. The node decides **what their commands reach**, and the gateway can't change it.

## 1. Create the certificates

```console
$> mkdir -p ~/pawaanpu-delegates && cd ~/pawaanpu-delegates
$> pawaanpuctl pki -d pki ca
$> pawaanpuctl pki -d pki server server build1
$> pawaanpuctl pki -d pki server gateway localhost 127.0.0.1
$> pawaanpuctl pki -d pki client alice
$> pawaanpuctl pki -d delegation ca
$> sudo install -d -m 0700 /etc/mottainai-pawaanpu/tls
$> sudo install -m 0644 pki/ca.crt pki/server.crt /etc/mottainai-pawaanpu/tls
$> sudo install -m 0600 pki/server.key /etc/mottainai-pawaanpu/tls
$> sudo install -m 0644 delegation/ca.crt /etc/mottainai-pawaanpu/tls/delegation-ca.crt
```

Who has a certificate signed by `delegation/ca.key` is a delegate. The key goes only to the gateway, the certificate to the node. `alice` is a direct client, that we use later to verify that it doesn't enter.

## 2. Configure the node

Write `/etc/mottainai-pawaanpu/config.yml`. This replaces the configuration of the daemon: if you already use it, add these sections to yours.

```yaml
agent:
  name: build1
execution:
  user: mottainai-pawaanpu
logging:
  audit: /var/log/mottainai-pawaanpu-audit.log
policies:
  build:
    allow: [runtime.read, isolation.read, workspace.*, execution.*, archive.*, filesystem.*]
isolation_profiles:
  closed:
    network: none
  build:
    network: proxy
    proxy: {allow: [proxy.golang.org, sum.golang.org]}
  ai:
    network: proxy
    proxy: {allow: [pypi.org, files.pythonhosted.org]}
tls_profiles:
  default-mtls:
    delegation_ca: /etc/mottainai-pawaanpu/tls/delegation-ca.crt
transports:
  vsock: {enabled: false}
  tcp: {enabled: false}
listeners:
  - name: gateway
    transport: tcp
    bind_address: 127.0.0.1
    ports: {control: 9443, data: 9444, events: 9445}
    access:
      allowed: ["delegated:*"]
      delegated_policy: build
      delegated_isolation: closed
      identities:
        - {name: "delegated:token:shop", isolation: build, isolation_allowed: [closed]}
        - {name: "delegated:token:assistant", isolation: ai}
```

| Setting | Meaning |
| --- | --- |
| `delegation_ca` | Clients signed by this CA are delegates. All the others are direct clients. |
| `allowed: ["delegated:*"]` | On this listener only the delegates enter |
| `delegated_policy` | The operations of all the delegates. A `policy` in `identities` replaces it for one user. |
| `delegated_isolation` | The profile of the delegates without a rule of their own |
| `identities` | The exceptions, by complete name: no wildcards, and no groups of the gateway |
| `isolation_allowed` | The other profiles that this user can request. Without it, those of the listener; with `[]`, none. |

**Never forget `delegated_isolation`**, with the most closed profile. [Step 7](#7-what-happens-without-the-default) shows what happens without it.

Verify the file and restart the daemon:

```console
$> sudo mottainai-pawaanpu print > /dev/null && echo ok
ok
$> sudo systemctl restart mottainai-pawaanpu     # or rc-service mottainai-pawaanpu restart
```

## 3. Configure the gateway

Create a token for each user. The gateway stores only their hash:

```console
$> users="ci shop assistant newcomer"
$> for u in $users; do openssl rand -hex 32 > $u.token; done
$> for u in $users; do printf 'Authorization: Bearer %s' "$(cat $u.token)" > $u.header; done
$> chmod 600 *.token *.header
$> hash() { tr -d '\n' < $1.token | sha256sum | cut -d' ' -f1; }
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
    - {name: shop, sha256: "$(hash shop)", groups: [builders]}
    - {name: assistant, sha256: "$(hash assistant)", groups: [ai]}
    - {name: newcomer, sha256: "$(hash newcomer)", groups: [builders]}
runtimes:
  - id: build1
    endpoint: {transport: tcp, host: 127.0.0.1, ports: {control: 9443, data: 9444, events: 9445}}
access:
  - {groups: ["token:builders", "token:ai"], runtimes: [build1], allow: ["*"]}
EOF
$> pawaanpu-gateway -c gateway.yml 2> gateway.log &
```

`allow: ["*"]` doesn't open the node: its `delegated_policy` always applies too.

## 4. Create a workspace for each user

Save these two scripts. `api.sh` sends a request as a user, `run.sh` starts a command and shows its output:

```bash
#!/bin/sh
# Usage: api.sh <user> <path> [options of curl]
user=$1 path=$2; shift 2
exec curl -s -H "@$user.header" -H 'Content-Type: application/json' "$@" "$api$path"
```

```bash
#!/bin/sh
# Usage: run.sh <user> <workspace> <script>
id=$(jq -n --arg ws "$2" --arg script "$3" '{workspace_id: $ws, command: ["sh", "-c", $script]}' |
  ./api.sh "$1" /executions -d @- | jq -r .id)
exec curl -sN -H "@$1.header" -H 'Accept: text/plain' "$api/executions/$id/logs?follow=true"
```

Nobody asks for a profile. The node chooses it from the name:

```console
$> chmod +x api.sh run.sh
$> export api=https://localhost:7443/api/v1/runtimes/build1 CURL_CA_BUNDLE=$PWD/pki/ca.crt
$> for u in $users; do
  ./api.sh $u /workspaces -d '{}' | jq -r .id > $u.ws
  ./api.sh $u /workspaces/$(cat $u.ws) | jq -c '{owner, profile: .isolation.profile, network: .isolation.network}'
done
{"owner":"delegated:token:ci","profile":"closed","network":"none"}
{"owner":"delegated:token:shop","profile":"build","network":"proxy"}
{"owner":"delegated:token:assistant","profile":"ai","network":"proxy"}
{"owner":"delegated:token:newcomer","profile":"closed","network":"none"}
```

## 5. Verify the isolation

The same command, for three users. `id -u` shows that each workspace has its own user, and `000` is a refused connection:

```console
$> cat > check.sh <<'EOF'
id -u
for h in proxy.golang.org pypi.org; do
  echo "$h $(curl -s -o /dev/null -m 15 -w '%{http_code}' https://$h/)"
done
EOF
$> for u in ci shop assistant; do echo "- $u"; ./run.sh $u $(cat $u.ws) "$(cat check.sh)"; done
- ci
100000
proxy.golang.org 000
pypi.org 000
- shop
100001
proxy.golang.org 200
pypi.org 000
- assistant
100002
proxy.golang.org 000
pypi.org 200
```

The numbers of the users start from `execution.isolation_uid_start`: on your node they're different. The workspaces of the others don't exist for the API either:

```console
$> ./api.sh shop /workspaces/$(cat ci.ws)
{"error":{"code":"NOT_FOUND","message":"workspace ws-2ca48596c6b364671189 not found"}}
```

The administrator of the node sees everything:

```console
$> sudo pawaanpuctl workspace list
ID                       NAME  OWNER                      ISOLATION              CREATED
ws-2ca48596c6b364671189        delegated:token:ci         closed (network none)  2026-12-31 14:00:07
ws-73784710adc18b1627d4        delegated:token:assistant  ai (network proxy)     2026-12-31 14:00:07
ws-e32a07e38c3189e206da        delegated:token:newcomer   closed (network none)  2026-12-31 14:00:08
ws-e993fb51c25cd1bf78db        delegated:token:shop       build (network proxy)  2026-12-31 14:00:07
```

## 6. Try to go around the rules

**Request another profile.** `shop` can choose `closed`, because it's in its `isolation_allowed`. `assistant` can't choose `build`:

```console
$> ./api.sh shop /workspaces -d '{"isolation": "closed"}' | jq -c .isolation.profile
"closed"
$> ./api.sh assistant /workspaces -d '{"isolation": "build"}'
{"error":{"code":"PERMISSION_DENIED","message":"the isolation profile \"build\" isn't permitted: available \"\""}}
```

**Avoid the gateway.** `alice` has a valid certificate, but isn't a delegate. A certificate of the normal CA with the name of a delegate is refused too:

```console
$> direct() { c=$1; shift; pawaanpuctl -e tcp:127.0.0.1 --ports 9443,9444,9445 --server-name build1 \
     --ca pki/ca.crt --cert "$c.crt" --key "$c.key" "$@"; }
$> direct pki/alice workspace list
ERROR: client not authorized
$> pawaanpuctl pki -d pki client delegated:token:shop
$> direct pki/delegated:token:shop workspace list
ERROR: common name reserved
```

**Steal the key of the delegation CA.** This works, and shows the limit of the solution. Who takes the gateway can become any user of it:

```console
$> cp -r delegation stolen
$> pawaanpuctl pki -d stolen client token:shop
$> pawaanpuctl pki -d stolen client root
$> direct stolen/token:shop workspace list
ID                       NAME  OWNER                 ISOLATION              CREATED
ws-e993fb51c25cd1bf78db        delegated:token:shop  build (network proxy)  2026-12-31 14:00:07
ws-fe67dba826e30c49ad7c        delegated:token:shop  closed (network none)  2026-12-31 14:00:08
$> direct stolen/root workspace list
ID  NAME  OWNER  ISOLATION  CREATED
```

The rules of the node also apply to the thief: `root` is only `delegated:root`, a delegate without rules that receives `closed`. No delegate is ever an administrator. Protect the gateway as the most important machine, and delete the copy: `rm -r stolen`.

The refusals are in the audit log of the node:

```console
$> sudo jq -c 'select(.code != "OK") | [.client, .code, .error]' /var/log/mottainai-pawaanpu-audit.log
["delegated:token:assistant","PermissionDenied","the isolation profile \"build\" isn't permitted: available \"\""]
["","PermissionDenied","client not authorized"]
["","Unauthenticated","common name reserved"]
```

## 7. What happens without the default

Remove the line `delegated_isolation: closed` and restart the daemon. The configuration is valid, but `newcomer` now has no isolation:

```console
$> ./api.sh newcomer /workspaces -d '{}' | jq -c '{owner, isolation}'
{"owner":"delegated:token:newcomer","isolation":null}
```

Its commands run as the user of the node, with its files and its network. `shop` and `assistant` keep their profile, so the problem isn't evident: who arrives later has it. Put the line back.

## 8. Change the profile of a user

To move `shop` to `closed`, delete its line in `identities` and restart the daemon. Its new workspaces are closed, and the old one doesn't run commands anymore:

```console
$> ./api.sh shop /workspaces -d '{}' | jq -c .isolation.profile
"closed"
$> jq -n --arg ws "$(cat shop.ws)" '{workspace_id: $ws, command: ["id"]}' | ./api.sh shop /executions -d @-
{"error":{"code":"FAILED_PRECONDITION","message":"the workspace ws-e993fb51c25cd1bf78db doesn't have the isolation closed: create a new one"}}
```

To exclude a user completely, remove its token from `gateway.yml` and restart the gateway.

## With OIDC and with AI clients

On the node only the name changes:

| Sign-in | Name in `identities` |
| --- | --- |
| Token of the gateway | `delegated:token:<name>` |
| [OIDC](oidc.md) | `delegated:oidc:<claim>`, usually the `sub` |
| [Certificate on the gateway](https-token.md#7-accept-certificates-too) | `delegated:mtls:<name>` |

The [remote MCP server](../mcp.md#remote-clients) also creates delegates, so the same rules apply to the AI clients. In `users` and `groups` of the gateway, the names don't have the prefix `delegated:`.

**The groups remain on the gateway.** The node receives only the name. To give one profile to a whole group, use a listener for each group with its `delegated_isolation`, and on the gateway a runtime for each listener, with its `ports`, in the `access` rule of that group.

## If something doesn't work

| Problem | Solution |
| --- | --- |
| A user has the default profile, not its own | Compare the name in `identities` with the owner in `workspace list`: it must be identical, with `delegated:`. |
| `session not valid` after a restart of the daemon | The gateway doesn't repeat by itself the requests that change something. Send it again. |
| `the workspace … doesn't have the isolation …` | The profile of the user changed. Create a new workspace. |
| `503` | The gateway doesn't reach the node, or `delegation_ca` isn't the CA of this gateway. |

## Remove everything

```console
$> kill %1
$> rm -r ~/pawaanpu-delegates
```

## Next steps

- [Sign in with OIDC](oidc.md), to use the accounts that you already have.
- [Control who can do what on your machines](gateway-hostd.md), with the gateway in front of virtual machines.
- [Compare the ways to connect](../security/connections.md) and their limits.
