---
title: "Your first build"
linkTitle: "2. Your first build"
---

Build a project on the node and download what it produces. You need the [node](first-node.md) of the previous guide, its `hello` project and the `PAWAANPU_*` variables.

{{< sequence "A build, step by step" >}}
actors:
  - {id: you, title: Your computer, detail: pawaanpuctl}
  - {id: node, title: Node, detail: mottainai-pawaanpu}
  - {id: ws, title: Workspace, detail: A directory on the node}
steps:
  - {from: you, to: node, text: workspace create}
  - {from: node, to: ws, text: Create it for alice}
  - {from: you, to: ws, text: "upload ./hello"}
  - {from: you, to: node, text: run make}
  - {from: node, to: ws, text: Start the process}
  - {from: node, to: you, text: Output and exit code, reply: true}
  - {from: ws, to: you, text: "fetch dist", reply: true}
  - {from: you, to: node, text: workspace remove}
{{< /sequence >}}

## 1. Create a workspace

A workspace is a directory on the node that belongs to you. Create one, keep its ID in a variable and upload the project to its `src` directory:

```console
$> ws=$(pawaanpuctl workspace create hello)
$> echo $ws
ws-669f5d05eef4ee1d6f64
$> pawaanpuctl upload $ws ./hello src
$> pawaanpuctl workspace files $ws src
MODE  TYPE     UID  GID  SIZE  MODIFIED             PATH
0644  regular  999  999  80    2026-12-29 16:07:26  src/Makefile
```

## 2. Run a command

`run` starts the command in the workspace and shows its output as it arrives. Everything after `--` is the command.

```console
$> pawaanpuctl run $ws -- make -C src
make: Entering directory '/var/lib/mottainai-pawaanpu/workspaces/ws-669f5d05eef4ee1d6f64/data/src'
mkdir -p dist
echo "Built on $(hostname) by $(id -un)" > dist/hello.txt
make: Leaving directory '/var/lib/mottainai-pawaanpu/workspaces/ws-669f5d05eef4ee1d6f64/data/src'
```

`run` exits with the code of the command, so scripts can react to a failure:

```console
$> pawaanpuctl run $ws -- sh -c "exit 3"; echo "Exit code: $?"
Exit code: 3
```

## 3. Collect the result

`fetch` downloads a file or the content of a directory. The text confirms that the command ran on the node.

```console
$> pawaanpuctl fetch $ws src/dist ./dist
$> cat dist/hello.txt
Built on build1 by mottainai-pawaanpu
```

## 4. Leave a command running

Add `-d` to return immediately with the ID of the execution. The command keeps running while the daemon runs.

```console
$> id=$(pawaanpuctl run -d $ws -- sh -c "for i in 1 2 3; do echo step \$i; sleep 1; done")
$> pawaanpuctl ps
ID                        WORKSPACE                NAME  STATE    EXIT  STARTED
exe-d10673840a4df001cbb2  ws-669f5d05eef4ee1d6f64        running  0     2026-12-29 16:07:26
$> pawaanpuctl logs $id
step 1
step 2
step 3
```

| Command | Use it to |
| --- | --- |
| `pawaanpuctl logs $id` | Show the output from the start and follow it until the end |
| `pawaanpuctl wait $id` | Wait for the end and exit with the code of the command |
| `pawaanpuctl cancel $id` | Stop the command and its child processes |
| `pawaanpuctl ps -a` | List finished executions too |

## 5. Pass a secret

Store the value in a local file and give it to a single command. It doesn't appear in the arguments or in the workspace. [Secrets](../secrets.md) explains how the node protects it.

```console
$> pawaanpuctl run --secret-env DEPLOY_TOKEN=./token $ws -- sh -c "echo \${#DEPLOY_TOKEN} characters"
6 characters
```

## 6. Open a shell

Without a workspace, `shell` creates a temporary one and removes it when you exit:

```console
$> pawaanpuctl shell
mottainai-pawaanpu@build1 $ whoami
mottainai-pawaanpu
mottainai-pawaanpu@build1 $ exit
logout
```

The prompt depends on the node and is shortened here. Press `Ctrl-]` to disconnect without closing the shell. The client shows how to return to it:

```console
shell left running, to return: pawaanpuctl attach exe-0a88d16aebf07d76dbbf
workspace not removed: ws-dfbeab82f5708c0834ea
```

## 7. Clean up

List your workspaces and remove the one you created, with all its files:

```console
$> pawaanpuctl workspace list
ID                       NAME   OWNER       ISOLATION  CREATED
ws-669f5d05eef4ee1d6f64  hello  cert:alice  -          2026-12-29 16:07:26
$> pawaanpuctl workspace remove $ws
```

## Next steps

- [Install packages in a workspace](install-packages.md) without changing the node.
- [Give access to other clients](_index.md#choose-who-connects).
- See [all the commands](../cli.md) of `pawaanpuctl`.
