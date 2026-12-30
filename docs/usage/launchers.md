---
title: "Launchers"
---

A launcher is a reusable task or pipeline definition that authorized organization members and project collaborators can run on demand.

1. Open **Build → Launchers** in the organization workspace and create a launcher.
2. Select a project and choose **Task** or **Pipeline**. Use the editor to define the workload.
3. Set visibility and access, review the definition and save.
4. Open the launcher and choose **Run**. Its history records who triggered each run and links to the resulting task or pipeline.

Private launchers use explicit grants. ACL permissions are `read` to view, `write` to run and `admin` to edit or remove. A user with `write` can inspect the task or pipeline definition on the launcher detail page. The ACL is visible with `admin` access.

The run uses the owner's permissions on the project's namespaces, storage and secrets. The run history records the person who triggered it. If the owner loses permission to submit in the project, runs fail until the owner regains access or transfers ownership to an eligible member. Only the current owner can select **Transfer ownership** and enter the new owner's username or ID. The recipient must belong to the organization and be allowed to submit tasks in the launcher project. Ownership changes appear in the [audit trail](../setup/operations.md#audit-trail).

Disabled launchers cannot run. Tasks receive `MOTTAINAI_LAUNCHER`, `MOTTAINAI_LAUNCHER_RUN` and `MOTTAINAI_LAUNCHER_USER` to identify the launch.

```console
$> mottainai-cli launcher create acme "Build web" --project web --task build.yaml --grant project:web:write
$> mottainai-cli launcher run acme "Build web"
$> mottainai-cli launcher runs acme "Build web"
$> mottainai-cli launcher update acme "Build web" --owner alex
```
