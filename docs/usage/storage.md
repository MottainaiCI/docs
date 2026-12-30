---
title: "Storage"
---

Storage provides reusable files to tasks. Open **Storage** in the sidebar to create or open a resource. In a task, enter the storage reference under **Resources** or set `storage` in YAML. The agent downloads the selected files into `storage/` by default, configurable via `storage_path`.

| Scope | Reference in the current project | Use |
| --- | --- | --- |
| Organization | `_org/cache` | Shared across projects or restricted to selected projects. |
| Project | `cache` | Owned by the project, with optional access for more projects in the organization. |
| User in a project | `~/cache` or `~alex/cache` | Owned by a user inside the project. |
| Personal | `~~/cache` | Owned by a user independently of a project. |

You can also reference storage by ID or full path. The console lists storage you can access and shows its files. Use the resource's settings and ACLs to manage access. User and personal storage defaults to `owner_tasks_only`. When the ACL contains agent-token grants, downloads by agents are restricted to those tokens. Task access is evaluated using both the project and run owner.

```console
$> mottainai-cli storage --org acme --project web create cache --scope project
$> mottainai-cli storage --org acme --project web upload cache ./dataset /
$> mottainai-cli storage --org acme --project web download cache ./copy
```

Storage is downloaded via a task-bound ticket and encrypted end to end between the server and agent using a per-task session key. Transfers for task storage use one request per file. See [File storage, quotas and CDN](../setup/file-storage.md) for storage backend configuration.

With write access, use **Files → Create symbolic link** to link to a relative target inside the same storage. Links work in the console and in CLI downloads, but [tasks don't receive them](#symbolic-links-in-tasks). See [symbolic links](../setup/file-storage.md#symbolic-links) for download and backend behavior.

## How the agent handles storage

The agent copies the storage from the server for each task. It never writes changes back.

{{< modules "From the server to the task" >}}
columns: 4
nodes:
  - {id: s, title: Server, detail: [Storage files], at: [1, 1]}
  - {id: e, title: storage.enc, detail: [Encrypted, on the agent], at: [2, 1]}
  - {id: p, title: storage, detail: [Decrypted just, before use], at: [3, 1], main: true}
  - {id: t, title: Task, detail: [storage_path], at: [4, 1]}
zones:
  - {title: "Agent: build_path/<task-id>/temp", at: [2, 1, 3, 1]}
edges:
  - {from: s, to: e}
  - {from: e, to: p}
  - {from: p, to: t}
{{< /modules >}}

These rules apply to every task type that runs a script:

- **Encryption:** the agent agrees on a key with the server for the task. If it can't, the task fails. The key and the encrypted copy are removed as soon as the files are decrypted.
- **More than one storage:** all the files go into the same directory. If two storages contain the same path, the last one in the list wins.
- **No filters:** `namespace_filters` and transfer specs don't apply to storage. The agent downloads every file, one at a time.
- **No cache:** the files are downloaded again for each task.
- **Path:** scripts should use `$MOTTAINAI_STORAGE_PATH`, which works for every task type.

The task types differ in how the files reach the task and in where a readable copy remains while it runs:

| Task type | How the files arrive | Readable copy on the agent during the task | Removed at the end |
| --- | --- | --- | --- |
| `docker` | Mounted directory | Yes | With the task directory |
| `lxd`, `incus`, `lxd-vm`, `incus-vm` | Copied into the instance | No | With the instance |
| `ssh` | Copied over SFTP | No | With the remote task directory |
| `pawaanpu` | Copied into the workspace | No | With the workspace |
| `pawaanpu-vm` | Copied into the workspace | No | With the virtual machine |
| `opentofu`, `lxd-compose`, `ssh-compose`, `gitlab`, `argo` | Not supported | – | – |

### Symbolic links in tasks

Tasks receive only the regular files of a storage: symbolic links aren't supported. If a script needs one, create it with a command:

```yaml
storage: cache
script:
  - ln -s v2.0.tar.gz "$MOTTAINAI_STORAGE_PATH/latest.tar.gz"
  - tar -xzf "$MOTTAINAI_STORAGE_PATH/latest.tar.gz"
```

The link exists only for that task. If you need links that remain, use a [namespace](namespace.md#archives-and-symbolic-links).

### Storage in Docker tasks

The agent decrypts the files in its own task directory and mounts it in the container at `storage_path`. There is no second copy, so this is the fastest type for large storages. The files stay readable on the disk of the agent until the task ends.

The mount is writable, but changes are lost at the end. A `cache_image` doesn't include the storage.

### Storage in LXD and Incus tasks {#storage-lxd-incus}

The agent creates the instance, decrypts the files, copies them in and deletes its readable copy. Containers and virtual machines work the same way. The time of the copy is added to each task.

With `cache_image`, the agent deletes the storage and artefact directories from the instance before it saves the image. Files that your script copied elsewhere remain in the image: don't copy confidential data out of `$MOTTAINAI_STORAGE_PATH`.

### Storage in SSH tasks

The agent copies the files to the task directory on the remote, which only the remote user can open. At the end it removes that directory, unless `agent.ssh_keep_workdir` is `true`.

Keep `storage_path` relative. With an absolute path the files go outside the task directory, and the agent **doesn't remove them**.

### Storage in Pawaanpu tasks

The agent uploads the files into the workspace of the task over TLS, then deletes its readable copy.

- **`pawaanpu`:** the workspace is removed at the end. With `agent.pawaanpu_keep_workspace: true` it remains on the runtime, **including the decrypted storage**.
- **`pawaanpu-vm`:** the files disappear with the virtual machine. The image never contains them.

The runtime chooses the path of the workspace, so an absolute `storage_path` is taken relative to it. See [Pawaanpu runtimes](../setup/agents/pawaanpu.md).

### Storage in repository workflows

The `opentofu`, `lxd-compose`, `ssh-compose`, `gitlab` and `argo` types ignore the `storage` field. Keep the files in the repository, or use [secrets](secrets.md) for confidential values.

### Save the changes of a task

To keep a cache or a dataset updated by a task, publish the files as artefacts with [`tag_namespace`](namespace.md#how-the-agent-handles-namespaces) and use that namespace as the input of the next task. You can also upload them again with `mottainai-cli storage upload`.
