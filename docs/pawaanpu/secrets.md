---
title: "Secrets"
---

Use secrets for the credentials that a command needs, such as a registry token or a deploy key. The node keeps the value in memory, gives it only to the commands that request it, and deletes it when it expires.

Don't pass credentials with `--env`, in the arguments or in uploaded files: they can end up in a process list, in the workspace or in the artefacts.

## How a secret travels

{{< sequence "From your file to the command" >}}
actors:
  - {id: client, title: Client, detail: pawaanpuctl or SDK}
  - {id: daemon, title: Daemon, detail: Value in memory}
  - {id: tmpfs, title: Files in memory, detail: One directory per run}
  - {id: cmd, title: Command, detail: Process on the node}
steps:
  - {section: Store}
  - {from: client, to: daemon, text: "Name, value, duration"}
  - {from: daemon, to: client, text: ID of the secret, reply: true}
  - {section: Use}
  - {from: client, to: daemon, text: Run with this ID}
  - {from: daemon, to: tmpfs, text: Write the file}
  - {from: daemon, to: cmd, text: Start it with the variable}
  - {from: cmd, to: tmpfs, text: Read the file}
  - {section: End}
  - {from: cmd, to: daemon, text: The command ends, reply: true}
  - {from: daemon, to: tmpfs, text: Delete the directory}
  - {from: client, to: daemon, text: Revoke the secret}
{{< /sequence >}}

- **In transit**, the value uses the control plane. TCP and vsock protect it with mutual TLS, and Unix sockets stay on the machine.
- **On the node**, the value is in the memory of the daemon. Files are on a tmpfs, never in the workspace. If the node has no tmpfs, the daemon doesn't start.
- **In the answers**, clients see only the ID, name, state and expiration. No operation returns the value, and the audit log doesn't contain it.

## Give a secret to a command

Each option reads the value from a local file:

```console
$> pawaanpuctl run --secret-env DEPLOY_TOKEN=./token --secret-file id_ed25519=./key $ws -- \
    sh -c 'echo ${#DEPLOY_TOKEN} characters; ls -l $PAWAANPU_SECRETS_DIR'
6 characters
total 4
-r-------- 1 mottainai-pawaanpu mottainai-pawaanpu 11 Dec 29 21:15 id_ed25519
```

| | `--secret-env NAME=<file>` | `--secret-file name=<file>` |
| --- | --- | --- |
| The command finds it in | The variable `NAME` | The file `$PAWAANPU_SECRETS_DIR/name` |
| Child processes | Inherit it | Read the file if they need it |
| When you revoke it | A running process keeps it | The file disappears at once |
| Suitable for | Tools that accept only a variable | Keys, and everything else that can read a file |

The value is the exact content of the file, including a final newline. A variable can't contain a NUL byte.

## How long it lasts

`pawaanpuctl run` revokes its secrets when the command ends. With `-d`, or if you leave the command running, they remain until they expire, by default after 30 minutes.

{{< flow "The states of a secret" >}}
- title: Active
  detail: Commands of its owner can use it.
- title: Revoked or expired
  detail: The value and its files are deleted. New commands can't use it.
- title: Forgotten
  detail: The entry disappears when the node needs space or restarts.
{{< /flow >}}

Expiration doesn't wait for the command. If a secret expires or is revoked while the command runs, its file disappears:

```console
$> id=$(pawaanpuctl run -d --secret-file id_ed25519=./key $ws -- \
    sh -c 'cat $PAWAANPU_SECRETS_DIR/id_ed25519; sleep 3; cat $PAWAANPU_SECRETS_DIR/id_ed25519')
$> pawaanpuctl secret revoke sec-35bb90a9a3e17e24135c
$> pawaanpuctl logs $id
key-contentcat: /run/mottainai-pawaanpu/mottainai-pawaanpu-secrets-195f08f0d16e/exe-6a438a5506e434ac0b65/id_ed25519: No such file or directory
```

If a long build reads a file near its end, increase `default_ttl` on the node. The limits are in `/etc/mottainai-pawaanpu/config.yml`:

```yaml
secrets:
  default_ttl: 30m    # When the client doesn't set a duration
  max_ttl: 0          # The longest duration that a client can ask, 0: no limit
  max_size: 1MiB      # Of each value
  max_secrets: 256    # On the whole node
```

These are the default values. With `max_ttl: 1h`, a request for two hours is refused, not shortened. If you use the Mottainai agent, leave room for its tasks: it asks for a little more than their timeout, or 24 hours without one.

A restart of the daemon deletes every secret and ends the commands.

## Store it once, use it many times

With the [REST gateway](gateway.md), the [SDK](sdk.md) or the [MCP server](mcp.md), store the secret first and pass its ID to each command:

```console
$> pawaanpuctl secret inject registry ./token --ttl 1h
sec-e9cce1daad3271ecdf99
$> pawaanpuctl secret list
ID                        NAME      STATE   WORKSPACE  EXPIRES
sec-e9cce1daad3271ecdf99  registry  active             2026-12-29 22:15:28
```

