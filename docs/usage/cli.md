---
title: "CLI and TUI"
---

Use `mottainai-cli` from the server build. Point it at the server base URL, including any application prefix. Create a token from **API tokens** in the [console](accounts.md#user-api-tokens).

```console
$> mottainai-cli profile create work https://ci.example.org "$MCI_TOKEN"
$> mottainai-cli -p work project tasks acme web
```

For a single invocation, use `--master` (`-m`) and `--apikey` (`-k`).

## Profiles

A profile saves the URL of a server and your API key under a name. Create one for each server or account:

```console
$> mottainai-cli profile create work https://ci.example.org "$MCI_TOKEN"
$> mottainai-cli profile create lab http://lab.example.org:9090 "$LAB_TOKEN"
$> mottainai-cli -p work task list
$> mottainai-cli profile remove lab
```

To use the same profile for the whole terminal session, run `export MOTTAINAI_CLI_PROFILE=work`. In the TUI, `:ctx` changes profile.

- **Names.** Uppercase and lowercase letters are the same: `-p Work` and `-p work` select the same profile. The file and `profile list` show the names in lowercase.
- **Precedence.** `--master` and `--apikey` override the profile. If the profile doesn't exist, the command stops with an error and doesn't contact any server:

```console
$> mottainai-cli -p nope task list
ERROR: profile nope not found: see mottainai-cli profile list
```

- **File.** The profiles are in `~/.config/mottainai/mcli-profiles.yml`. A file `.mottainai/mcli-profiles.yml` in the current directory is used instead, if it exists.
- **API key.** The file contains the key in plain text, and `profile list` prints it. Only you can read the file. Earlier versions created it readable by everyone: `profile create` and `profile remove` correct it, or run this command:

```console
$> chmod 600 ~/.config/mottainai/mcli-profiles.yml
```

`pawaanpuctl` has its own [connection profiles](../pawaanpu/profiles.md).

## Common operations

| Area | Command examples |
| --- | --- |
| Tasks | `task create --project acme/web --yaml task.yaml`, `task log TASK_ID`, `task download TASK_ID ./out` |
| Pipelines and plans | `pipeline create --project acme/web --yaml workflow.yaml`, `plan create --project acme/web --yaml plan.yaml` |
| Workspace | `org list`, `project show acme web`, `project pipelines acme web` |
| Project repositories | `repository list acme web`, `repository run acme web infra --workflow prod --action plan` |
| Launchers | `launcher list acme`, `launcher run acme "Build web"` |
| Resources | `namespace --org acme --project web list`, `storage --org acme --project web list` |
| Namespace backends | `org namespace-backends acme`, `namespace --org acme --project web migrate releases default` |
| Infrastructure | `org nodes list acme`, `org nodes remotes acme --name builder1`, `org schedulers list acme`, `instance list`, `stats daily` |
| Audit | `audit --task-id TASK_ID`, `org audit acme --action launcher.run` |

Run `mottainai-cli <command> --help` for available options. File transfers show progress in a terminal. Set `MOTTAINAI_CLI_NO_PROGRESS=1` for line-based output in CI.

Use `--page`, `--page-size` and `--search` with `org list` or `user list`. In community mode, `org list --all` opens the community organization directory. For users, `user list --all` fetches every page of the accessible results.

Pass a username or ID to `org member` and `project member`. Bash completion suggests available arguments for these commands after you load it with `source <(mottainai-cli completion bash)`.

For an existing task, use `task attach TASK_ID` to follow its output, `task monitor TASK_ID` to wait for completion and `task clone TASK_ID` to submit a copy. Use `task stop TASK_ID` or `task remove TASK_ID` when you have write access. For a templated task definition, use `task compile template.tmpl -l values.yaml -o task.yaml` before submitting it.

## Monitor from a terminal

```console
$> mottainai-cli -p work tui tasks running --org acme
$> mottainai-cli -p work tui --readonly --refresh 10s
```

Use `:ctx` to switch saved profiles and `:org` to switch organization. Press `0` for all organizations. Resource commands include `:tasks`, `:pipelines`, `:launchers`, `:nodes`, `:queues`, `:projects`, `:namespaces`, `:storages`, `:schedulers` and `:instances`. Open `:pulse` for execution rates, daily results and infrastructure status.

Use `/` to filter, `d` to describe a resource, `l` to follow a task log and `?` for key bindings. Read-only mode disables actions that change resources.

Use `:users` or `:orgs` for paginated directory views. For example, `:users alice 2` opens page 2 of the results for `alice`.
