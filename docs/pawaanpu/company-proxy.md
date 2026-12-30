---
title: "A node behind a company proxy"
linkTitle: "Company proxy"
---

Some networks reach the internet only through a proxy. Give its address to `mottainai-pawaanpu`, and the commands with [`network: proxy`](proxy.md) work without any change. The profiles still decide which hosts are permitted.

{{< modules "The daemon checks the request, then chooses the path" >}}
columns: 3
nodes:
  - {id: cmd, title: Command, detail: ["HTTPS_PROXY=", "http://127.0.0.1:3128"], at: [1, 2]}
  - {id: d, title: mottainai-pawaanpu, detail: [Checks the lists, of the profile], at: [2, 2], main: true}
  - {id: priv, title: Internal host, detail: [Listed in allow_private], at: [3, 1]}
  - {id: up, title: Company proxy, detail: [Hosts in allow], at: [3, 2]}
  - {id: no, title: Direct access, detail: [In allow and in no_proxy], at: [3, 3]}
edges:
  - {from: cmd, to: d}
  - {from: d, to: priv}
  - {from: d, to: up}
  - {from: d, to: no}
{{< /modules >}}

## 1. Configure the daemon

Write this in `/etc/mottainai-pawaanpu/config.yml` and restart the daemon:

```yaml
isolation_proxy:
  upstream: http://proxy.company.lan:3128
  credentials_file: /etc/mottainai-pawaanpu/proxy.cred
  no_proxy: ["*.partner.example"]
isolation_profiles:
  build:
    network: proxy
    proxy:
      allow: [www.example.org, "203.0.113.90", "*.partner.example"]
      allow_private: ["nexus.company.lan:8081"]
```

| Option | Meaning |
| --- | --- |
| `upstream` | The company proxy, as `http://<host>:<port>`. HTTPS sites work too: the proxy opens a tunnel for them. |
| `credentials_file` | Optional. A file with `user:password`, for a proxy that requires the Basic authentication. |
| `no_proxy` | Optional. Hosts to reach directly: `host[:port]`, `*.domain[:port]`, an address or a network such as `203.0.113.0/24`. Without a port, all the ports. |

The settings are for all the profiles of the node with `network: proxy`. The daemon doesn't read the variable `HTTPS_PROXY` of its own service.

If the proxy requires a password, create the file so that only root can read it. Otherwise the daemon doesn't start:

```console
$> sudo install -m 0600 /dev/null /etc/mottainai-pawaanpu/proxy.cred
$> sudoedit /etc/mottainai-pawaanpu/proxy.cred
```

The commands never see these credentials, and the log doesn't contain them. A new password is used immediately, without a restart.

## 2. Try it

```console
$> ws=$(pawaanpuctl workspace create --isolation build)
$> pawaanpuctl run $ws -- curl -sS http://www.example.org/
answer of www.example.org through the company proxy
$> pawaanpuctl run $ws -- curl -sS http://203.0.113.90/
answer of 203.0.113.90 through the company proxy
$> pawaanpuctl run $ws -- curl -sS http://api.partner.example/
partner: direct request from 10.20.0.10
$> pawaanpuctl run $ws -- curl -sS http://other.example.net/
pawaanpu proxy: destination not permitted
```

The answers come from the servers of our test network. The last request never arrived at the company proxy.

## Which path a request follows

| Destination, name or address | Path |
| --- | --- |
| In `allow_private` | Direct |
| In `allow` and in `no_proxy` | Direct, only if the address is public |
| In `allow` | Company proxy |
| In no list of the profile, also if it's in `no_proxy` | Refused: 403 |
| Address of the loopback, link-local or multicast | Refused: 403 |

- **`no_proxy` chooses the path, it doesn't permit a host.** An internal host must be in `allow_private`.
- **The names in `allow` are resolved by the company proxy**, so the node doesn't need a DNS for the internet. This also means that the daemon can't check their address: the company proxy must refuse the names that lead to your internal network.
- **No direct attempt.** If the company proxy doesn't answer, the command receives an error.

