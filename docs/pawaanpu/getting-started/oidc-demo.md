---
title: "Try OIDC with Dex"
linkTitle: "OIDC, complete example"
---

See a sign-in with OIDC work from start to end on your computer. One script starts the identity provider, the gateway and a node. You then sign in with the browser, run a build and follow the same user through the three logs.

The identity provider is [Dex](https://dexidp.io), a real one. It has two people and a CI job:

| Who | Signs in with | Group | Can |
| --- | --- | --- | --- |
| `alice` | Browser | `developers` | Do everything on the node |
| `bob` | Browser | `viewers` | Only read the state of the node |
| `ci-build` | Client secret | `ci` | Do everything on the node |

{{< modules "What the script starts" >}}
columns: 3
nodes:
  - {id: u, title: You, detail: [Browser and curl], at: [1, 1]}
  - {id: d, title: Dex, detail: ["127.0.0.1:5556", Users and groups], at: [2, 1]}
  - {id: g, title: pawaanpu-gateway, detail: ["localhost:7443", Rules for the groups], at: [2, 2], main: true}
  - {id: n, title: Node node1, detail: ["127.0.0.1:17001", Runs the build], at: [3, 2]}
edges:
  - {from: u, to: d, text: Sign in}
  - {from: u, to: g, text: Token}
  - {from: g, to: d, text: Public keys}
  - {from: g, to: n, text: TLS}
{{< /modules >}}

Everything runs as your user, listens only on your computer and stays in `~/pawaanpu-oidc`. It's a demo: the passwords are public and Dex uses HTTP. For a real provider, follow [Sign in with OIDC](oidc.md).

## 1. Get the tools

You need Docker or Podman for Dex, and these programs. On Macaroni OS:

```console
$> sudo anise install dev-util/mottainai-pawaanpu dev-util/pawaanpuctl dev-util/pawaanpu-gateway app-misc/jq-bin net-misc/curl
```

On another distribution, use [the binaries or the sources](../setup.md#install-the-programs) of Pawaanpu.

The script [`oidc-demo.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/develop/integrations/examples/oidc/oidc-demo.sh) is in the sources:

```console
$> git clone https://github.com/MottainaiCI/mottainai-pawaanpu.git
$> cd mottainai-pawaanpu/integrations/examples/oidc
```

If you can't use containers, build Dex and set `DEX` to the path of its binary.

## 2. Start everything

Use your normal user, not root:

```console
$> ./oidc-demo.sh up
pki        certificates in /home/user/pawaanpu-oidc/pki, CA of the users in /home/user/pawaanpu-oidc/delegation
dex        identity provider on http://127.0.0.1:5556/dex
node       node1 on 127.0.0.1:17001-17003, only for the users of the gateway
gateway    REST API on https://localhost:7443
```

The script created these files in `~/pawaanpu-oidc`. Read them: they are short, and they are the configuration to adapt for real use.

| File | Content |
| --- | --- |
| `dex.yml` | People, groups and clients of the provider |
| `gateway.yml` | The provider to trust, and what each group can do |
| `node.yml` | The node, which admits only the users of the gateway |
| `pki`, `delegation` | Certificates, and the authority for those of the users |
| `dex.log`, `gateway.log`, `audit.log` | Logs. With a container, read the first one with `docker logs pawaanpu-oidc-dex`. |

This is the part of `gateway.yml` that connects the provider to the permissions:

```yaml
authentication:
  oidc:
    - issuer: http://127.0.0.1:5556/dex
      audience: pawaanpu
      username_claim: sub
      groups_claim: groups
access:
  - groups: ["oidc:developers", "oidc:ci"]
    runtimes: ["*"]
    allow: ["*"]
  - groups: ["oidc:viewers"]
    runtimes: ["*"]
    allow: ["runtime.read"]
```

## 3. Sign in as Alice

{{< sequence "Sign in with the browser" >}}
actors:
  - {id: s, title: Script, detail: Client pawaanpu-cli}
  - {id: b, title: Browser, detail: Alice}
  - {id: d, title: Dex, detail: Identity provider}
  - {id: g, title: Gateway, detail: Audience pawaanpu}
steps:
  - {from: s, to: d, text: Ask for a code}
  - {from: d, to: s, text: Address and code, reply: true}
  - {from: b, to: d, text: "Open it, enter the password"}
  - {from: s, to: d, text: "Is it done?"}
  - {from: d, to: s, text: "Token: alice, developers", reply: true}
  - {from: s, to: g, text: Request with the token}
  - {from: g, to: d, text: Get the public keys}
  - {from: g, to: g, text: "Check the token"}
{{< /sequence >}}

Run this command, open the address that it prints and sign in. The command waits for you:

```console
$> ./oidc-demo.sh login alice
Open this address and sign in as alice@example.org, password: password
  http://127.0.0.1:5556/dex/device?user_code=BHJP-JPRH
Code: BHJP-JPRH
Token for alice in /home/user/pawaanpu-oidc/alice.header:
{
  "iss": "http://127.0.0.1:5556/dex",
  "aud": [
    "pawaanpu",
    "pawaanpu-cli"
  ],
  "sub": "CgdhbGljZS0xEgVsb2NhbA",
  "name": "alice",
  "groups": [
    "developers"
  ],
  "expires": "2026-12-29T23:50:35Z"
}
```

The gateway checks these values: `iss` is the provider, `aud` contains `pawaanpu`, and the token hasn't expired. The user is `sub`, an identifier that never changes. Your password went only to Dex.

## 4. Run a build

```console
$> ./oidc-demo.sh build alice
workspace  ws-fd734f0a928a3c3080ad, owner delegated:oidc:CgdhbGljZS0xEgVsb2NhbA
upload     completed
output     Hello from Linux
exit       code 0
```

The owner on the node is `delegated:oidc:` followed by the `sub` of Alice. The node never saw the token: the gateway signed a short-lived certificate for this user.

## 5. Try as Bob

Bob signs in correctly, but his group can only read:

```console
$> ./oidc-demo.sh login bob
Open this address and sign in as bob@example.org, password: password
  http://127.0.0.1:5556/dex/device?user_code=WVBQ-GZCZ
Code: WVBQ-GZCZ
Token for bob in /home/user/pawaanpu-oidc/bob.header:
{
  "iss": "http://127.0.0.1:5556/dex",
  "aud": [
    "pawaanpu",
    "pawaanpu-cli"
  ],
  "sub": "CgVib2ItMRIFbG9jYWw",
  "name": "bob",
  "groups": [
    "viewers"
  ],
  "expires": "2026-12-29T23:50:40Z"
}
$> ./oidc-demo.sh build bob
ERROR: PERMISSION_DENIED: operation not permitted: permission workspace.create missing
```

To give him more, add him to `developers` in the provider. The gateway doesn't change.

## 6. Sign in as a CI job

A job has no browser. It gets a token with its own secret, `ci.secret`:

```console
$> ./oidc-demo.sh ci
Token for ci in /home/user/pawaanpu-oidc/ci.header:
{
  "iss": "http://127.0.0.1:5556/dex",
  "aud": [
    "pawaanpu",
    "ci-build"
  ],
  "sub": "CghjaS1idWlsZA",
  "name": "CI build",
  "groups": [
    "ci"
  ],
  "expires": "2026-12-29T23:50:44Z"
}
$> ./oidc-demo.sh build ci
workspace  ws-cb886f3010e045ea32f1, owner delegated:oidc:CghjaS1idWlsZA
upload     completed
output     Hello from Linux
exit       code 0
```

## 7. Use curl

The script only makes HTTP requests. You can make them yourself, with the header that it saved:

```console
$> cd ~/pawaanpu-oidc
$> export CURL_CA_BUNDLE=$PWD/pki/ca.crt
$> api=https://localhost:7443/api/v1/runtimes/node1
$> curl -s -H @alice.header $api/workspaces | jq -c '.workspaces[] | {id, name}'
{"id":"ws-fd734f0a928a3c3080ad","name":"build-alice"}
$> curl -s -H @ci.header $api/workspaces | jq -c '.workspaces[] | {id, name}'
{"id":"ws-cb886f3010e045ea32f1","name":"build-ci"}
```

Each one sees only its own workspaces. You started the node, so you see all of them:

```console
$> pawaanpuctl -e unix:$PWD/run workspace list
ID                       NAME         OWNER                                  ISOLATION  CREATED
ws-cb886f3010e045ea32f1  build-ci     delegated:oidc:CghjaS1idWlsZA          -          2026-12-29 23:40:44
ws-fd734f0a928a3c3080ad  build-alice  delegated:oidc:CgdhbGljZS0xEgVsb2NhbA  -          2026-12-29 23:40:38
```

## 8. Follow a user through the logs

Take the `sub` of Alice from her token, then look for her in each log:

```console
$> sub=$(cut -d. -f2 alice.header | jq -Rr 'gsub("-"; "+") | gsub("_"; "/") | @base64d | fromjson | .sub')
$> echo $sub
CgdhbGljZS0xEgVsb2NhbA
```

**Dex** knows the person:

```console
$> cat dex.log | jq -r 'select(.msg == "login successful") | [.time[11:19], .email, .user_id, (.groups | join(","))] | join("  ")'
23:40:35  alice@example.org  alice-1  developers
23:40:40  bob@example.org  bob-1  viewers
```

With a container, use `docker logs pawaanpu-oidc-dex 2>&1` in place of `cat dex.log`.

**The gateway** knows the request and its result:

```console
$> jq -r --arg u "oidc:$sub" 'select(.user == $u) | [.time[11:19], .status, .route] | join("  ")' gateway.log
23:40:38  201  POST /api/v1/runtimes/{runtime}/workspaces
23:40:38  201  POST /api/v1/runtimes/{runtime}/transfers
23:40:38  200  PUT /api/v1/runtimes/{runtime}/transfers/{id}/content
23:40:38  202  POST /api/v1/runtimes/{runtime}/executions
23:40:39  200  GET /api/v1/runtimes/{runtime}/executions/{id}/logs
23:40:39  200  GET /api/v1/runtimes/{runtime}/executions/{id}/wait
23:40:44  200  GET /api/v1/runtimes/{runtime}/workspaces
```

**The node** knows the operation:

```console
$> jq -r --arg u "delegated:oidc:$sub" 'select(.client == $u) | [.time[11:19], .code, (.method | split("/")[-1])] | join("  ")' audit.log
23:40:38  OK  OpenSession
23:40:38  OK  CreateWorkspace
23:40:38  OK  PrepareUpload
23:40:38  OK  UploadArchive
23:40:38  OK  Start
23:40:39  OK  StreamExecutionLogs
```

Bob is in the first two logs but not in the third: the gateway stopped him.

```console
$> grep '"status":403' gateway.log | jq -c '{time, user, route, status, error_code}'
{"time":"2026-12-29T23:40:44.144992378Z","user":"oidc:CgVib2ItMRIFbG9jYWw","route":"POST /api/v1/runtimes/{runtime}/workspaces","status":403,"error_code":"PERMISSION_DENIED"}
```

## 9. Try a wrong token

This token is valid, and Dex signed it. But it isn't for the gateway, because the request doesn't ask for the audience `pawaanpu`:

```console
$> curl -s -d grant_type=client_credentials -d client_id=ci-build -d scope=openid --data-urlencode client_secret@ci.secret \
    http://127.0.0.1:5556/dex/token | jq -j '"Authorization: Bearer " + .access_token' > other.header
$> curl -s -H @other.header $api/workspaces | jq -c .
{"error":{"code":"UNAUTHENTICATED","message":"credentials not valid"}}
$> tail -n 2 gateway.log | grep 'authentication failed' | jq -r .error
credentials not valid: oidc: expected audience "pawaanpu" got ["ci-build"]
```

The client gets a generic answer, and the log has the reason. This check prevents another application of the same provider from reusing the tokens of its users here.

The tokens of the demo last ten minutes. After that, the answer is the same and the log says `token is expired`: sign in again. The user doesn't change, so neither do its workspaces.

## 10. Stop everything

Go back to the directory of the script. Without `--remove`, the files and the logs remain:

```console
$> cd -
$> ./oidc-demo.sh down --remove
gateway    stopped
node       stopped
dex        stopped
files      /home/user/pawaanpu-oidc removed
```

## If something doesn't work

| Symptom | What to check |
| --- | --- |
| `docker or podman not available` | Your user must be able to run `docker info` or `podman info`. Otherwise set `DEX`. |
| `doesn't start: see …` | The message is in that log. Often one of the ports 5556, 7443 or 17001–17003 is already in use. |
| `already exists` | A previous demo is still there: run `./oidc-demo.sh down --remove`. |
| The browser is on another computer | Dex listens only on `127.0.0.1`. Forward the port with `ssh -L 5556:127.0.0.1:5556 <computer>`. |

## Move to real use

| In the demo | In production |
| --- | --- |
| Dex with passwords in a file | Your provider, or Dex connected to LDAP, GitHub or another directory |
| `http://127.0.0.1:5556/dex` | An `https://` address: the gateway refuses HTTP on other addresses |
| Your own CA for the gateway | A certificate that your clients already trust |
| All on one computer, one user | Gateway and nodes on separate machines, with a dedicated user for the commands |
| Commands that see the files of your user | An [isolation profile](../isolation.md) for the users of the gateway |

Next, connect [your identity provider](oidc.md).
