---
title: "Namespaces"
---

A namespace publishes files under a stable reference inside a project. Open **Namespaces** in the sidebar or follow a namespace from the project's **Resources** tab. Create it inside the project, then open its details to list files, manage access and configure aliases. Available actions depend on your permissions.

| Reference | Meaning in project context |
| --- | --- |
| `releases` | Project namespace in the current project. |
| `~/releases` | Current owner's namespace in the project. |
| `~alex/releases` | Alex's namespace in the project. |
| `acme/web/releases` | Fully qualified project namespace. |
| `acme/web/~alex/releases` | Fully qualified user namespace. |

The default scope is `user`. Administrators of a project and organization managers can create `project` namespaces. Namespace IDs also work as references. Use `--org` and `--project` for relative CLI references.

```console
$> mottainai-cli namespace --org acme --project web create releases --scope project
$> mottainai-cli namespace --org acme --project web upload releases ./out /packages
$> mottainai-cli namespace --org acme --project web download releases ./mirror
```

## Choose a storage backend

When creating a namespace, use **Storage backend** to select a backend enabled for the organization. Leaving the field at **Organization default** uses the organization's configured default. An S3 backend can offer **Shared backend storage**, **Managed bucket** or **Configured external bucket**. For a public namespace with a supported dedicated bucket, an organization manager can enable **Redirect downloads directly to the public S3 bucket**. See [Dedicated S3 buckets](../setup/file-storage.md#dedicated-s3-buckets) for setup and bucket lifecycle.

```console
$> mottainai-cli namespace --org acme --project web create site --scope project --visibility public \
  --backend releases --s3-bucket-mode external --s3-bucket site --s3-public-direct
```

This example uses the backend `releases` and the configured external bucket alias `site`. Open **Namespace storage** to inspect the backend, file access and any bucket settings. Namespace administrators can also see `local_path` for a directory backend.

## Migrate a namespace

An organization manager or superadmin can move a namespace that uses shared backend storage. Open **Namespace storage → Migrate backend**, then select a destination. The server copies the files in the background. Downloads continue from the source during migration and writes are blocked. After the copy succeeds the namespace switches to the destination and its normal write policy resumes.

```console
$> mottainai-cli namespace --org acme --project web migrate releases default
$> mottainai-cli namespace --org acme --project web show releases
```

Select **Delete source files after migration** or pass `--delete-source` to remove the source copy after the switch, following a short delay for other server instances. A failed migration keeps the namespace read-only. Select **Retry migration** to copy again, or **Cancel migration** to clean up the partial destination and resume using the source. Reserve `--cancel --force` for a migration still marked running after an interruption.

## Publish or synchronize files

**Tag** replaces the destination with a task's artefacts, **append** copies files without removing unrelated files, and **sync** copies from another namespace, with optional deletion. **Clone** synchronizes and removes destination entries missing from the source. These operations compare file metadata or checksums and copy changed files server-side. The API reports copied, deleted, unchanged and skipped files.

```console
$> mottainai-cli namespace --org acme --project web sync releases ~/staging --delete --dry-run
```

## Archives and symbolic links

Open the namespace's **Files** panel to **Download archive** or **Export with filters**. Choose a compression format, enter one path regex per line and optionally supply a [tar-formers spec](transfers.md). With write access, use **Import archive** to upload a tar archive, optionally into a destination folder and with a transfer spec.