A secret belongs to the identity that stored it, so use the same certificate or token for both steps. `pawaanpuctl run` accepts only local files, not IDs.

Through the gateway, `value` is the Base64 of the secret and `ttl` is in seconds. This example uses the variables of [Run commands over HTTPS](getting-started/https-token.md):

```console
$> sec=$(jq -n --rawfile v ./token '{name: "registry", value: ($v | @base64), ttl: "3600s"}' |
  curl -sf -X POST -H @ci.header -H 'Content-Type: application/json' -d @- $api/secrets | jq -r .id)
$> jq -n --arg ws "$ws" --arg sec "$sec" \
  '{workspace_id: $ws, command: ["./deploy.sh"], secrets: [{secret_id: $sec, env: "DEPLOY_TOKEN"}]}' |
  curl -sf -X POST -H @ci.header -H 'Content-Type: application/json' -d @- $api/executions
```

For an AI client, store the secret yourself with the certificate of the client. The AI client then sees the ID and passes it to `exec_start`, but doesn't receive the value from the tools.

## Bind a secret to a workspace

A secret normally belongs only to its owner: it works in all their workspaces and remains when they are removed. With `--workspace` it belongs also to one workspace:

```console
$> pawaanpuctl secret inject registry ./token --workspace $ws --ttl 1h
```

| | Without `--workspace` | With `--workspace` |
| --- | --- | --- |
| Commands that can use it | In all your workspaces | Only in that workspace |
| When the workspace is removed | It remains, until it expires | It's deleted at once |
| Name | You can repeat it | Unique among your active secrets of the workspace |
| New value | Store another secret, with another ID | `--replace`, with the same ID |

You can't move it to another workspace: store it again there.

### Replace its value

When a credential changes, load the new one with the same name:

```console
$> pawaanpuctl secret inject registry ./new-token --workspace $ws --ttl 1h --replace
```

The ID doesn't change, so a CI job or an AI client that already has it continues to work. The expiration starts again from now.

- **Commands that read the file** find the new value at the next read. They never see a file that is missing or incomplete.
- **Commands that have it in a variable** keep the old value until they end. `pawaanpuctl` lists them, and the API returns them in `outdated_execution_ids`. Start them again if they need the new one.
- **Without `--replace`**, a name that is already active is an error, so you don't overwrite a secret by mistake.
- **If the secret is expired or revoked**, or the daemon was restarted, `--replace` stores a new one, with a new ID.

Through the gateway, add `"workspace_id"` and `"replace": true` to the request. The answer is `200` if the value was replaced, `201` if the secret is new. In the Go SDK, use `ForWorkspace` and `Replacing`.

## Who can use them

Other clients can't see your secrets. A [policy](access.md#policies) decides what each client can do with its own:

| Permission | Allows |
| --- | --- |
| `secrets.inject` | Store a secret |
| `secrets.attach` | Give it to a command. Starting the command also requires `execution.start`. |
| `secrets.read` | See ID, name, state and expiration |
| `secrets.revoke` | Delete it before it expires |

A policy that lists its permissions must include these. For example, add `secrets.*` to the `build` policy of the guides. An identity in `access.admins` can also use and revoke the secrets of the others in its namespace.

## Secrets of Mottainai CI

For tasks, store the secrets in [Mottainai](../usage/secrets.md). The agent delivers them to the node:

{{< sequence "A secret of a task" >}}
actors:
  - {id: srv, title: Mottainai Server, detail: Database and permissions}
  - {id: agent, title: Mottainai agent, detail: Assigned to the task}
  - {id: node, title: Node, detail: mottainai-pawaanpu}
steps:
  - {from: srv, to: srv, text: Check that the task can use it}
  - {from: srv, to: agent, text: Value sealed for this task}
  - {from: agent, to: node, text: Store it for this task}
  - {from: agent, to: node, text: "Run with the variable or file"}
  - {from: node, to: agent, text: Output, reply: true}
  - {from: agent, to: srv, text: Output with the values masked}
  - {from: agent, to: node, text: Revoke it}
{{< /sequence >}}

- The secrets last a little longer than the timeout of the task, or 24 hours if it has none.
- The agent revokes them at the end, including when the task fails.
- In scripts, use `$MOTTAINAI_SECRETS_DIR` for files, as in the other executors.

The server stores the values in its database without encrypting them. Protect the database and its backups.

## Limits

- **A command can print or send its secrets.** Pawaanpu stores the output as it is. Only the Mottainai agent masks it, and not in every case. Use short-lived credentials with few permissions.
- **Without isolation, commands share a user.** A process of another client can read the variables and files of a running command. On a shared node, assign an [isolation profile](isolation.md): each workspace then has its own user, and its commands see only their secrets, read-only in `/run/secrets`.
- **Root on the node can read everything**, as on any machine.
- **Memory can reach the disk through swap.** This applies to the daemon, the commands and the tmpfs. On sensitive nodes, disable or encrypt the swap.
- **Revoking doesn't change the credential.** If a command may have exposed it, replace it where it was issued.
