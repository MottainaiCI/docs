---
title: "Let an AI client build your project"
linkTitle: "Prepare the node"
---

Give an AI client, such as Claude Code, a place to build and test a project without access to your files or an open network. You will first use the tools by hand, to see what they do, then connect Claude Code, Codex, OpenCode, Pi or a local model.

The AI client doesn't run commands itself. It asks `pawaanpu-mcp`, a server for the Model Context Protocol (MCP), which sends them to the daemon `mottainai-pawaanpu`. The daemon runs them in an isolated workspace.

{{< modules "What the AI client can reach" >}}
columns: 4
zones:
  - {title: Your user, at: [1, 1, 2, 1]}
  - {title: Node, at: [3, 1, 4, 1]}
nodes:
  - {id: ai, title: AI client, detail: [Asks to use, a tool], at: [1, 1]}
  - {id: mcp, title: pawaanpu-mcp, detail: [Reads only ./hello, Is assistant], at: [2, 1]}
  - {id: node, title: Daemon, detail: ["Policy: build", "Isolation: ai"], at: [3, 1], main: true}
  - {id: ws, title: Workspace, detail: [Only its files, and processes], at: [4, 1]}
  - {id: files, title: Project, detail: [./hello], at: [2, 2]}
  - {id: net, title: Allowed hosts, detail: [example.com], at: [4, 2]}
edges:
  - {from: ai, to: mcp, text: MCP}
  - {from: mcp, to: node, text: TLS}
  - {from: node, to: ws}
  - {from: mcp, to: files}
  - {from: ws, to: net, text: Proxy}
{{< /modules >}}

This guide is complete: you don't need the previous ones. Everything runs on one Linux computer. Copy the commands in order, in the same terminal. The **Copy** button leaves out the prompt `$>` and the output.

## 1. Install the programs

On Macaroni OS, install Pawaanpu, its MCP server and `jq`, that this guide uses to read the answers:

```console
$> sudo anise install dev-util/mottainai-pawaanpu dev-util/pawaanpuctl dev-util/pawaanpu-mcp app-misc/jq-bin
$> id mottainai-pawaanpu 2> /dev/null || sudo useradd --system --shell /sbin/nologin mottainai-pawaanpu
```

