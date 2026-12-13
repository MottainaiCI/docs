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

```bash
mottainai-cli storage --org acme --project web create cache --scope project
mottainai-cli storage --org acme --project web upload cache ./dataset /
mottainai-cli storage --org acme --project web download cache ./copy
```

Storage is downloaded via a task-bound ticket and encrypted end to end between the server and agent using a per-task session key. Transfers for task storage use one request per file. See [File storage, quotas and CDN](../setup/file-storage.md) for storage backend configuration.

With write access, use **Files → Create symbolic link** to link to a relative target inside the same storage. The agent recreates the link when it downloads storage for a task. See [symbolic links](../setup/file-storage.md#symbolic-links) for download and backend behavior.