## Use an internal mirror

Many companies have a mirror of the packages, such as Nexus or Artifactory. Put it in `allow_private`: the traffic doesn't pass through the company proxy, and you don't have to permit the public sites.

For example, a Go project in the directory `hello` that takes its modules from the mirror:

```console
$> pawaanpuctl run --isolation build --workspace-from hello \
  --env GOPROXY=http://nexus.company.lan:8081/repository/go \
  --env 'GONOSUMDB=example.org/*' \
  -- go get example.org/hello@v1.0.0
go: downloading example.org/hello v1.0.0
go: added example.org/hello v1.0.0
```

The other tools have a similar option:

| Tool | Option |
| --- | --- |
| `pip` | Variable `PIP_INDEX_URL` |
| `npm` | Variable `npm_config_registry` |
| `cargo`, `maven` | Their configuration file, in the project |

## A proxy with NTLM or Kerberos

The daemon supports only a proxy without authentication or with Basic. Ask the proxy what it accepts:

```console
$> curl -sv -x http://proxy.company.lan:3128 https://www.example.org/ 2>&1 | grep -i proxy-authenticate
< Proxy-Authenticate: NTLM
```

If `Basic` isn't in the list, use [cntlm](https://github.com/versat/cntlm) as a bridge. It runs on the node, signs in to the company proxy with NTLM and offers a proxy without authentication on the loopback:

{{< flow "The path with cntlm" >}}
- title: Command
  detail: It uses 127.0.0.1:3128 of its workspace.
- title: mottainai-pawaanpu
  detail: It checks the lists and sends the request to cntlm, on 127.0.0.1:3129 of the node.
- title: cntlm
  detail: It signs in to the company proxy with NTLM.
- title: Company proxy
  detail: It reaches the site.
{{< /flow >}}

Install `cntlm` from your distribution and calculate the hash of the password, to not write it in clear:

```console
$> cntlm -H -u alice -d COMPANY
```

Write its configuration, usually `/etc/cntlm.conf`, with the line `PassNTLMv2` printed by the command. The file must be readable only by the user of `cntlm`, because the hash is enough to sign in:

```text
Username    alice
Domain      COMPANY
Auth        NTLMv2
PassNTLMv2  <hash>
Proxy       proxy.company.lan:3128
Listen      127.0.0.1:3129
Gateway     no
```

Start `cntlm`, then use it as `upstream`. The file with the credentials isn't needed:

```yaml
isolation_proxy:
  upstream: http://127.0.0.1:3129
```

- **Detect the right settings:** `cntlm -I -M http://www.example.org/` tries the types of authentication with your proxy and prints the best one.
- **Kerberos:** the versions of `cntlm` with `Auth GSS` also support it, with a ticket obtained by `kinit`.
- **Who can use it:** all the users of the node can connect to `127.0.0.1:3129` with that account. The workspaces with `network: host` can too, and those without isolation. Use an account made for this purpose.

We didn't try `cntlm` with a real proxy: these options come from its manual.

## If something doesn't work

The daemon writes each problem in its log:

```console
$> sudo pawaanpuctl runtime-logs | grep "upstream proxy"
```

| What you see | What to do |
| --- | --- |
| `the upstream proxy is not available` | The company proxy doesn't answer, or the file of the credentials isn't valid. The log has the reason. |
| `it requires valid credentials ("Basic")` | The user or the password is wrong, or `credentials_file` is missing. |
| `it requires valid credentials ("NTLM")`, or `"Negotiate"` | The proxy doesn't accept Basic: use the [bridge](#a-proxy-with-ntlm-or-kerberos). |
| `upstream proxy: request not accepted: answer 403` | The profile permits the host, but the company proxy doesn't. |
| `CONNECT tunnel failed, response 502` | One of the previous problems, with HTTPS. Look at the log. |
| `CONNECT tunnel failed, response 403` | The host isn't in the lists of the profile. |
| `… is accessible by other users: use the mode 0600` | The daemon doesn't start: run `chmod 0600` on the file. |
