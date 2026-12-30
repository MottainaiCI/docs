---
title: "Use Codex with Pawaanpu"
linkTitle: "Codex"
---

Start from [Prepare the node](_index.md): you need `mcp.yml` and `request.txt`, and the daemon must be running.

Install Codex. On Macaroni OS:

```console
$> sudo anise install app-ai/codex
```

On another distribution, follow [its instructions](https://github.com/openai/codex).

```console
$> cd ~/pawaanpu-mcp
```

## Run the request

Describe the server on the command line, so this test doesn't change your configuration:

```console
$> codex exec --ephemeral --skip-git-repo-check --ignore-user-config \
    --sandbox read-only --disable shell_tool --disable apps \
    -c 'mcp_servers.pawaanpu.command="pawaanpu-mcp"' \
    -c "mcp_servers.pawaanpu.args=[\"stdio\",\"-c\",\"$PWD/mcp.yml\"]" \
    -c 'mcp_servers.pawaanpu.default_tools_approval_mode="approve"' \
    "$(cat request.txt)" < /dev/null
```

| Option | Effect |
| --- | --- |
| `exec` | Answers one request and ends. |
| `--ignore-user-config` | Uses only the MCP server given here. Your sign-in still applies. |
| `--disable shell_tool` | Disables the shell of Codex on your computer. |
| `default_tools_approval_mode` | Allows the Pawaanpu tools without asking you. |

Codex prints every call, so you can compare them with the ones that you made by hand. This is a real answer:

````text
I’ll use Pawaanpu on `build1` for the build and download, then read the directory listing and destroy the workspace.
mcp: pawaanpu/workspace_create started
mcp: pawaanpu/workspace_create (completed)
mcp: pawaanpu/archive_upload started
mcp: pawaanpu/archive_upload (completed)
mcp: pawaanpu/transfer_status started
mcp: pawaanpu/transfer_status (completed)
mcp: pawaanpu/exec_start started
mcp: pawaanpu/exec_start (completed)
mcp: pawaanpu/exec_wait started
mcp: pawaanpu/exec_wait (completed)
mcp: pawaanpu/exec_logs started
mcp: pawaanpu/exec_logs (completed)
mcp: pawaanpu/archive_fetch started
mcp: pawaanpu/archive_fetch (completed)
mcp: pawaanpu/transfer_status started
mcp: pawaanpu/transfer_status (completed)
mcp: pawaanpu/transfer_status started
mcp: pawaanpu/transfer_status (completed)
mcp: pawaanpu/exec_start started
mcp: pawaanpu/exec_start (completed)
mcp: pawaanpu/exec_wait started
mcp: pawaanpu/exec_wait (completed)
mcp: pawaanpu/exec_logs started
mcp: pawaanpu/exec_logs (completed)
mcp: pawaanpu/workspace_destroy started
mcp: pawaanpu/workspace_destroy (completed)
### `make -C src` — Exit code `0`

```text
make: Entering directory '/workspace/src'
mkdir -p dist
echo "Built by $(id -un) in $(pwd)" > dist/hello.txt
make: Leaving directory '/workspace/src'
```

### `ls /root` — Exit code `2`

```text
ls: cannot access '/root': No such file or directory
```

Both transfers completed successfully. The build artifacts were downloaded to `hello:dist`, and the workspace was destroyed.
````

## Check the result

The build ran on the node, and the file is on your computer. `pawaanpu` is the user inside the isolated workspace:

```console
$> cat hello/dist/hello.txt
Built by pawaanpu in /workspace/src
$> rm -r hello/dist
```

The `ls` of the request failed as expected: the workspace doesn't contain the directory of root.

## Use it every day

Register the server, then start `codex`:

```console
$> codex mcp add pawaanpu -- pawaanpu-mcp stdio -c $PWD/mcp.yml
$> codex mcp list
Name      Command       Args                                              Env  Cwd  Status   Auth
pawaanpu  pawaanpu-mcp  stdio -c /home/alice/pawaanpu-mcp/mcp.yml         -    -    enabled  Unsupported
```

`Unsupported` in the column `Auth` is normal: a local server has no sign-in of its own. The command writes this block in `~/.codex/config.toml`:

```toml
[mcp_servers.pawaanpu]
command = "pawaanpu-mcp"
args = ["stdio", "-c", "/home/alice/pawaanpu-mcp/mcp.yml"]
```

To remove it, run `codex mcp remove pawaanpu`.
