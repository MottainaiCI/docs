---
title: "Use Pi with Pawaanpu"
linkTitle: "Pi"
---

Start from [Prepare the node](_index.md): you need `mcp.yml` and `request.txt`, and the daemon must be running.

Install Pi. On Macaroni OS:

```console
$> sudo anise install app-ai/pi
```

On another distribution, follow [its instructions](https://pi.dev).

```console
$> cd ~/pawaanpu-mcp
```

## Connect the server

Pi supports MCP without extensions. Describe the server in the project:

```console
$> mkdir -p .pi
$> cat > .pi/mcp.json <<EOF
{
  "mcpServers": {
    "pawaanpu": {
      "command": "pawaanpu-mcp",
      "args": ["stdio", "-c", "$PWD/mcp.yml"],
      "exposure": "direct"
    }
  }
}
EOF
```

With `exposure: direct`, the model sees the Pawaanpu tools like those of Pi. By default, it reaches them by writing small scripts, which is harder for a small model.

## Run the request

Choose a model from `pi --list-models`. If the list is empty, start `pi` and use `/login`. For a model on your computer, first follow [Use a local model with Ollama](ollama.md).

```console
$> pi -p --approve --no-session --no-builtin-tools \
    --model <provider/model> "$(cat request.txt)" < /dev/null
```

| Option | Effect |
| --- | --- |
| `-p` | Answers one request and ends. |
| `--approve` | Trusts the files of this project, here `.pi/mcp.json`. |
| `--no-builtin-tools` | Disables the tools of Pi, such as `bash` and `edit`. MCP tools stay. |

## Use it every day

Register the server for every directory, then start `pi`. Inside Pi, `/mcp` shows the connection and the tools:

```console
$> pi mcp add pawaanpu -- pawaanpu-mcp stdio -c $PWD/mcp.yml
$> pi mcp list
pawaanpu: connected, 28 tools (codemode, global)
```

To remove it, run `pi mcp remove pawaanpu`.