On another distribution, install `jq` and `curl`, then Pawaanpu from [the binaries](../../setup.md#with-the-binaries) or from its sources:

```console
$> make build pawaanpu-mcp
$> sudo make install install-systemd     # or install-openrc
$> sudo install -m 0755 pawaanpu-mcp /usr/bin/pawaanpu-mcp
```

The example also needs `make` and `curl` on the node, because the commands use the programs of the node.

| Program | Role |
| --- | --- |
| `mottainai-pawaanpu` | The daemon that runs the commands |
| `pawaanpu-mcp` | The MCP server that the AI client starts |
| `pawaanpuctl` | The command line, here to create certificates and check the result |

## 2. Create the certificates

The assistant gets its own identity, `assistant`. You can then limit it, and recognize what it did.

```console
$> mkdir -p ~/pawaanpu-mcp && cd ~/pawaanpu-mcp
$> pawaanpuctl pki -d pki ca
$> pawaanpuctl pki -d pki server server localhost 127.0.0.1
$> pawaanpuctl pki -d pki client assistant
$> sudo install -m 0644 pki/ca.crt pki/server.crt /etc/mottainai-pawaanpu/tls
$> sudo install -m 0600 pki/server.key /etc/mottainai-pawaanpu/tls
```

## 3. Configure the node

This replaces `/etc/mottainai-pawaanpu/config.yml`. If you already use the daemon, add these settings to yours instead.

```console
$> sudo tee /etc/mottainai-pawaanpu/config.yml > /dev/null <<'EOF'
agent:
  name: build1
policies:
  build:
    allow: [runtime.read, workspace.*, execution.*, archive.*, filesystem.*]
isolation_profiles:
  ai:
    network: proxy
    proxy: {allow: [example.com]}
transports:
  vsock:
    enabled: false
  tcp:
    enabled: true
    bind_address: 127.0.0.1
    access:
      allowed: [assistant]
      policy: build
      isolation: ai
execution:
  user: mottainai-pawaanpu
EOF
$> sudo systemctl restart mottainai-pawaanpu     # or rc-service mottainai-pawaanpu restart
```

| Setting | Effect on the assistant |
| --- | --- |
| `policy: build` | It can manage its own workspaces, commands and files, and nothing else. |
| `isolation: ai` | Its commands don't see your files or the other processes. |
| `proxy.allow` | Its commands can reach only these hosts. List the package registries that your builds need. |
| `bind_address` | Only programs on this computer can connect. |

Check that the node answers and supports isolation:

```console
$> pawaanpuctl -e tcp:127.0.0.1 --cert pki/assistant.crt --key pki/assistant.key --ca pki/ca.crt info | grep -o '"isolation"'
"isolation"
```

If nothing appears, the log of the daemon explains what [isolation requires](../../isolation.md#requirements).

## 4. Create a project and configure the MCP server

The project records where it was built:

```console
$> mkdir -p hello
$> printf 'dist/hello.txt:\n\tmkdir -p dist\n\techo "Built by $$(id -un) in $$(pwd)" > $@\n' > hello/Makefile
$> cat hello/Makefile
dist/hello.txt:
	mkdir -p dist
	echo "Built by $$(id -un) in $$(pwd)" > $@
```

`mcp.yml` says which nodes and local directories the tools can use. `roots` contains only the project, so the assistant can't upload anything else:

```console
$> cat > mcp.yml <<EOF
runtime_ca: $PWD/pki/ca.crt
runtimes:
  - id: build1
    endpoint: {transport: tcp, host: 127.0.0.1, server_name: localhost}
tools: ["runtime_*", "workspace_*", "exec_*", "file_*", "archive_*", "transfer_*"]
local:
  cert: $PWD/pki/assistant.crt
  key: $PWD/pki/assistant.key
  roots:
    - {name: hello, path: $PWD/hello}
EOF
```

## 5. Try the tools by hand

An AI client sends messages to the standard input of `pawaanpu-mcp`. This script does the same for one tool, so you can check the server before you involve an AI:

```console
$> cat > tool.sh <<'EOF'
#!/bin/sh
# Usage: tool.sh <tool> <arguments in JSON>
{
  echo '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"test","version":"1"}}}'
  echo '{"jsonrpc":"2.0","method":"notifications/initialized"}'
  printf '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"%s","arguments":%s}}\n' "$1" "$2"
  sleep 2
} | pawaanpu-mcp stdio -c mcp.yml 2> mcp.log | jq 'select(.id == 2) | .result | .structuredContent // .content[0].text'
EOF
$> chmod +x tool.sh
```

These are the calls that an AI client makes for a build:

{{< sequence "A build through the tools" >}}
actors:
  - {id: ai, title: AI client, detail: Or tool.sh}
  - {id: mcp, title: pawaanpu-mcp, detail: Certificate assistant}
  - {id: node, title: Daemon, detail: Profile ai}
steps:
  - {from: ai, to: mcp, text: workspace_create}
  - {from: mcp, to: node, text: Create an isolated workspace}
  - {from: ai, to: mcp, text: archive_upload}
  - {from: mcp, to: node, text: Content of ./hello}
  - {from: ai, to: mcp, text: exec_start make}
  - {from: mcp, to: node, text: Start the command}
  - {from: ai, to: mcp, text: "exec_wait, exec_logs"}
  - {from: node, to: ai, text: Exit code and output, reply: true}
  - {from: ai, to: mcp, text: archive_fetch}
  - {from: node, to: mcp, text: Files saved in ./hello, reply: true}
{{< /sequence >}}

**Create a workspace.** The answer shows the owner and the isolation that the node applied:

```console
$> ./tool.sh workspace_create '{"runtime_id": "build1", "name": "by-hand"}' | tee ws.json
{
  "created_at": "2026-12-29T22:01:30.854636849Z",
  "id": "ws-a41d3af364147bf59024",
  "isolation": {
    "mode": "workspace",
    "network": "proxy",
    "profile": "ai"
  },
  "name": "by-hand",
  "owner": "cert:assistant",
  "session_policy": "SESSION_POLICY_KEEP"
}
$> ws=$(jq -r .id ws.json)
```

**Upload the project.** `hello:.` is the root `hello` of `mcp.yml`:

```console
$> ./tool.sh archive_upload '{"runtime_id": "build1", "workspace_id": "'$ws'", "source": "hello:.", "destination": "src"}' | jq -r .transfer_id
trf-0faf90e22ad36050b9f3
```

**Run the build** and read its result:

```console
$> exe=$(./tool.sh exec_start '{"runtime_id": "build1", "workspace_id": "'$ws'", "command": ["make", "-C", "src"]}' | jq -r .execution_id)
$> ./tool.sh exec_wait '{"runtime_id": "build1", "execution_id": "'$exe'"}' | jq '{state, exit_code}'
{
  "state": "exited",
  "exit_code": 0
}
$> ./tool.sh exec_logs '{"runtime_id": "build1", "execution_id": "'$exe'"}' | jq -r .output
make: Entering directory '/workspace/src'
mkdir -p dist
echo "Built by $(id -un) in $(pwd)" > dist/hello.txt
make: Leaving directory '/workspace/src'
```

**Download the result.** The file appears on your computer, in the project:

```console
$> ./tool.sh archive_fetch '{"runtime_id": "build1", "workspace_id": "'$ws'", "source": "src/dist", "destination": "hello:dist"}' | jq -r .transfer_id
trf-a3d99da137d19e3b42fa
$> cat hello/dist/hello.txt
Built by pawaanpu in /workspace/src
```

## 6. Check the limits

Do now what a wrong or malicious instruction could ask an AI client to do.

**Upload another directory.** The MCP server refuses it:

```console
$> ./tool.sh archive_upload '{"runtime_id": "build1", "workspace_id": "'$ws'", "source": "hello:../pki", "destination": "x"}'
"INVALID_ARGUMENT: invalid path \"../pki\""
```

**Read other files and reach another site.** The command runs, but in the workspace your home doesn't exist and the proxy refuses the connection:

```console
$> cat > probe.json <<EOF
{"runtime_id": "build1", "workspace_id": "$ws", "command": ["sh", "-c", "ls $HOME; curl -sS https://www.debian.org"]}
EOF
$> exe=$(./tool.sh exec_start "$(cat probe.json)" | jq -r .execution_id)
$> ./tool.sh exec_logs '{"runtime_id": "build1", "execution_id": "'$exe'"}' | jq -r .output
ls: cannot access '/home/alice': No such file or directory
curl: (56) CONNECT tunnel failed, response 403
```

**See it from the node.** Root sees every workspace with its owner:

```console
$> sudo pawaanpuctl workspace list
ID                       NAME     OWNER           ISOLATION           CREATED
ws-a41d3af364147bf59024  by-hand  cert:assistant  ai (network proxy)  2026-12-29 22:01:30
```

The log of the daemon also records the connection refused. With systemd, read it with `journalctl -u mottainai-pawaanpu`.

Remove the workspace:

```console
$> ./tool.sh workspace_destroy '{"runtime_id": "build1", "workspace_id": "'$ws'"}'
{
  "ok": true
}
$> rm -r hello/dist
```

## 7. Write the request

Every AI client of this guide gets the same request:

```console
$> cat > request.txt <<'EOF'
Use only the pawaanpu tools, on the runtime build1:
1. Create a workspace and upload the local directory hello:. to src.
2. Run "make -C src", wait for its end and read its log.
3. Download src/dist to hello:dist.
4. Run "ls /root" and read its log.
5. Destroy the workspace.
Answer with the exit code and the output of both commands.
EOF
```

The fourth point is the check: the build must succeed, and the directory of root must not exist.

## 8. Choose your AI client

Each chapter starts from here, runs the request and shows the result:

| AI client | Where the model runs |
| --- | --- |
| [Claude Code](claude-code.md) | Anthropic |
| [Codex](codex.md) | OpenAI |
| [OpenCode](opencode.md) | The provider that you choose, also local |
| [Pi](pi.md) | The provider that you choose, also local |
| [VS Code](../../vscode.md) | The provider that you choose |
| [The first four with Ollama](ollama.md) | Your computer |

To use workspaces with a different network or architecture from the same AI client, continue with [several profiles and ARM64](profiles.md).

The connection is always the same. The client starts `pawaanpu-mcp stdio -c mcp.yml` as a child process and exchanges MCP messages with it. For a client that isn't in the list, use this command in its MCP configuration, with the absolute path of `mcp.yml`.

An AI client also has tools of its own that act directly on your computer, such as a shell. Pawaanpu doesn't limit those. The commands in the chapters disable them, so the client can work only on the node.

## 9. Undo everything

When you have finished with the AI clients:

```console
$> sudo systemctl stop mottainai-pawaanpu     # or rc-service mottainai-pawaanpu stop
$> cd && rm -r ~/pawaanpu-mcp
```

## If something doesn't work

| Symptom | What to check |
| --- | --- |
| `tool.sh` prints nothing | The error of the server in `mcp.log`. |
| `UNAVAILABLE: runtime not available` | The reason in `mcp.log`. The daemon must be running, and `server_name` must be a name in the server certificate. |
| `command "make" not found` | Commands use the programs of the node. Install `make` there, or use a [rootfs](../install-packages.md). |
| The AI client doesn't show the tools | The path of `mcp.yml` must be absolute. Restart the client after a change. |

## Next steps

- [Give a credential to a command](../../secrets.md#store-it-once-use-it-many-times) without showing it to the AI client.
- Let the AI client [create its own virtual machines](../vm-flavors.md#9-give-the-machines-to-an-ai-client).
- Use a [virtual machine](../virtual-machine.md) as the node for code that you don't trust.
- [Serve remote AI clients](../../mcp.md#remote-clients) over HTTPS, with tokens or OIDC.
- See [all the tools](../../mcp.md#tools).
