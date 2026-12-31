---
title: "Build from source"
---

Pawaanpu is written in Go. The result is one binary for each program, without external libraries, that you can copy to another machine. If you only need to install it, use the [packages or the released binaries](setup.md#install-the-programs).

## Requirements

| Tool | When you need it |
| --- | --- |
| Go 1.26 or newer | Always |
| GNU Make and Git | Always. Git provides the commit shown by `--version`. |
| Internet access | To build `pawaanpu-events`, whose libraries aren't in the repository |
| A C compiler | Only for the tests, which use the race detector |
| `protoc` | Only to change the API definitions |

The programs run on Linux. A C compiler isn't used for the build, because CGO is disabled.

## Get the source

```console
$> git clone https://github.com/MottainaiCI/mottainai-pawaanpu.git
$> cd mottainai-pawaanpu
$> go version
```

## The modules

The repository contains three Go modules. The optional programs with large dependencies are separate, so that the node doesn't include them:

{{< flow "From the modules to the programs" >}}
- title: Main module
  detail: Root of the repository.
  nodes:
    - "mottainai-pawaanpu, pawaanpuctl"
    - "pawaanpu-gateway, pawaanpu-mcp"
    - "pawaanpu-relay, pawaanpu-hostd"
- title: SSH module
  detail: integrations/pawaanpu-tunnel
  nodes:
    - pawaanpu-tunnel
- title: Events module
  detail: integrations/pawaanpu-events
  nodes:
    - pawaanpu-events
{{< /flow >}}

The sources of the two optional modules are in [`integrations/pawaanpu-tunnel`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/pawaanpu-tunnel) and [`integrations/pawaanpu-events`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/pawaanpu-events).

## Build all the programs

```console
$> make
$> ./mottainai-pawaanpu --version
mottainai-pawaanpu version 0.1.0-g1a2b3c4 2026-12-30 08:55:47 UTC go1.27.3
```

`make` without arguments builds all eight programs in the root of the repository. The first time, it can take a few minutes.

## Build only what you need

Each program has a target with its name:

| Command | Module | Program |
| --- | --- | --- |
| `make mottainai-pawaanpu` | Main | Daemon of the node |
| `make pawaanpuctl` | Main | [Command line client](cli.md) |
| `make pawaanpu-gateway` | Main | [REST API](gateway.md) |
| `make pawaanpu-mcp` | Main | [Server for AI clients](mcp.md) |
| `make pawaanpu-relay` | Main | [Nodes without incoming connections](remote.md) |
| `make pawaanpu-hostd` | Main | [Guests of a host](remote.md) |
| `make pawaanpu-tunnel` | SSH | [Connection over SSH](remote.md) |
| `make pawaanpu-events` | Events | [Events to other systems](events.md) |

You can build more than one: `make pawaanpuctl pawaanpu-hostd`. Two targets build a group:

| Command | Programs |
| --- | --- |
| `make build` | The node and the client: `mottainai-pawaanpu` and `pawaanpuctl` |
| `make integrations` | The six optional programs |

## Build for another architecture

Set `GOARCH`. No other compiler is required. For example, for a 64-bit ARM machine:

```console
$> GOARCH=arm64 make
$> file mottainai-pawaanpu
```

The new binaries replace those of the previous architecture. Copy them elsewhere first if you need both.

## Install

| Files | Command |
| --- | --- |
| Node and client | `sudo make install` |
| Optional programs | `sudo make install-integrations` |
| Services for systemd | `sudo make install-systemd` and `sudo make install-integrations-systemd` |
| Services for OpenRC | `sudo make install-openrc` and `sudo make install-integrations-openrc` |
| Log rotation | `sudo make install-logrotate`, see [Logs and rotation](logs.md) |

`make install-integrations` requires all the optional programs. If you built only one, copy it by hand:

```console
$> sudo install -m 0755 pawaanpu-hostd /usr/bin/
```

`pawaanpu-hostd` also needs the service files of the node, to [prepare the images of the virtual machines](getting-started/image-remotes.md#prepare-the-image-with-the-hooks). It needs all of them, because a machine can use systemd on a host with OpenRC:

```console
$> sudo install -d /usr/share/mottainai-pawaanpu/services
$> sudo install -m 0644 contrib/systemd/mottainai-pawaanpu.service contrib/systemd/pawaanpu-provision.service \
     contrib/openrc/mottainai-pawaanpu.initd /usr/share/mottainai-pawaanpu/services/
```

To prepare a package or an image, install under another directory with `DESTDIR`:

```console
$> make install install-systemd DESTDIR=/tmp/pawaanpu-root
```

Then [create the user, the certificates and the configuration](setup.md#create-the-user-of-the-commands).

## Test your changes

| Command | What it does |
| --- | --- |
| `make lint` | Checks the format and runs `go vet` |
| `make test` | Tests the main module. As root, it also tests the change of user. |
| `make test-integrations` | Tests the other two modules |
| `make proto` | Generates the API code from `api/proto`. It requires `protoc`. |
| `make vendor` | Updates the copies of the dependencies |
| `make clean` | Removes the binaries |

The other two modules contain a copy of the main module in their `vendor`. After you change the main module, run `make vendor`, or they are built with the old code. `make test-integrations` reports a copy that isn't up to date.
