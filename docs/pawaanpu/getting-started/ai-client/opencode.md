---
title: "Use OpenCode with Pawaanpu"
linkTitle: "OpenCode"
---

Start from [Prepare the node](_index.md): you need `mcp.yml` and `request.txt`, and the daemon must be running.

Install OpenCode. On Macaroni OS:

```console
$> sudo anise install app-ai/opencode
```

On another distribution, follow [its instructions](https://opencode.ai/docs/).

```console
$> cd ~/pawaanpu-mcp
```

## Connect the server

OpenCode reads `opencode.json` in the current directory. This one adds the Pawaanpu tools and denies all the others:

```console
$> cat > opencode.json <<EOF
{
  "\$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "pawaanpu": {
        "type": "local",
        "command": ["pawaanpu-mcp", "stdio", "-c", "$PWD/mcp.yml"],
        "codemode": false
      }
    }
  },
  "permissions": [
    {"action": "*", "resource": "*", "effect": "deny"},
    {"action": "pawaanpu_*", "resource": "*", "effect": "allow"}
  ]
}
EOF
$> opencode mcp list
✓ pawaanpu  connected
```

If the list is empty, repeat the command: the first time, OpenCode is still starting its background service.

| Setting | Effect |
| --- | --- |
| `type: local` | OpenCode starts the server itself. |
| `codemode: false` | The model sees the Pawaanpu tools directly, instead of reaching them with small scripts. |
| First rule of `permissions` | Denies the tools of OpenCode, such as the shell and the changes to files. |
| Second rule | Allows the Pawaanpu tools without asking you. The last matching rule wins. OpenCode puts the name of the server before each tool. |

This is the format of OpenCode 2. Version 1 puts the servers directly in `mcp` and uses `permission`: see `opencode --version`.

## Run the request

Choose a model from `opencode models`, in the form `provider/model`. If the list doesn't contain your provider, sign in with `opencode auth login`. For a model on your computer, first follow [Use a local model with Ollama](ollama.md).

```console
$> opencode run -m <provider/model> "$(cat request.txt)" < /dev/null
```

## Use it every day

Start `opencode` in this directory. To have the tools in every directory, put the block `mcp` in `~/.config/opencode/opencode.json`. To ask before each call, replace `allow` with `ask`.

To disconnect the server without removing it, add `"disabled": true` to its block.