Use **Create symbolic link** to publish an alias within the namespace, for example `latest.tar.gz` pointing to `builds/v2.0.tar.gz`. The target must be relative to the link and resolve inside the namespace. Tag, append, sync, clone and archives preserve links. Downloads redirect to the target URL, where the server checks access again. See [storage backend behavior](../setup/file-storage.md#symbolic-links).

## Access, aliases and cache

Private namespaces require read access for listing and download. A public namespace allows anonymous file downloads. Write access allows uploading, removing files and publishing when the namespace is writable. Admin access allows editing namespace options, ACLs and aliases.

Set **Read-only namespace** in the namespace settings, or run `mottainai-cli namespace --org acme --project web update releases --read-only`, to block uploads, file removal, publication, sync or clone into the namespace, and deletion of the namespace. Reads continue.

Canonical file URLs use `/namespace/<namespace-path>/<file>`. On the namespace detail page, use **Aliases → Add alias** to publish an alternate URL at `/direct/<alias>/<file>`. Aliases are unique across the installation and inherit the namespace's permissions and cache settings. The sidebar **Namespaces → Aliases** tab lists aliases you can access.

Set **Cache TTL (seconds)** for downloads served by Mottainai. The server supports per-path cache rules, conditional requests with ETags and byte ranges. Public downloads can be cached by a CDN. Private downloads use private caching. A TTL of zero requires revalidation. For direct S3 downloads, configure caching on the S3 origin or CDN.

If quotas are enabled, readers can see usage and limits on the namespace detail page. Organization managers can change the namespace limit. See [quota setup](../setup/file-storage.md#quotas) and [CDN cache rules](../setup/file-storage.md#publish-behind-a-cdn).

## How the agent handles namespaces

A task can read namespaces with `namespace` and publish to one with `tag_namespace`. The agent downloads the input into the artefact directory, the same one that it uploads at the end. The server then publishes the artefacts.

{{< sequence "Input and output of a task" >}}
actors:
  - {id: n, title: Input namespace, detail: namespace}
  - {id: a, title: Agent, detail: Artefact directory}
  - {id: t, title: Task, detail: artefact_path}
  - {id: s, title: Server, detail: Task artefacts}
  - {id: o, title: Output namespace, detail: tag_namespace}
steps:
  - {from: n, to: a, text: Download}
  - {from: a, to: t, text: Mount or copy}
  - {from: t, to: a, text: Result}
  - {from: a, to: s, text: Upload}
  - {from: s, to: o, text: Only on success}
{{< /sequence >}}

These rules apply to every task type that runs a script:

- **Input files are uploaded again:** what you download from a namespace is also in the result of the task, unless the script deletes it or `artefact_push_filters` excludes it. With `tag_namespace`, it's published too.
- **More than one source:** the files of `root_task` arrive first, then those of the namespaces in order. The last one wins for the same path. With `namespace_merged: "false"`, each source has its own subdirectory, named with the **ID** of the task or namespace.
- **Selection:** `namespace_filters` or `tarstream_input_spec` choose the input files. See [File transfers](transfers.md).
- **Failed tasks:** the artefacts are uploaded, unless `disable_push_on_failure` is set, but not published. A task that is stopped or reaches its timeout uploads nothing.
- **Successful tasks without artefacts:** the default `publish_mode: tag` makes the namespace match the result, so it **removes all the files** of the namespace. Use `append` if a task might produce nothing.
- **Encryption:** the files are protected by HTTPS, without the per-task key used for [storage](storage.md#how-the-agent-handles-storage).
- **Path:** scripts should use `$MOTTAINAI_ARTEFACT_PATH`, which works for every task type.

This task publishes only the files in `dist/`, not its input:

```yaml
name: Build from published sources
project_id: acme/web
type: docker
image: alpine:3.21
namespace: sources
tag_namespace: releases
artefact_push_filters:
  - /dist/
script:
  - mkdir -p "$MOTTAINAI_ARTEFACT_PATH/dist"
  - tar -czf "$MOTTAINAI_ARTEFACT_PATH/dist/web.tar.gz" -C "$MOTTAINAI_ARTEFACT_PATH" src
```

| Task type | Input | Result |
| --- | --- | --- |
| `docker` | Mounted directory | Already on the agent |
| `lxd`, `incus`, `lxd-vm`, `incus-vm` | Copied into the instance | Copied back from the instance |
| `ssh` | Copied over SFTP | Copied back over SFTP |
| `pawaanpu`, `pawaanpu-vm` | Copied into the workspace | Copied back from the workspace |
| `opentofu`, `lxd-compose`, `ssh-compose`, `gitlab`, `argo` | Not supported | No artefacts |

### Namespaces in Docker tasks

The agent mounts its artefact directory in the container at `artefact_path`. The script works directly on the downloaded files, and the result needs no copy before the upload. A `cache_image` doesn't include these files.

### Namespaces in LXD and Incus tasks {#namespaces-lxd-incus}

The agent copies the files into the container or virtual machine. At the end it empties its own directory and copies back the whole artefact directory of the instance. Large inputs are therefore copied twice, once in each direction: delete those you don't need at the end of the script. With `cache_image`, the artefact directory is deleted from the instance before the image is saved.

### Namespaces in SSH tasks

The agent copies the files to the task directory on the remote and copies the artefact directory back at the end. Then it removes the task directory, unless `agent.ssh_keep_workdir` is `true`. Keep `artefact_path` relative: the agent doesn't remove a directory outside the task directory.

### Namespaces in Pawaanpu tasks

The agent uploads the files into the workspace and downloads the artefact directory at the end, before it removes the workspace or the virtual machine. If the script deleted the directory, the task continues with a warning and no artefacts. Symbolic links that point outside the artefact directory are skipped.

An absolute `artefact_path` is taken relative to the workspace.

### Namespaces in repository workflows

The `opentofu`, `lxd-compose`, `ssh-compose`, `gitlab` and `argo` types ignore `namespace` and `root_task`, and don't upload artefacts. Their results appear in the [repository](repositories.md). Don't set `tag_namespace`: with the default `tag` mode, a successful run would empty the namespace.
