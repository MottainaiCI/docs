---
title: "Artefacts"
---

A task can produce files in its artefact directory. In the console, open the task and look under **Artefacts** to download a file or a compressed archive.

```yaml
name: Package release
project_id: acme/web
type: docker
image: alpine:3.21
artefact_path: out
tag_namespace: releases
publish_mode: append
script:
  - mkdir -p out
  - echo hello > out/hello.txt
```

Here, `out/` replaces the default `artefacts/` directory. Create the `releases` namespace in the project before running the task. Publishing on success requires write access to that namespace. `append` preserves destination files that are absent from this run. The default `tag` makes the destination match the task output.

Use `namespace` to download published files or `root_task` to download artefacts from a previous task directly. Both are available in the task editor's **Resources** step. Downloads require access to the namespace or source task. Use [File transfers](transfers.md) to select or rename the files.

```console
$> mottainai-cli task download TASK_ID ./out
$> mottainai-cli namespace --org acme --project web tag releases TASK_ID
$> mottainai-cli namespace --org acme --project web append releases TASK_ID
```

Task files are served under `/artefact/<org>/<project>/users/<owner>/<task-id>/`. The build log is stored under the same key as `build_<task-id>.log` in the server's artefact directory, including when S3 holds the uploaded artefacts.
