---
title: "How the network proxy works"
linkTitle: "Network proxy"
---

With `network: proxy`, the commands of a workspace reach only the hosts that you list. **The proxy is `mottainai-pawaanpu` itself**: the same daemon that manages the workspace opens a port on its `127.0.0.1`, receives the requests and decides which ones can leave. There's no Squid or other program to install, and no interface, route or firewall to configure.

{{< modules "The daemon manages the workspace and is its proxy" >}}
columns: 3
zones:
  - {title: "Workspace, with its own network", at: [1, 1, 2, 1]}
nodes:
  - {id: cmd, title: Command, detail: ["HTTPS_PROXY=", "http://127.0.0.1:3128"], at: [1, 1]}
  - {id: port, title: "127.0.0.1:3128", detail: [Port opened, by the daemon], at: [2, 1]}
  - {id: d, title: mottainai-pawaanpu, detail: ["Workspace manager and HTTP proxy, in the network of the node", "Compares each request with allow and allow_private"], at: [1, 2], span: 2, main: true}
  - {id: pub, title: Public host, detail: [Listed in allow], at: [3, 2]}
  - {id: no, title: Any other host, detail: ["Refused: 403", Written in the log], at: [1, 3]}
  - {id: priv, title: Internal host, detail: [Listed in allow_private], at: [3, 3]}
edges:
  - {from: cmd, to: port}
  - {from: d, to: cmd, text: starts}
  - {from: port, to: d, text: requests}
  - {from: d, to: pub}
  - {from: d, to: priv}
  - {from: d, to: no}
{{< /modules >}}

{{< flow "What the daemon does" >}}
- title: Network
  detail: At the first command, it creates a network for the workspace, with only the loopback interface.
- title: Port
  detail: It enters that network, opens 127.0.0.1:3128 and returns to the network of the node. The port remains in the workspace.
- title: Command
  detail: It starts the command with the variables that point to that port.
- title: Requests
  detail: It answers on the port, checks the lists and connects from the network of the node.
{{< /flow >}}

The daemon is therefore the bridge between the two networks, and the two lists are its whitelist:

| List | For | Example |
| --- | --- | --- |
| `allow` | Hosts with a public address | `"*.example.org"` |
| `allow_private` | Hosts of your internal network | `"registry.lan:5000"` |

What isn't in a list is refused. Each workspace has its own port and its own copy of the lists, so many can use `3128` at the same time. That port isn't open on the node. When the workspace is removed, its proxy ends.

The command has no other path to follow. This is the network that it sees:

```console
$> ws=$(pawaanpuctl workspace create --isolation web)
$> pawaanpuctl run $ws -- ip -br addr
lo               UNKNOWN        127.0.0.1/8 ::1/128 
$> pawaanpuctl run $ws -- ip route
$> pawaanpuctl run $ws -- ss -tln
State  Recv-Q Send-Q Local Address:Port Peer Address:Port
LISTEN 0      4096       127.0.0.1:3128      0.0.0.0:*   
```

## Write the rules

The examples of this page use this profile. `registry.lan` is a server of the internal network:

```yaml
isolation_profiles:
  web:
    network: proxy
    proxy:
      allow: ["*.example.org"]
      allow_private: ["registry.lan:5000"]
```

| Entry | Permits |
| --- | --- |
| `www.example.org` | That host, on the ports 80 and 443 |
| `www.example.org:8443` | That host, only on the port 8443 |
| `*.example.org` | All the subdomains, at any level. Not `example.org` itself: add it if needed. |
| `203.0.113.80` | An address, for the programs that don't use a name |

Put a host in `allow` if its address is public, in `allow_private` if it's on your internal network.

## What the proxy checks

{{< flow "The checks of a connection" >}}
- title: Name and port
  detail: Is the destination in allow or in allow_private? If not, the answer is 403.
- title: DNS
  detail: The daemon resolves the name with the DNS of the node. The workspace doesn't need one.
- title: Address
  detail: Is the address that is about to be used public? Only allow_private admits an internal one.
- title: Connection
  detail: The proxy connects and copies the data in both directions.
{{< /flow >}}

The address is checked on the connection itself, after the DNS. A permitted name can't lead to your internal network, also if its owner changes the DNS record. In this test `internal.example.org` matches `*.example.org`, but its address is that of the internal registry:

```console
$> pawaanpuctl run $ws -- curl -sS http://www.example.org/
www.example.org: request from 10.20.0.10
$> pawaanpuctl run $ws -- curl -sS http://registry.lan:5000/
registry.lan: request from 10.20.0.10
$> pawaanpuctl run $ws -- curl -sS http://internal.example.org/
pawaanpu proxy: destination not permitted
$> pawaanpuctl run $ws -- curl -sS http://registry.lan:22/
pawaanpu proxy: destination not permitted
```

These addresses are refused in every case, also with `allow_private`: the loopback of the node, the link-local ones, which include the metadata services of the clouds, and multicast.

## HTTP and HTTPS

