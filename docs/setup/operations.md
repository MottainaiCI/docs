---
title: "Server operations"
---

## REST API and Swagger

The API, CLI and agent use `/api/v1`. The server also serves artefact, namespace and storage files and configured public branding assets. File URLs retain the configured application prefix.

Enable `swagger.enable` to expose the OpenAPI 2.0 schema at `<swagger.path>/doc.json` and Swagger UI at `<swagger.path>/index.html`. The default path is `/api/v1/docs`. Set `swagger.visibility` to `public`, `user` or `admin`. The include, exclude and hide-internal options filter the groups shown. The [REST API reference](api.md) lists the routes by use.

## Instances

`mottainai-server daemon` serves the API and files and embeds forge hooks by default. To run hooks separately, set `web.embed_webhookserver: false` on API daemons and start a process with `mottainai-server webhook`.

Open **Instances** as a superadmin to see process status, version, host, services and redacted configuration. Each process needs its own persistent `web.instance_id_file`. A process reuses its record after restarting and updates its heartbeat each minute. A missing heartbeat for three minutes reports it as **Unreachable**. A graceful shutdown marks it **Stopped**. Stopped and unreachable records can be removed.

At startup each instance compares its storage layout with the configurations of other running instances. Differences appear in the logs and in **Storage warnings** on the instance detail page. The comparison covers backend names, types, paths, S3 endpoints, buckets and prefixes. Review reported differences against the intended deployment. Different mount paths can refer to the same shared filesystem.

```console
$> mottainai-cli instance list -o wide
```

## Statistics

Open **Statistics** to inspect your own tasks, managed organizations or the platform if you are a superadmin. The server groups created, started and completed tasks and includes their results, wait time and duration. Daily aggregates are controlled by `stats.enable`, `stats.interval`, `stats.history_days` and `stats.lookback_days`.

The default range is 30 days and the maximum is 366 days. The CLI and API accept `YYYY-MM-DD` dates. Superadmins can refresh daily statistics using `POST /api/v1/stats/daily/refresh`.

```console
$> mottainai-cli stats daily --from 2026-11-01 --to 2026-11-30
```

## Audit trail

In an organization workspace, open **Organization → Audit trail** as a manager or superadmin to see that organization's events. **My audit trail** opens your own history across organizations. Superadmins can use the console's `/audit` page or `mottainai-cli audit` for platform-wide events.

The append-only trail records signed-in API operations that change server state, selected task actions and agent remote registrations. Sign-in, sign-out and anonymous traffic are excluded. API events record the actor, resource, action and HTTP status. Workflow-specific events include launcher runs and ownership transfers, repository runs and state changes, and namespace publication. Storage events include `organization.namespace_backends`, `namespace.migrate` and `namespace.migrated`.

Filter by source, action, resource type or ID, task ID or free-text search. For organization and platform-wide queries, the user filter accepts a username or ID. Entries are paginated newest first. Select **Details** to see the actor, organization and project, HTTP status, captured request fields and response metadata. The server redacts sensitive values and skips upload bodies.

```console
$> mottainai-cli audit --action namespace.tag
$> mottainai-cli org audit acme --source task --page 2
$> mottainai-cli org audit acme --user-id alice --action launcher.run
```

To remove events older than 180 days, enable retention on one server instance connected to the audit database. The default configuration keeps all events.

```yaml
audit:
  retention_enable: true
  retention_days: 180
  cleanup_interval: 1h
```

## Log files and rotation

The daemons write their logs on standard output or in a file, and open the file again on SIGHUP. See [Logs and rotation](logs.md).

## File backends

See [File storage, quotas and CDN](file-storage.md) for directory and S3-compatible backends and public namespace downloads.

## Storage quotas

See [quota setup and enforcement](file-storage.md#quotas) for providers, limits and CLI examples.

## Encryption

`storage.encryption_key` encrypts stored SCM integration credentials and seals task storage tickets. Configure the same base64 key of at least 32 bytes and compatible `storage.encryption_dka` settings on all replicas. A process started without a configured key can generate its own temporary key for tickets, which other replicas cannot open.

Task storage and secrets use a separate per-task encryption handshake. The server issues a ticket bound to the task, node and organization. Set its lifetime with `storage.encryption_ticket_ttl`. The assigned agent decrypts storage and receives secrets at task bootstrap. See [Storage](../usage/storage.md) and [Secrets](../usage/secrets.md) for user-facing permissions and delivery.
