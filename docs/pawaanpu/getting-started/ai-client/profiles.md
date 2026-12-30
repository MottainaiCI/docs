---
title: "Let an AI client use several isolation profiles"
linkTitle: "Several profiles and ARM64"
---

One `pawaanpu-mcp` can create workspaces with a different network, system or architecture. You define the profiles on the node, and the AI client chooses one for each workspace among those that you allow.

Here the same script runs in three workspaces: without network, with access to one site, and in an ARM64 system on an AMD64 computer.

{{< modules "One MCP server, three kinds of workspace" >}}
columns: 4
zones:
  - {title: Node, at: [3, 1, 4, 3]}
nodes:
  - {id: ai, title: AI client, detail: [Asks for a profile], at: [1, 2]}
  - {id: mcp, title: pawaanpu-mcp, detail: [Same mcp.yml], at: [2, 2]}
  - {id: node, title: Daemon, detail: [Checks, isolation_allowed], at: [3, 2], main: true}
  - {id: closed, title: closed, detail: [Default, No network], at: [4, 1]}
  - {id: web, title: web, detail: [Only example.com], at: [4, 2]}
  - {id: arm, title: arm64, detail: ["Alpine ARM64, QEMU", No network], at: [4, 3]}
edges:
  - {from: ai, to: mcp, text: MCP}
  - {from: mcp, to: node, text: TLS}
  - {from: node, to: closed}
  - {from: node, to: web}
  - {from: node, to: arm}
{{< /modules >}}

Start from [Prepare the node](_index.md), up to step 5: you need `mcp.yml`, `tool.sh` and the project `hello`. For ARM64 you also need Linux 6.7 or later and the static user-mode binary of QEMU, `qemu-aarch64` or `qemu-aarch64-static`. On Macaroni OS, install it with:

```console
$> sudo anise install app-emulation/qemu
```

## 1. Prepare the ARM64 system

Download the small system of Alpine Linux, check it and extract it on the node:

```console
$> cd ~/pawaanpu-mcp
$> alpine=alpine-minirootfs-3.25.1-aarch64.tar.gz
$> curl -fsSO https://dl-cdn.alpinelinux.org/alpine/v3.25/releases/aarch64/$alpine
$> curl -fsSO https://dl-cdn.alpinelinux.org/alpine/v3.25/releases/aarch64/$alpine.sha256
$> sha256sum -c $alpine.sha256
alpine-minirootfs-3.25.1-aarch64.tar.gz: OK
$> sudo mkdir -p /srv/rootfs/alpine-arm64
$> sudo tar -C /srv/rootfs/alpine-arm64 -xzf $alpine
```

## 2. Define the profiles

This replaces the configuration of the first guide. Only `isolation_profiles`, `isolation` and `isolation_allowed` change:

```console
$> sudo tee /etc/mottainai-pawaanpu/config.yml > /dev/null <<'EOF'
agent:
  name: build1
policies:
  build:
    allow: [runtime.read, workspace.*, execution.*, archive.*, filesystem.*]
isolation_profiles:
  closed:
    network: none
  web:
    network: proxy
    proxy: {allow: [example.com]}
  arm64:
    network: none
    rootfs: /srv/rootfs/alpine-arm64
transports:
  vsock:
    enabled: false
  tcp:
    enabled: true
    bind_address: 127.0.0.1
    access:
      allowed: [assistant]
      policy: build
      isolation: closed
      isolation_allowed: [web, arm64]
execution:
  user: mottainai-pawaanpu
EOF
$> sudo systemctl restart mottainai-pawaanpu     # or rc-service mottainai-pawaanpu restart
```

| Setting | Meaning |
| --- | --- |
| `isolation` | The profile of a workspace when the client doesn't ask for one. |
| `isolation_allowed` | The other profiles that the client can ask for. |
| `rootfs` | The system that the commands see. Pawaanpu detects that it's ARM64 and uses QEMU by itself. |

`mcp.yml` doesn't change. A profile can also set limits, visible directories or a prepared network: see [Workspace isolation](../../isolation.md#define-the-profiles).

## 3. Try the profiles by hand

`workspace_create` has the optional field `isolation`:

```console
$> ./tool.sh workspace_create '{"runtime_id": "build1", "name": "tests"}' | jq -c .isolation
{"mode":"workspace","network":"none","profile":"closed"}
$> ./tool.sh workspace_create '{"runtime_id": "build1", "name": "download", "isolation": "web"}' | jq -c .isolation
{"mode":"workspace","network":"proxy","profile":"web"}
$> ./tool.sh workspace_create '{"runtime_id": "build1", "name": "arm", "isolation": "arm64"}' | jq -c .isolation
{"arch":"arm64","mode":"workspace","network":"none","profile":"arm64"}
```

