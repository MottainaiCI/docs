---
title: "Plans"
---

A plan stores a task definition and a recurring schedule. Open **Plans → New plan**, or open a task and choose **Create plan** to reuse its definition. In the plan wizard, set **Definition** and **Schedule**, then check **Review**.

| Schedule | Example |
| --- | --- |
| Fixed interval | Every 30 minutes becomes `@every 30m`. |
| Daily | 02:15 becomes `0 15 2 * * *`. |
| Weekly | Monday at 02:15 becomes `0 15 2 * * mon`. |
| Cron | A five-field expression gets a leading zero for seconds. A six-field expression includes seconds explicitly. |

Calendar times use the server's time zone. Open a plan to view its schedule and task settings. Select **Use in workflow** to reuse the task definition in a pipeline.

To create the same plan from the CLI, save a task definition with a `planned` field:

```yaml
name: Nightly build
project_id: acme/web
type: docker
image: alpine:3.21
script: ['echo nightly build']
planned: '0 15 2 * * *'
```

```console
$> mottainai-cli plan create --yaml nightly.yaml
```

Use a [launcher](launchers.md) when a person should decide when to run a stored definition.
