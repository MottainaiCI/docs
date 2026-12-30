---
title: "File transfers"
---

Under **Tasks → New task → Transfers**, configure input downloads and output uploads independently. The same transfer fields can be saved in plans and pipeline task definitions.

| Direction | Source or destination | Choose one option |
| --- | --- | --- |
| Input | Downloads from namespaces and root tasks. | `namespace_filters` or `tarstream_input_spec`. |
| Output | Uploads of the task's artefacts. | `artefact_push_filters` or `tarstream_output_spec`. |

A tar-stream spec can select path prefixes, ignore files and regex matches, and rename files or trees. For input exports, it can also specify the directories and files to include under `writer`. Paths for matching and renaming are relative to the resource and begin with `/`. Filters apply before renames.

```yaml
tarstream_input_spec:
  match_prefix: [/amd64/]
  rename_paths:
    - {source: /amd64/, dest: /packages/}
tarstream_output_spec:
  ignore_regexes: ['\.log$', '^/tmp/']
```

## Transfer archives from the CLI or API

The [namespace console](namespace.md#archives-and-symbolic-links) also supports full or filtered exports and archive imports.

```console
$> mottainai-cli namespace --org acme --project web download releases ./out --tar --compression zstd
$> mottainai-cli namespace --org acme --project web upload releases ./out /packages --tar --compression gz
```

Pass `--spec export.yaml` or `--spec publish.yaml` to apply a tar-formers spec. It implies `--tar`. Supported compression values are `none`, `gz`, `zstd`, `xz` and `bz2`.

The server exposes `/api/v1/namespaces/:id/archive` and `/api/v1/tasks/:id/artefacts/archive`. `GET` streams an archive. `POST` to the corresponding `/archive/export` applies a JSON or YAML export spec. For uploads, send a tar body or multipart form with `spec` before `archive`. Storage quotas apply to archive writes.

The agent defaults to file-by-file transfer. Set `agent.transfer_mode: tar` and `agent.transfer_compression` to change the default for namespaces and artefacts. Task specs force tar streams in their direction. A tar stream preserves supported relative symbolic links as links and skips entries that would escape the resource tree.
