---
title: "Use a local model with Ollama"
linkTitle: "Ollama (local model)"
---

With Ollama, the model runs on your computer: your request, the project and the output of the commands stay there. Start from [Prepare the node](_index.md): you need `mcp.yml` and `request.txt`, and the daemon must be running.

Ollama runs the model but doesn't connect to MCP servers. An AI client such as Pi, OpenCode, Codex or Claude Code stands in the middle: it asks the model what to do, and uses the Pawaanpu tools.

{{< modules "Who does what with a local model" >}}
columns: 4
zones:
  - {title: Your computer, at: [1, 1, 2, 2]}
  - {title: Node, at: [3, 1, 4, 1]}
nodes:
  - {id: ai, title: AI client, detail: ["Pi, OpenCode,", "Codex, Claude Code"], at: [1, 1], main: true}
  - {id: mcp, title: pawaanpu-mcp, detail: [Certificate assistant], at: [2, 1]}
  - {id: node, title: Daemon, detail: [mottainai-pawaanpu], at: [3, 1]}
  - {id: ws, title: Workspace, detail: [make], at: [4, 1]}
  - {id: llm, title: Ollama, detail: [Chooses the next tool], at: [1, 2]}
edges:
  - {from: ai, to: mcp, text: MCP}
  - {from: mcp, to: node, text: TLS}
  - {from: node, to: ws}
  - {from: ai, to: llm, text: HTTP}
{{< /modules >}}

## 1. Install Ollama and give it enough context

On Macaroni OS:

```console
$> sudo anise install app-ai/ollama
```

On another distribution, [download it](https://ollama.com/download).

The context must hold the request, the description of the tools and the output of the commands. By default Ollama can choose only 4k tokens, too few. Ollama recommends at least 64k for AI clients:

```console
$> OLLAMA_CONTEXT_LENGTH=64000 ollama serve
```

If Ollama already runs as a service, set the same variable in the service and restart it. A larger context needs more memory.

In another terminal, download a model that [can use tools](https://ollama.com/search?c=tools):

```console
$> ollama pull <model>
$> ollama list
```

In the next steps, replace `<model>` with the name that you see in this list.

Use the largest model that fits in the memory of your GPU. A small model can connect and call the tools, and still not finish the work: in our test on a CPU, `granite4:3b` with Pi created the same workspace 32 times in 14 minutes and never started the build. Before a long request, try a short one, such as "create a workspace on build1 with the pawaanpu tools and tell me its id".

## 2. Offer only the tools you need

The description of each tool uses context and time at every request. This copy of `mcp.yml` offers seven tools instead of 28:

```console
$> cd ~/pawaanpu-mcp
$> tools='workspace_create, workspace_destroy, exec_start, exec_wait, exec_logs, archive_upload, archive_fetch'
$> sed "s/^tools: .*/tools: [$tools]/" mcp.yml > mcp-small.yml
$> grep tools mcp-small.yml
tools: [workspace_create, workspace_destroy, exec_start, exec_wait, exec_logs, archive_upload, archive_fetch]
```

In the configuration of your client, replace `mcp.yml` with `mcp-small.yml`.

## 3. Connect your client to the model

Do first the step *Connect the server* or *Use it every day* of its chapter. Then choose the model.

### Pi

Add the model to `~/.pi/agent/models.json`. Ollama ignores the key, but Pi needs one:

```json
{
  "providers": {
    "ollama": {
      "baseUrl": "http://localhost:11434/v1",
      "api": "openai-completions",
      "apiKey": "ollama",
      "models": [{"id": "<model>"}]
    }
  }
}
```

```console
$> pi -p --approve --no-session --no-builtin-tools \
    --model ollama/<model> "$(cat request.txt)" < /dev/null
```

### OpenCode

OpenCode 2 finds a local Ollama and its models by itself:

```console
$> opencode models | grep ollama
ollama/<model>
$> opencode run -m ollama/<model> "$(cat request.txt)" < /dev/null
```

### Codex

Take the command of [its chapter](codex.md#run-the-request) and add these options after `exec`:

```text
--oss --local-provider ollama -m <model>
```

### Claude Code

Ollama also speaks the protocol of Claude Code. Set these variables, then use the command of [its chapter](claude-code.md#run-the-request) with `--model <model>`:

```console
$> export ANTHROPIC_BASE_URL=http://localhost:11434
$> export ANTHROPIC_AUTH_TOKEN=ollama ANTHROPIC_API_KEY=""
```

Close the terminal or remove the variables to go back to the models of Anthropic.

## If something doesn't work

| Symptom | What to do |
| --- | --- |
| The model describes the steps but doesn't run them | Use a larger model, and check that its page on Ollama lists `tools`. |
| The model forgets the request or repeats a call | Stop the client. Increase the context, which `ollama ps` shows in `CONTEXT`, or use a larger model. Then find the workspaces left with `sudo pawaanpuctl workspace list` and remove them with `sudo pawaanpuctl workspace remove`. |
| The first answer takes minutes | `ollama ps` shows in `PROCESSOR` if the model runs on the CPU. Use a smaller model or fewer tools. |
| `model not found` | Run `ollama pull` with the same name, including the part after `:`. |

Whatever the model does, the node applies the same limits: the policy, the isolation and the allowed hosts don't depend on it.
