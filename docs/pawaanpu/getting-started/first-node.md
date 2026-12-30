---
title: "Your first node"
linkTitle: "1. Your first node"
---

Set up one node and run a command on it from your computer. At the end, only the certificates that you admit can use the node.

{{< modules "What you will set up" >}}
columns: 2
zones:
  - {title: Your computer, at: [1, 1, 1, 1]}
  - {title: build1.example.org, at: [2, 1, 2, 1]}
nodes:
  - {id: cli, title: pawaanpuctl, detail: [Certificate of alice], at: [1, 1]}
  - {id: node, title: mottainai-pawaanpu, detail: [Server certificate, Admits only alice], at: [2, 1], main: true}
edges:
  - {from: cli, to: node}
{{< /modules >}}

You need two Linux machines, or one for both roles.

## 1. Install the daemon

On the node, install the daemon and the command line, then create the unprivileged user that will run the commands. On Macaroni OS:

```console
$> sudo anise install dev-util/mottainai-pawaanpu dev-util/pawaanpuctl
$> id mottainai-pawaanpu 2> /dev/null || sudo useradd --system --shell /sbin/nologin mottainai-pawaanpu
```

On the client, install only `dev-util/pawaanpuctl`.

On another distribution, use [the binaries or the sources](../setup.md#install-the-programs).

## 2. Create the certificates

The node and the client recognize each other through certificates signed by your CA. On the client, create the CA, a certificate for the node and one for yourself:

```console
$> pawaanpuctl pki -d pki ca
$> pawaanpuctl pki -d pki server server build1.example.org 192.0.2.10
$> pawaanpuctl pki -d pki client alice
$> ls pki
alice.crt
alice.key
ca.crt
ca.key
server.crt
server.key
```

After the name of the server file, list every host name and address that clients use to reach the node. `alice` becomes your identity on the node.

Copy `ca.crt`, `server.crt` and `server.key` to the node. Never copy `ca.key`: it can create new clients. On the node, install the files:

```console
$> sudo install -m 0644 ca.crt server.crt /etc/mottainai-pawaanpu/tls
$> sudo install -m 0600 server.key /etc/mottainai-pawaanpu/tls
```

## 3. Configure and start the daemon

Write `/etc/mottainai-pawaanpu/config.yml` on the node. This configuration accepts TCP connections and admits only `alice`:

```yaml
agent:
  name: build1
transports:
  vsock:
    enabled: false
  tcp:
    enabled: true
    access:
      allowed: [alice]
execution:
  user: mottainai-pawaanpu
```

Check it, then start the service. With OpenRC, use `rc-service mottainai-pawaanpu start`.

```console
$> sudo mottainai-pawaanpu print
$> sudo systemctl enable --now mottainai-pawaanpu
```

The log shows one listener for each plane (the lines of the local sockets are omitted here). Open TCP ports 8443, 8444 and 8445 in the firewall of the node.

```json
{"address":"0.0.0.0:8443","level":"info","listener":"tcp","msg":"listening","plane":"control","time":"2026-12-29T16:07:25Z","transport":"tcp"}
{"address":"0.0.0.0:8444","level":"info","listener":"tcp","msg":"listening","plane":"data","time":"2026-12-29T16:07:25Z","transport":"tcp"}
{"address":"0.0.0.0:8445","level":"info","listener":"tcp","msg":"listening","plane":"events","time":"2026-12-29T16:07:25Z","transport":"tcp"}
{"instance":"run-4361c8bf07cd8ba9f9f3","level":"info","msg":"runtime started","time":"2026-12-29T16:07:25Z","version":"0.1.0"}
```

## 4. Connect

On the client, set the connection once for the current shell:

```console
$> export PAWAANPU_ENDPOINT=tcp:build1.example.org
$> export PAWAANPU_CERT=$PWD/pki/alice.crt PAWAANPU_KEY=$PWD/pki/alice.key PAWAANPU_CA=$PWD/pki/ca.crt
```

`info` verifies the connection and describes the node. The first line is the runtime, the second the machine and the third the supported features.

```console
$> pawaanpuctl info
{"name":"build1","instance_id":"run-4361c8bf07cd8ba9f9f3","version":"0.1.0","started_at":"2026-12-29T16:07:25.137929886Z"}
{"hostname":"build1","os":"linux","arch":"amd64","kernel":"6.12.45-macaroni","cpus":8,"memory_total":"33067294720","memory_available":"6354063360","disk_total":"16533647360","disk_available":"16476110848"}
{"protocol_version":"1.0","compressions":["COMPRESSION_NONE","COMPRESSION_GZIP","COMPRESSION_ZSTD"],"default_compression":"COMPRESSION_ZSTD","transports":["tcp","unix"],"features":["pty","secrets","archives","files","event-replay","isolation"],"chunk_size":262144,"max_compressed_size":"8589934592","max_extracted_size":"34359738368"}
```

A certificate that isn't in `allowed` is refused, even when your CA signed it:

```console
$> PAWAANPU_CERT=pki/bob.crt PAWAANPU_KEY=pki/bob.key pawaanpuctl health
ERROR: client not authorized
```

## 5. Run a command

This small project, `hello/Makefile`, records where it was built:

```makefile
dist/hello.txt:
	mkdir -p dist
	echo "Built on $$(hostname) by $$(id -un)" > $@
```

Upload it and build it on the node:

```console
$> pawaanpuctl run --workspace-from ./hello -- make
mkdir -p dist
echo "Built on $(hostname) by $(id -un)" > dist/hello.txt
```

This single command created a directory on the node, called a **workspace**, uploaded the project, ran `make` and removed the workspace. The commands ran as the user `mottainai-pawaanpu`, not as root.

## Use the node locally

Root can also use the node locally, without certificates, through the Unix sockets that are enabled by default. This command confirms which user runs your commands:

```console
$> sudo pawaanpuctl run --workspace-from ./project -- id
uid=999(mottainai-pawaanpu) gid=999(mottainai-pawaanpu) groups=999(mottainai-pawaanpu)
```

## Next step

[Keep a workspace and collect the result of a build](first-build.md).
