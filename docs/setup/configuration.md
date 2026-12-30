---
title: "Server configuration reference"
---

Mottainai Server reads a YAML configuration, environment overrides and compiled defaults. The tables refer to the current server and show compiled defaults where available. The distributed sample can set different paths and values.

## Configuration sources

| Source | How to use it |
| --- | --- |
| YAML file | Use `mottainai-server --config /etc/mottainai/mottainai-server.yaml daemon`. Without an explicit file the server searches for `mottainai-server` in the current directory and `/etc/mottainai`. |
| Environment | Use `MOTTAINAI_` and replace scope separators with two underscores. For example, `db.mongo_uri` becomes `MOTTAINAI_DB__MONGO_URI`. Keep lists of authentication providers and structured settings in YAML. |
| etcd | Set `--remote-config --etcd-endpoint http://127.0.0.1:4001 --config /path/to/config`. Add `--etcd-keyring` to load a secured configuration. Treat this as a source of startup configuration. |
| Database settings | Change runtime policy using `mottainai-cli settings`. See [runtime policies](#runtime-policies) for the key names. |

Use `mottainai-server --config FILE print` to inspect the effective configuration locally. The command can print credentials. See [Server setup](_index.md) for source, package, service and container deployments, and [Server operations](operations.md) for API and webhook process roles.

## General

| Key under `general` | Default | Purpose |
| --- | --- | --- |
| `debug` | `false` | Enable debug mode. |
| `loglevel` | `info` | Log verbosity, such as `debug`, `info`, `warn` or `error`. |
| `logfile` | Empty | File for the logs of the server, agent or scheduler. When empty, or when the file can't be opened, they go to standard output. See [Logs and rotation](logs.md). |
| `tls_cert`, `tls_key` | Empty | PEM certificate and key for a server listening with `web.protocol: https`. |
| `client_timeout` | `360` | HTTP client timeout in seconds in the shared configuration. |

## Listener, sessions and integrations

| Key under `web` | Default | Purpose |
| --- | --- | --- |
| `protocol` | `http` | Listener scheme, `http` or `https`. |
| `listenaddress`, `port` | `127.0.0.1`, `"9090"` | Address and TCP port of the listener. |
| `url` | `/` | Mount prefix of the API and file routes, such as `/ci`. |
| `application_url` | `http://127.0.0.1:9090` | Public base URL used for generated URLs and integration callbacks. |
| `application_name` | `Mottainai` | Configured application name. |
| `application_branding_logo`, `application_branding_logo_small`, `application_branding_favicon` | Empty | Override server branding assets with files. |
| `root_path` | `./` | Root directory containing server public assets. |
| `access_control_allow_origin` | `*` | Comma-separated browser origins. A wildcard allows cross-origin requests without credentials. |
| `session_key` | Generated at startup | Signing and encryption key for browser sessions. Share at least 32 characters across replicas. |
| `session_same_site` | `lax` | Cookie policy. Use `lax`, `strict` or `none`. Use HTTPS for `none`. |
| `session_max_age` | `1209600` | Session lifetime in seconds (14 days). |
| `token_default_ttl` | Empty | Default user API token validity, such as `90d`. An empty value falls back to the maximum TTL if one is set. |
| `token_max_ttl` | Empty | Maximum allowed user API token validity. Empty means unlimited. |
| `embed_webhookserver` | `true` | Serve forge hooks in the API daemon. |
| `github_token_user` | Empty | GitHub API token for reporting commit status. |
| `gitlab_url`, `gitlab_token` | `https://gitlab.com`, empty | GitLab endpoint and API token for commit status. |
| `gitea_url`, `gitea_token` | Empty | Gitea endpoint and API token for commit status. |
| `forgejo_url`, `forgejo_token` | Empty | Forgejo endpoint and API token for commit status. |
| `webhook_status_context` | `mottainai` | Status context reported to the forge. |
| `instance_id_file` | `/var/lib/mottainai/mottainai-server.id` | Stable identity file for this process. Give each replica a separate writable file. |
| `lock_path` | `/srv/mottainai/lock` | Directory for file locks used by the task engine. |
| `upload_tmpdir` | `/var/tmp` | Temporary upload directory. |
| `task_deadline`, `node_deadline` | `21600` each | Task and node deadline values in seconds. The task deadline is also the fallback lifetime for storage tickets. |
| `healthcheck_interval` | `800` | Health-check interval setting in seconds. |
| `max_page_size` | `300` | Maximum page size on the task listing routes that use this web setting. Organization and user directories and audit listings have their own pagination defaults. |
| `access_token`, `webhook_token` | Empty | Legacy keys retained in the configuration model. Provision scoped [API tokens](../usage/accounts.md#user-api-tokens) and [per-webhook keys](../usage/integrations.md#configure-a-webhook) for these flows. |

Configure sign-in under `auth.providers`. Use [Dashboard and proxy](dockercompose.md) for a separate frontend or application prefix.

## Metadata database

Choose one engine and point all server replicas at the same database. SQLite, PostgreSQL and Redis are outside the server's metadata driver set.

### MongoDB

```yaml
db:
  engine: mongodb
  mongo_uri: "mongodb://mongo1.example.org:27017,mongo2.example.org:27017/?replicaSet=rs0&tls=true"
  db_name: mottainai
  db_user: mottainai
  mongo_tls_ca: /etc/mottainai/mongo-ca.pem
```

Set `MOTTAINAI_DB__DB_PASSWORD` in the process environment for this example. For a local instance, `db.mongo_uri: mongodb://127.0.0.1:27017` uses the standalone server. Provision a connection string and permissions appropriate for your MongoDB deployment.

### ArangoDB

```yaml
db:
  engine: arangodb
  db_endpoints:
    - https://arangodb.example.org:8529
  db_name: mottainai
  db_user: mottainai
```

Set `MOTTAINAI_DB__DB_PASSWORD` and grant the configured user access to the named database and its collections. Use the CA trust of the server host and optionally configure a client certificate and key.

| Key under `db` | Default | Purpose |
| --- | --- | --- |
| `engine` | `mongodb` | Metadata driver, `mongodb` or `arangodb`. |
| `db_name` | Empty | Name of the database. MongoDB uses `mottainai` if empty. Specify an explicit name for ArangoDB. |
| `db_user`, `db_password` | Empty | Database credentials. MongoDB can also take credentials from the URI. |
| `db_endpoints` | `[]` | ArangoDB HTTP or HTTPS endpoints. |
| `db_certpath`, `db_keypath` | Empty | Optional PEM client certificate and key for either driver. Configure both together. |
| `mongo_uri` | `mongodb://127.0.0.1:27017` | MongoDB connection string, including replica set and TLS options as needed. |
| `mongo_timeout_sec` | `10` | Connection and server selection timeout in seconds. |
| `mongo_max_pool_size` | `0` | Override the driver connection pool limit. Zero leaves the driver default. |
| `mongo_tls_ca` | Empty | CA file for MongoDB TLS. |

## File storage and quotas

See [File storage, quotas and CDN](file-storage.md) for complete examples and publication flows.

| Key under `storage` | Default | Purpose |
| --- | --- | --- |
| `type` | `dir` | Default file backend, `dir` or `s3`. |
| `artefact_path` | `./artefact` | Local artefacts with `dir` and local build logs for both backends. |
| `namespace_path`, `storage_path` | `./namespace`, `./storage` | Local roots for namespaces and storage with `dir`. |
| `namespace_backends.<name>.type`, `namespace_backends.<name>.path` | `dir`, unset | Additional namespace backend type and distinct directory root for `dir`. Names are used in organization policies and namespace records. |
| `namespace_backends.<name>.s3` | Unset | S3 options for a named backend of type `s3`. Uses the same keys as `storage.s3`. |
| `namespace_cache_ttl` | `0` | Default HTTP cache TTL in seconds for namespace files. Zero requests revalidation. |
| `encryption_key` | Empty | Base64 master key of at least 32 bytes. Share it across replicas for tickets and encrypted integration credentials. |
| `encryption_ticket_ttl` | `0` | Ticket lifetime in seconds. Zero uses the task deadline or six hours. |
| `encryption_dka.time_iterations` | `3` | Argon2id iteration count. |
| `encryption_dka.memory_usage` | `65536` | Argon2id memory in KiB. |
| `encryption_dka.key_length` | `32` | Derived key length in bytes. |
| `encryption_dka.parallelism` | `4` | Argon2id parallelism. |

| Key under `storage.s3` | Default | Purpose |
| --- | --- | --- |
| `endpoint`, `region` | Empty | S3-compatible endpoint and signing region. Supply an endpoint when using S3. |
| `bucket` | `mottainai` | Default bucket, including personal storage. |
| `access_key`, `secret_key` | Empty | S3 credentials. |
| `prefix` | Empty | Prefix added to each object key. |
| `use_ssl`, `path_style` | `true`, `false` | Enable HTTPS and optionally use path-style bucket addressing. |
| `create_bucket` | `false` | Create the default bucket when missing. |
| `bucket_per_org`, `bucket_prefix` | `false`, `mottainai-` | Create buckets on first write for organization-owned data and configure their name prefix. |
| `presigned_ttl_sec` | `0` | Enable temporary S3 download redirects with this lifetime in seconds. Zero disables presigning. |
| `presign_endpoint`, `presign_use_ssl` | S3 endpoint and scheme | Client-facing signing host and HTTPS override. |
| `sts.enable` | `false` | Use temporary role credentials to sign download URLs. |
| `sts.endpoint`, `sts.role_arn` | S3 endpoint, unset | STS service URL and role ARN. Supply the ARN when STS is enabled. |
| `sts.duration`, `sts.policy` | `1h`, unset | Role credential lifetime and optional inline session policy. The lifetime must exceed `presigned_ttl_sec`. |
| `public_url` | Unset | Client-facing base URL for direct public bucket downloads. For managed buckets, Mottainai appends the bucket and file path. |
| `namespace_buckets.managed`, `namespace_buckets.bucket_template` | `false`, `mtn-{org}-{project}-{name}` | Allow managed buckets and set the naming template for a namespace created without an explicit bucket name. |
| `namespace_buckets.public_direct`, `namespace_buckets.verify_public` | `false`, `true` | Allow direct public redirects and verify anonymous reads. |
| `namespace_buckets.external.<alias>.bucket`, `prefix` | Alias, unset | Existing bucket and optional dedicated object prefix. |
| `namespace_buckets.external.<alias>.public`, `public_url` | `false`, derived from backend `public_url` when available | Declare existing public access and optionally provide the client URL of the prefix. |
| `namespace_buckets.external.<alias>.access_key`, `secret_key`, `region` | Backend values | Optional credential and region overrides for the external bucket. |

| Key under `storage.quota` | Default | Purpose |
| --- | --- | --- |
| `enable` | `false` | Enable quota accounting and enforcement. |
| `provider` | `app` when unset | Choose `app`, `zfs`, `btrfs` or `xfs`. Use `app` with S3 and to account for files on additional namespace backends. |
| `default_org`, `default_namespace` | Empty | Defaults for newly provisioned quotas. Empty leaves usage unlimited. |
| `org_areas` | `[namespaces, storages]` | Organization areas subject to limits. Can include `artefacts`. |
| `rescan_sec` | `600` | Full usage recalculation interval for `app`. |
| `zfs_datasets`, `xfs_mountpoints` | Empty | Map areas to ZFS datasets or XFS mounts. Unspecified XFS mounts are looked up with `findmnt`. |

## Authentication settings

Set `auth.providers` to an ordered list. When empty the server enables local authentication. Each item takes the fields below. The [authentication guide](authentication.md) describes the flows and working YAML patterns.

| Provider key | Purpose |
| --- | --- |
| `name`, `type` | Unique configuration name and driver (`local`, `ldap`, `github`, `gitea`, `forgejo`). |
| `label`, `disabled` | Optional display name and enablement switch. |
| `link_only`, `auto_create`, `link_by_email` | Identity-linking and account-provisioning policies. All default to false. |
| `ldap.url`, `ldap.base_dn` | Required directory URL and search base. |
| `ldap.start_tls`, `ldap.insecure_skip_verify`, `ldap.ca_cert_file` | LDAP transport settings. Both switches default to false. Keep verification enabled and set the trusted CA for private directories. |
| `ldap.bind_dn`, `ldap.bind_password` | Service account for directory search. Empty bind DN uses anonymous search. |
| `ldap.user_filter`, `ldap.attr_username`, `ldap.attr_email`, `ldap.attr_name` | Lookup filter and attribute mapping. Defaults are `(uid=%s)`, `uid`, `mail` and `cn`. |
| `ldap.timeout_sec` | LDAP request timeout. Defaults to 10 seconds. |
| `oauth.client_id`, `oauth.client_secret`, `oauth.callback_url` | Required OAuth application credentials and exact registered callback. |
| `oauth.url`, `oauth.api_url` | Forge web and API URLs. The web URL is required for Gitea and Forgejo. GitHub defaults to its public service. |
| `oauth.scopes` | Override the driver's default OAuth scopes. |

## Statistics, audit and API documentation

| Key | Default | Purpose |
| --- | --- | --- |
| `stats.enable` | `true` | Run daily statistics aggregation. |
| `stats.interval` | `15m` | Refresh interval, minimum `1m`. |
| `stats.history_days`, `stats.lookback_days` | `90`, `2` | Days recalculated on startup and on subsequent runs. |
| `audit.retention_enable` | `false` | Run the audit cleanup job on this server instance. Enable it on one instance when replicas share the database. |
| `audit.retention_days` | `0` | Delete events older than this many days when cleanup is enabled. Zero keeps all events. |
| `audit.cleanup_interval` | `1h` | Interval between audit cleanups, minimum `1m`. |
| `swagger.enable` | `false` | Serve Swagger UI and OpenAPI data. |
| `swagger.path` | `/api/v1/docs` | Base API documentation path. |
| `swagger.visibility` | `user` | Access level, `public`, `user` or `admin`. |
| `swagger.include`, `swagger.exclude` | `[]` | Allow and then remove API groups. The empty include list allows all groups. |
| `swagger.hide_internal` | `true` | Omit internal routes from the exported specification. |

## Runtime policies

Superadmins can use `mottainai-cli settings list` and `mottainai-cli settings create KEY VALUE`. These settings live in the metadata database.

| Key | Purpose |
| --- | --- |
| `system.signup` | Allow local self-registration. |
| `system.webhook`, `system.webhook.pull_request` | Control forge events and pull or merge request triggers. |
| `system.webhook.internal_only` | Restrict eligible forge authors according to their linked Mottainai identity. |
| `system.webhook.default_queue`, `system.tasks.default_queue` | Default queue names for hook runs and general work. |
| `system.thirdparty_integration` | Legacy key. Configure current forge integrations at organization level. |
| `system.community` | Broaden task, pipeline and artefact visibility for signed-in users and enable the community organization directory. Scoped tokens stay within their scope. |
| `system.namespace.protect_overwrite`, `system.namespace.protect_overwrite.parallel_append` | Legacy namespace settings. The overwrite flag is still read by a task processing check. Namespace writes use ACLs and explicit tag, append and sync operations. |
| `system.signin_useronly_validation` | Legacy test-only setting that relaxes password verification. Keep disabled on deployed instances. |

## Shared agent settings

The server and worker share a configuration model. The server uses `agent.build_path` as a working directory for webhook repository operations. Set the worker-specific settings in the [agent configuration](agent-ephemeral.md).

| Keys under `agent` | Purpose |
| --- | --- |
| `token`, `token_file`, `node_id_file`, `force_agent_id`, `secret_key` | Organization credentials, node identity and the legacy worker secret setting. |
| `build_path`, `standalone`, `executor`, `concurrency`, `private_queue`, `queues` | Working directory, standalone mode, supported executors and scheduling limits. `executor` contains all of them by default: see [Choose what an agent supports](agent-ephemeral.md#choose-what-an-agent-supports). |
| `upload_speed_limit`, `download_speed_limit`, `upload_chunk_size`, `transfer_mode`, `transfer_compression` | Transfer throttling and format. |
| `health_check_exec`, `health_check_clean_path`, `pre_task_hook_exec` | Agent maintenance and commands executed before tasks. |
| `docker_endpoint`, `docker_keepimg`, `docker_privileged`, `docker_in_docker`, `docker_in_docker_endpoint`, `docker_caps`, `docker_caps_drop`, `cache_registry`, `default_task_quota` | Docker connection, permissions, cache and executor disk settings. |
| `lxd_endpoint`, `lxd_config_dir`, `lxd_disable_local`, `lxd_excluded_remotes`, `lxd_profiles`, `lxd_ephemeral_containers`, `lxd_cache_registry` | Connection, remotes, profiles and instance behavior shared by the LXD 6 and Incus executors. |
| `ssh_config_dir`, `ssh_config_key`, `ssh_default_remote` | Directory containing the SSH remotes file, optional encryption key and default remote name. |
| `ssh_build_path` | Fallback workspace base on SSH hosts. Defaults to `/var/tmp/mottainai`. A remote's `options.mottainai_remote_tpath` takes precedence. |
| `ssh_shell`, `ssh_keep_workdir` | Remote shell and workspace retention for debugging. Defaults are `/bin/sh` and `false`. See [SSH task workspaces](agents/ssh.md#what-to-expect). |
| `pawaanpu_config_dir`, `pawaanpu_default_runtime`, `pawaanpu_keep_workspace` | Directory containing the `config.yml` of the Pawaanpu runtimes (default `/srv/mottainai/pawaanpu/`), default runtime name and workspace retention for debugging (default `false`). See [Pawaanpu runtimes](agents/pawaanpu.md). |
| `kubeconfig`, `kube_namespace`, `kube_storageclass`, `kube_droplet_image` | Legacy Kubernetes settings. See [repository workflow executors](../usage/repositories.md) for current deployment and external CI integrations. |