A profile outside the list is refused, even if it exists on the node:

```console
$> ./tool.sh workspace_create '{"runtime_id": "build1", "isolation": "host"}'
"PERMISSION_DENIED: the isolation profile \"host\" isn't permitted: available \"web, arm64\""
```

See the three workspaces from the node, then remove them:

```console
$> sudo pawaanpuctl workspace list
ID                       NAME      OWNER           ISOLATION                    CREATED
ws-10cc1b49524a777f6ac2  download  cert:assistant  web (network proxy)          2026-12-29 22:28:09
ws-468d57bb1d8ac1451006  tests     cert:assistant  closed (network none)        2026-12-29 22:28:07
ws-fa051ecb1415d59090c6  arm       cert:assistant  arm64 (network none, arm64)  2026-12-29 22:28:11
$> for ws in $(sudo pawaanpuctl workspace list | awk 'NR > 1 {print $1}'); do sudo pawaanpuctl workspace remove $ws; done
```

The last command removes every workspace of the node. Use it only on a node for tests.

## 4. Ask an AI client

Add to the project a script that describes where it runs:

```console
$> cat > hello/where.sh <<'EOF'
. /etc/os-release
echo "system: $NAME, architecture: $(uname -m)"
if curl -sf -m 10 http://example.com > /dev/null 2>&1 || wget -q -T 10 -O /dev/null http://example.com 2> /dev/null
then echo "example.com: reachable"
else echo "example.com: not reachable"
fi
EOF
```

Name the profiles in the request, because the description of the tool doesn't list them:

```console
$> cat > profiles.txt <<'EOF'
Use only the pawaanpu tools, on the runtime build1.
Create three workspaces: one without the field isolation, one with isolation "web", one with isolation "arm64".
In each one, upload the local directory hello:. to src, run "sh src/where.sh", wait for its end and read its log.
Then destroy the three workspaces.
Answer with one table: profile, architecture, system, example.com.
EOF
```

Give it to your client. With Claude Code:

```console
$> cat > mcp.json <<EOF
{"mcpServers": {"pawaanpu": {"command": "pawaanpu-mcp", "args": ["stdio", "-c", "$PWD/mcp.yml"]}}}
EOF
$> claude -p "$(cat profiles.txt)" --mcp-config mcp.json --strict-mcp-config \
    --tools "" --allowedTools "mcp__pawaanpu" --no-session-persistence < /dev/null
```

A real answer. Without the field `isolation`, the workspace got the profile `closed`:

| profile | architecture | system | example.com |
|---|---|---|---|
| closed (default, no isolation field) | x86_64 | MacaroniOS | not reachable |
| web | x86_64 | MacaroniOS | reachable |
| arm64 | aarch64 | Alpine Linux | not reachable |

`MacaroniOS` is the system of this node: yours can differ.

With Codex:

```console
$> codex exec --ephemeral --skip-git-repo-check --ignore-user-config \
    --sandbox read-only --disable shell_tool --disable apps \
    -c 'mcp_servers.pawaanpu.command="pawaanpu-mcp"' \
    -c "mcp_servers.pawaanpu.args=[\"stdio\",\"-c\",\"$PWD/mcp.yml\"]" \
    -c 'mcp_servers.pawaanpu.default_tools_approval_mode="approve"' \
    "$(cat profiles.txt)" < /dev/null
```

Codex gave the same result:

| Profile | Architecture | System | example.com |
|---|---|---|---|
| closed (default) | x86_64 | MacaroniOS | Not reachable |
| web | x86_64 | MacaroniOS | Reachable |
| arm64 | aarch64 | Alpine Linux | Not reachable |

The other clients use the same request with the command of their chapter.

## 5. Build for ARM64

The small Alpine system contains only basic commands. To compile, the profile needs a compiler in its rootfs, or `root: true` and access to the packages of the distribution. [Install packages in a workspace](../install-packages.md) shows how: use the ARM64 rootfs in its profile.

Emulated programs are much slower. For a system with its own ARM64 kernel, use a [virtual machine](../../virtual-machines.md).

## Choose the profile yourself

If the AI client must not choose, leave out `isolation_allowed` and use one of these:

| Need | Configuration |
| --- | --- |
| A fixed profile for each AI client | A certificate and an `mcp.yml` for each one, and its name in [`access.identities`](../../isolation.md#assign-a-profile). |
| A fixed profile for each user of a shared server | The [remote MCP server](../../mcp.md#remote-clients): every user has an identity of their own. |
| Separate addresses | A [listener](../../access.md) for each profile, each one a runtime in `mcp.yml`. The client can still choose the runtime. |

A workspace keeps its profile until you remove it. To change profile, create another workspace.
