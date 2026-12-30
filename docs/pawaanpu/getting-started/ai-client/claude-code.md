---
title: "Use Claude Code with Pawaanpu"
linkTitle: "Claude Code"
---

Start from [Prepare the node](_index.md): you need `mcp.yml` and `request.txt`, and the daemon must be running.

Install Claude Code. On Macaroni OS:

```console
$> sudo anise install app-ai/claude-code-bin
```

On another distribution, follow [its instructions](https://docs.claude.com/en/docs/claude-code/setup).

```console
$> cd ~/pawaanpu-mcp
```

## Run the request

Describe the server in a file, so this test doesn't change your configuration:

```console
$> cat > mcp.json <<EOF
{"mcpServers": {"pawaanpu": {"command": "pawaanpu-mcp", "args": ["stdio", "-c", "$PWD/mcp.yml"]}}}
EOF
$> claude -p "$(cat request.txt)" --mcp-config mcp.json --strict-mcp-config \
    --tools "" --allowedTools "mcp__pawaanpu" --no-session-persistence < /dev/null
```

| Option | Effect |
| --- | --- |
| `-p` | Answers one request and ends. |
| `--strict-mcp-config` | Uses only the MCP servers of `mcp.json`. |
| `--tools ""` | Disables the tools of Claude Code, such as Bash and Edit. |
| `--allowedTools "mcp__pawaanpu"` | Allows the Pawaanpu tools without asking you. |

This is a real answer. The words change every time, the output of the commands doesn't:

````text
All five steps ran on `build1`. The build succeeded, but `ls /root` failed because `/root` doesn't exist in the environment where the workspace's commands run.

**1. `make -C src`: exit code 0**
```
make: Entering directory '/workspace/src'
mkdir -p dist
echo "Built by $(id -un) in $(pwd)" > dist/hello.txt
make: Leaving directory '/workspace/src'
```

**2. `ls /root`: exit code 2**
```
ls: cannot access '/root': No such file or directory
```

- **Upload:** `hello:.` was copied to `src`.
- **Download:** `src/dist` was copied to `hello:dist`. The transfer completed with 2 entries and 36 bytes of content; I didn't open the downloaded file.
- **Cleanup:** the workspace `ws-ed02be5541661ba859a8` is destroyed.
````

## Check the result

The build ran on the node, and the file is on your computer. `pawaanpu` is the user inside the isolated workspace:

```console
$> cat hello/dist/hello.txt
Built by pawaanpu in /workspace/src
$> rm -r hello/dist
```

The `ls` of the request failed as expected: the workspace doesn't contain the directory of root.

## Let Claude create and destroy its machine

Claude can also create a virtual machine for the request, work in it and destroy it. Follow [Create virtual machines on request](../vm-flavors.md) up to step 9: its `mcp.yml` contains the host in place of a node, and its `request.txt` asks for a new machine.

{{< sequence "One request, one machine" >}}
actors:
  - {id: ai, title: Claude Code, detail: request.txt}
  - {id: mcp, title: pawaanpu-mcp, detail: Certificate assistant}
  - {id: h, title: pawaanpu-hostd, detail: Flavor small}
  - {id: v, title: New machine, detail: Only for assistant}
steps:
  - {from: ai, to: mcp, text: vm_create}
  - {from: mcp, to: h, text: Create small}
  - {from: h, to: v, text: QEMU}
  - {from: h, to: ai, text: "runtime_id, after about 4 s", reply: true}
  - {from: ai, to: mcp, text: "workspace_create, exec_start…"}
  - {from: mcp, to: v, text: "Commands, through the host"}
  - {from: ai, to: mcp, text: vm_destroy}
  - {from: mcp, to: h, text: Destroy}
{{< /sequence >}}

To see each tool that Claude uses, ask for the events in JSON:

```console
$> cd ~/pawaanpu-flavors
$> claude -p "$(cat request.txt)" --mcp-config mcp.json --strict-mcp-config \
    --tools "" --allowedTools "mcp__pawaanpu" --no-session-persistence \
    --verbose --output-format stream-json < /dev/null > claude.json
$> cat > calls.jq <<'EOF'
select(.type == "assistant") | .message.content[] | select(.type == "tool_use") | "\(.name | sub("mcp__pawaanpu__"; ""))  \(.input | tojson)"
EOF
$> jq -r -f calls.jq claude.json
vm_flavors  {}
vm_list  {}
vm_create  {"flavor":"small","ttl_minutes":10}
workspace_create  {"runtime_id":"small-c5860af4"}
archive_upload  {"runtime_id":"small-c5860af4","workspace_id":"ws-fc00e5bc0ae31e26a75c","source":"hello:.","destination":"src"}
transfer_status  {"runtime_id":"small-c5860af4","transfer_id":"trf-94a1b0dbc5bfba2f9d2c"}
exec_start  {"runtime_id":"small-c5860af4","workspace_id":"ws-fc00e5bc0ae31e26a75c","command":["sh","src/build.sh"]}
exec_wait  {"runtime_id":"small-c5860af4","execution_id":"exe-f13d2d79a0d5c07288f8","timeout_seconds":60}
exec_logs  {"runtime_id":"small-c5860af4","execution_id":"exe-f13d2d79a0d5c07288f8","offset":0}
vm_destroy  {"runtime_id":"small-c5860af4"}
vm_list  {}
```

Claude read the flavors, chose the only one available and used the `runtime_id` of the new machine for the other tools. At the end it checked that no machine remained. This is the beginning of its answer:

````text
The build succeeded, and the machine is destroyed: `vm_list` now returns 0 machines.

- **Machine id:** `small-c5860af4` (flavor `small`, the only one available: 1 CPU, 512 MiB, Alpine, no network)
- **Exit code:** `0`
- **Output of `sh src/build.sh`:**
  ```
  Built by mottainai-pawaanpu on mottainai-small-c5860af4
  ```
````

The log of the host confirms it:

```console
$> grep '"msg":"vm' hostd.log | tail -n 2
{"time":"2026-12-30T00:21:17.288764354Z","level":"INFO","msg":"vm ready","guest":"small-c5860af4","flavor":"small","owner":"assistant","endpoint":"vsock","duration_ms":3926}
{"time":"2026-12-30T00:21:26.907428355Z","level":"INFO","msg":"vm removed","guest":"small-c5860af4","owner":"assistant","reason":"destroyed by assistant","age":"14s"}
```

If Claude stops halfway, the machine is destroyed when it expires, here after 10 minutes.

## Use it every day

Register the server, then start `claude` in this directory. Claude Code asks before it uses each tool:

```console
$> claude mcp add pawaanpu -- pawaanpu-mcp stdio -c $PWD/mcp.yml
$> claude mcp list
pawaanpu: pawaanpu-mcp stdio -c /home/alice/pawaanpu-mcp/mcp.yml - ✔ Connected
```

Add `--scope user` to `claude mcp add` to use it in every directory. To remove it, run `claude mcp remove pawaanpu`.