{{< sequence "A request with HTTPS" >}}
actors:
  - {id: cmd, title: Command, detail: In the workspace}
  - {id: proxy, title: Proxy, detail: "127.0.0.1:3128"}
  - {id: site, title: Site, detail: "www.example.org:443"}
steps:
  - {from: cmd, to: proxy, text: "CONNECT www.example.org:443"}
  - {from: proxy, to: site, text: Connection after the checks}
  - {from: proxy, to: cmd, text: 200 Connection established, reply: true}
  - {from: cmd, to: site, text: TLS and encrypted data}
  - {from: site, to: cmd, text: Encrypted answer, reply: true}
{{< /sequence >}}

- **HTTPS:** the proxy sees the name and the port, not the content. The TLS session is between the command and the site, so no additional certificate is needed.
- **HTTP:** the proxy receives the request and repeats it to the site.
- **Other protocols:** they work only if the program can open a tunnel with `CONNECT` and the port is in the rules. UDP, ping and SOCKS aren't available.

## How the programs find it

The daemon defines these variables for every command, also those of the Mottainai tasks and of the AI clients:

```console
$> pawaanpuctl run $ws -- sh -c 'env | grep -i proxy'
no_proxy=localhost,127.0.0.1,::1
https_proxy=http://127.0.0.1:3128
NO_PROXY=localhost,127.0.0.1,::1
HTTPS_PROXY=http://127.0.0.1:3128
HTTP_PROXY=http://127.0.0.1:3128
http_proxy=http://127.0.0.1:3128
```

Most command-line tools use them, for example `curl`, `git` with HTTPS, `apk`, `pip` and `go`. Some environments need their own option. For Java, use `-Dhttps.proxyHost=127.0.0.1 -Dhttps.proxyPort=3128`.

The variables that the client passes have priority. If a task already defines `HTTP_PROXY`, for example with the proxy of your company, remove it: that address can't be reached from the workspace. The company proxy is a [setting of the daemon](company-proxy.md).

The variables are only a hint, not the protection. A program that ignores them doesn't leave the workspace, because no other path exists:

```console
$> pawaanpuctl run $ws -- curl -sS --noproxy '*' http://www.example.org/
curl: (6) Could not resolve host: www.example.org
$> pawaanpuctl run $ws -- curl -sS --noproxy '*' http://203.0.113.80/
curl: (7) Failed to connect to 203.0.113.80 port 80 after 0 ms: Could not connect to server
```

The services started in the workspace remain reachable on `127.0.0.1`, from its commands only. Another workspace with the same profile has its own network and doesn't see them.

## Find what was refused

Each refusal is in the log of the daemon, with the workspace:

```json
{"address":"www.example.com:443","level":"warning","msg":"connection refused by the isolation","time":"2026-12-30T13:48:44Z","workspace":"ws-4b9bcb9d2bc80541558d"}
```

To prepare the list for a new build, start with the hosts that you know, run the build and look for the refused names:

```console
$> sudo pawaanpuctl runtime-logs | grep "refused by the isolation"
```

The permitted connections aren't written in the log.

| What the command shows | Meaning |
| --- | --- |
| `CONNECT tunnel failed, response 403`, or `destination not permitted` | The host, the port or the address isn't permitted. Look at the log. |
| Response `502` | The host is permitted but doesn't answer, or the node can't resolve its name |
| Response `503`, `too many connections` | The workspace has 256 connections open |
| `Could not resolve host` | The program doesn't use the proxy |

With HTTP, `curl` ends successfully also when the proxy answers `403`. In the scripts use `curl -f`.

## Proxy or NAT

| | `proxy` | [`netns:<name>` with NAT](getting-started/network-nat.md) |
| --- | --- | --- |
| Setup | Only the profile | Namespace, routes and firewall on the node |
| Rules | Names of the hosts | Addresses and ports |
| Protocols | HTTP, HTTPS and tunnels with `CONNECT` | All |
| Programs | Must support a proxy | No change |
| DNS in the workspace | Not available, not needed | Necessary |
| Between workspaces | Always separate | Shared by those of the same network |
| Services for other machines | No | Yes, with DNAT |
| Change the rules | Also [without a restart](isolation.md#change-the-profiles-without-a-restart), for new workspaces | On the firewall, immediately |

Start with the proxy for builds and AI clients that download packages. Names are easier to maintain than the addresses of a CDN, which change often.

## Limits

- **A permitted site can receive data.** The proxy limits where a command connects, not what it sends. Don't permit sites where anyone can publish, if the workspace contains confidential data.
- **Shared services hide the real destination.** With HTTPS the proxy trusts the name in `CONNECT`. Some CDNs can answer for other sites on the same connection.
- **A profile uses one network.** It can't have the proxy and a network namespace together.
- **The node must reach the hosts.** Its firewall and routes apply. If it needs a proxy to go out, configure it in [`isolation_proxy`](company-proxy.md).
- **The rules belong to the workspace.** They're copied when it's created: after a change, create a new one.
