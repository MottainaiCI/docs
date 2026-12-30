---
title: "REST API reference"
---

The server exposes its versioned API under `/api/v1`. The paths below are relative to that prefix, except in [file delivery and API discovery](#file-delivery-and-api-discovery). Prepend `web.url` if the installation runs under a subpath. Replace path parameters such as `{org}` with URL-encoded values.

Use `Authorization: token <key>` for API tokens. Token scope, user roles and resource ACLs apply to each request. The dashboard can use a session cookie and agents use a separate credential described in [Agent traffic](agent-ephemeral.md#agent-to-server). Request bodies vary by endpoint. In particular, task, pipeline and plan submission use form routes, and file uploads can use multipart forms or archive streams.

Paginated directories and histories return `items`, `total`, `page` and `page_size`. Pages start at 1. User and organization directories default to 50 entries per page and accept up to 500. Use `search` where supported. Read the `items` field when migrating clients that previously expected an array from `GET /users` or `GET /orgs`.

The suggestion routes return arrays ordered by name. Use `q` for a case-insensitive prefix and `limit` to change the result count from the default of 10, up to 50. User suggestions match username prefixes and also email prefixes for superadmins.

```console
$> curl -fsS -H "Authorization: token ${MOTTAINAI_API_TOKEN}" \
  https://ci.example.org/api/v1/orgs/acme/projects/web/tasks
```

## Authentication, accounts and settings

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/auth/providers` | List configured sign-in providers and signup availability. |
| POST | `/auth/login`, `/auth/logout`, `/auth/register` | Open or close a session, or register a local account. |
| GET | `/auth/user` | Read the signed-in user and linked identities. |
| PUT | `/auth/password` | Change the signed-in user's local password. |
| GET | `/auth/oauth/{provider}`, `/auth/oauth/{provider}/callback` | Start or complete OAuth sign-in or identity linking. |
| DELETE | `/auth/oauth/{provider}` | Unlink the provider from the signed-in account. |
| GET | `/auth/captcha`, `/auth/captcha/{id}` | Generate a signup challenge and fetch its image. |
| GET, POST | `/users` | List visible users with search and pagination, or create a user. |
| GET | `/suggest/users` | Suggest visible users by prefix. Responses include IDs and usernames, with email where access permits. |
| GET, PUT, DELETE | `/users/{id}` | Inspect, edit or remove a user. |
| POST, DELETE | `/users/{id}/admin` | Grant or remove the admin role. |
| GET, POST | `/tokens` | List or create API tokens. |
| DELETE | `/tokens/{id}` | Delete an API token. |
| PUT | `/tokens/{id}/expiration` | Change or renew a token expiration. |
| GET, POST | `/settings` | List or create runtime settings. |
| PUT, DELETE | `/settings/{key}` | Change or remove a runtime setting. |

See [accounts and API tokens](../usage/accounts.md) and [authentication setup](authentication.md).

## Organizations, projects and launcher definitions

| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/orgs` | List organizations with search and pagination, or create one. A project-only collaborator sees the organization with role `collaborator` and assigned projects. With community mode, `all=true` also returns public directory entries. |
| GET | `/suggest/orgs` | Suggest organizations by name prefix and include the caller's role where available. With community mode, `all=true` includes the public directory for unscoped callers. |
| GET, DELETE | `/orgs/{org}` | Inspect or delete an organization. |
| GET, PUT | `/orgs/{org}/namespace-backends` | List the organization's allowed namespace backends and capabilities. Superadmins can set the policy with `backends` and `default`. |
| PUT | `/orgs/{org}/members` | Set or remove an organization role. Pass a username or ID in `user` or `user_id`. |
| GET | `/orgs/{org}/managers` | List the managers visible to organization members and project collaborators. |
| GET, POST | `/orgs/{org}/projects` | List visible projects or create one. |
| GET, PUT, DELETE | `/orgs/{org}/projects/{project}` | Inspect, update or delete a project. |
| PUT | `/orgs/{org}/projects/{project}/members` | Set or remove a project role by username or ID, including for a collaborator outside the organization. |
| POST | `/orgs/{org}/projects/{project}/resources` | Link or unlink a project resource. |
| GET | `/orgs/{org}/projects/{project}/tasks`, `/orgs/{org}/projects/{project}/pipelines` | List project workloads. |
| GET | `/orgs/{org}/acl` | List resource ACLs administered in the organization. |
| GET, PUT, DELETE | `/acl/{kind}/{resource}` | Inspect, replace or remove a resource ACL. |
| GET, POST | `/orgs/{org}/launchers` | List or create launchers. |
| GET, PUT, DELETE | `/orgs/{org}/launchers/{name}` | Inspect, update or remove a launcher. The owner can transfer it with an `owner` username or ID in the update. |
| POST | `/orgs/{org}/launchers/{name}/run` | Start a task or pipeline using the launcher. |
| GET | `/orgs/{org}/launchers/{name}/runs` | List a launcher's run history. |

## Project repositories

| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/orgs/{org}/projects/{project}/repositories` | List repositories with search and pagination, or add one to the project. |
| GET, PUT, DELETE | `/orgs/{org}/projects/{project}/repositories/{name}` | Inspect, update or remove a repository and its definitions. Deletion also removes the associated events and reports. |
| POST | `/orgs/{org}/projects/{project}/repositories/{name}/run` | Run an action with a JSON body containing `workflow` and optional `action`, `commit` and `environment` (an array of `NAME=value` strings). |
| GET | `/orgs/{org}/projects/{project}/repositories/{name}/state` | Read the latest state of each workflow. |
| GET | `/orgs/{org}/projects/{project}/repositories/{name}/events` | List events, with filters for `workflow`, `task_id` and `type`. |
| GET | `/orgs/{org}/projects/{project}/repositories/{name}/reports`, `/orgs/{org}/projects/{project}/repositories/{name}/reports/{id}` | List report metadata, or fetch a report including its content. |
| POST | `/repositories/{id}/events`, `/repositories/{id}/reports` | Let the assigned agent publish events or reports for its repository task. |
| PUT | `/repositories/{id}/state` | Let the assigned agent update the state of its repository workflow. |

## Tasks, pipelines and plans

| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/tasks` | List visible tasks or submit a task. |
| GET | `/tasks/search`, `/tasks/status/{status}` | Search tasks or list those in a given state. |
| GET, DELETE | `/tasks/{id}` | Read task details as JSON or delete the task. |
| GET | `/tasks/{id}.yaml` | Read a task definition as YAML. |
| POST | `/tasks/{id}/start`, `/tasks/{id}/stop`, `/tasks/{id}/clone` | Start, stop or clone a task. |
| POST | `/tasks/{id}/update`, `/tasks/{id}/field`, `/tasks/{id}/node` | Update task state, a task field or node association. |
| POST | `/tasks/{id}/output` | Append task output. |
| GET | `/tasks/{id}/output/stream/{pos}`, `/tasks/{id}/output/tail/{pos}` | Retrieve task log output by position. |
| GET | `/artefacts`, `/tasks/{id}/artefacts` | List visible artefact resources or files of a task. |
| POST | `/tasks/{id}/artefacts` | Upload a task artefact. |
| GET, POST | `/tasks/{id}/artefacts/archive` | Download or upload a task archive. |
| POST | `/tasks/{id}/artefacts/archive/export` | Export task files using a transfer spec. |
| POST | `/tasks/{id}/storage-key`, `/tasks/{id}/secrets` | Negotiate an agent storage ticket or obtain sealed task secrets. |
| GET | `/tasks/{id}/storages/{sid}/files`, `/tasks/{id}/storages/{sid}/files/{path...}` | List or download task storage using the agent's ticket. |
| GET, POST | `/pipelines`, `/plans` | List or create pipelines or recurring plans. |
| GET, DELETE | `/pipelines/{id}`, `/plans/{id}` | Read or delete a pipeline or plan. |
| GET | `/pipelines/{id}.yaml` | Read a pipeline definition as YAML. |
| POST | `/pipelines/{id}/completed` | Mark pipeline execution complete. |

See [task and pipeline definitions](../usage/tasksandpipelines.md) and [file transfer formats](../usage/transfers.md).

## Namespaces, storage, secrets and quotas

| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/namespaces`, `/storages` | List or create the respective resource. Namespace creation accepts `backend`, `read_only`, `s3_bucket_mode`, `s3_bucket` and `s3_public_direct`. |
| GET | `/namespaces/resolve`, `/storages/resolve` | Resolve a resource reference. |
| GET, PUT, DELETE | `/namespaces/{id}`, `/storages/{id}` | Inspect, update or delete a resource. Update a namespace's write lock with `read_only` and its direct public download setting with `s3_public_direct`. Namespace details include storage and migration metadata when applicable. |
| GET | `/namespace-backends` | List configured namespace backends as a superadmin. |
| POST, DELETE | `/namespaces/{id}/migrate` | Start a background migration with `backend` and optional `delete_source` (HTTP 202), or cancel a failed migration. Use `force=true` to clear a migration still marked running after an interruption. |
| GET, POST, DELETE | `/namespaces/{id}/files`, `/storages/{id}/files` | List, upload or remove files. Use `details=true` for file metadata or the `symlink` upload field to create a relative link. |
| POST | `/namespaces/{id}/tag`, `/namespaces/{id}/append` | Mirror a task's artefacts or append them to a namespace. |
| POST | `/namespaces/{id}/sync`, `/namespaces/{id}/clone`, `/storages/{id}/clone` | Synchronize or clone the specified resource. |
| GET, POST | `/namespaces/{id}/archive` | Download or upload a namespace archive. |
| POST | `/namespaces/{id}/archive/export` | Export namespace files using a transfer spec. |
| PUT | `/storages/{id}/projects` | Set the projects authorized to use storage. |
| GET, PUT, DELETE | `/namespaces/{id}/quota` | Inspect, set or remove a namespace quota. |
| GET | `/orgs/{org}/quotas` | List quotas and usage in the organization. |
| PUT, DELETE | `/orgs/{org}/quotas/{area}` | Set or remove a quota for a file area. |
| GET | `/aliases` | List namespace aliases. |
| GET, PUT, DELETE | `/aliases/{alias}` | Resolve, set or remove a namespace alias. |
| GET | `/secrets`, `/secrets/name/{name}` | List accessible secrets or look up a secret by name. |
| POST | `/secrets/{name}`, `/secrets/{id}/fields` | Create a named secret or update its field. |
| GET, DELETE | `/secrets/{id}` | Inspect or remove the specified secret. |

## Agent tokens, nodes, queues and schedulers

These routes include worker and scheduler operations as well as operator-facing controls. See [Agents and schedulers](agent-ephemeral.md) for request flow and credential scope.

| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/orgs/{org}/agent-tokens` | List or create agent tokens. |
| GET, DELETE | `/orgs/{org}/agent-tokens/{id}` | Inspect or remove an agent token. |
| POST | `/orgs/{org}/agent-tokens/{id}/revoke` | Revoke an agent token. |
| PUT | `/orgs/{org}/agent-tokens/{id}/expiration` | Change token expiration. |
| PUT, DELETE | `/orgs/{org}/agent-tokens/{id}/queues`, `/orgs/{org}/agent-tokens/{id}/projects` | Set or clear queue and project overrides. |
| GET | `/orgs/{org}/agents`, `/nodes` | List registered nodes for an organization or visible to the caller. |
| GET | `/orgs/{org}/remotes`, `/orgs/{org}/agents/{id}/remotes` | List reported SSH remotes in the organization or on a specific node. Entries can include the remote workspace base as `tpath`. Use `name` on the organization route to select an exact remote name. |
| GET, DELETE | `/orgs/{org}/agents/{id}`, `/nodes/{id}` | Inspect or remove a node registration. |
| PUT, DELETE | `/orgs/{org}/agents/{id}/queues` | Set or clear node queue overrides. |
| POST | `/nodes/register` | Register or renew the agent's presence and return its effective configuration. |
| GET | `/nodes/self/tasks` | Retrieve assignments for the calling node. |
| GET | `/queues` | List organization queues. |
| GET, POST | `/queues/name/{name}` | Resolve a queue ID by name or create a queue. |
| DELETE | `/queues/{qid}` | Delete a queue. |
| POST | `/queues/{qid}/reset` | Reset queue state. |
| POST, DELETE | `/queues/{qid}/tasks/{tid}`, `/queues/{qid}/tasks-in-progress/{tid}` | Add or remove waiting or in-progress task entries. |
| POST, DELETE | `/queues/{qid}/pipelines/{pid}`, `/queues/{qid}/pipelines-in-progress/{pid}` | Add or remove waiting or in-progress pipeline entries. |
| GET, POST, DELETE | `/nodequeues` | List, create or remove a node queue. |
| GET, DELETE | `/nodequeues/{id}` | Inspect or remove a node queue by its ID. |
| GET | `/nodequeues/node/{nodeid}` | Look up a node queue by node ID. |
| PUT, DELETE | `/nodequeues/tasks/{queue}/{tid}` | Assign or remove a task in a node queue. |
| PUT | `/schedulers/{id}` | Send scheduler registration or heartbeat and receive effective configuration. |
| GET | `/schedulers`, `/orgs/{org}/schedulers` | List scheduler registrations. |
| GET, DELETE | `/orgs/{org}/schedulers/{id}` | Inspect or remove a scheduler registration. |
| PUT, DELETE | `/orgs/{org}/schedulers/{id}/queues` | Set or clear a scheduler queue override. |

## Webhooks, forge integrations and monitoring

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/webhooks` | List accessible webhook configurations. |
| POST | `/webhooks/{type}` | Create a webhook for a supported forge. |
| GET, DELETE | `/webhooks/{id}` | Inspect or delete a webhook. |
| POST, DELETE | `/webhooks/{id}/task`, `/webhooks/{id}/pipeline` | Set or remove a webhook task or pipeline. |
| POST | `/webhooks/{id}/fields` | Update a webhook setting. |
| POST | `/hooks/{uid}/{forge}` | Receive events for GitHub, GitLab, Gitea or Forgejo when hooks are enabled. |
| GET | `/integrations/providers` | List available SCM providers. |
| GET | `/orgs/{org}/integrations` | List organization integrations. |
| POST | `/orgs/{org}/integrations/{provider}` | Create an integration for a provider. |
| GET, PUT, DELETE | `/orgs/{org}/integrations/{provider}/{id}` | Inspect, update or delete an integration. |
| GET | `/orgs/{org}/integrations/{provider}/{id}/connect`, `/orgs/{org}/integrations/{provider}/{id}/connections` | Get a GitHub App installation URL or forge token settings URL, or list accessible installations or namespaces. |
| GET, PUT | `/orgs/{org}/integrations/{provider}/{id}/connections/{conn}/repositories` | Read or update repository-to-project mappings. |
| DELETE | `/orgs/{org}/integrations/{provider}/{id}/connections/{conn}` | Disconnect a GitHub App installation or remove mappings for a Gitea, Forgejo or GitLab namespace. |
| GET | `/integrations/{provider}/{id}/callback/{step}` | Complete a browser step in the integration flow. |
| POST | `/integrations/{provider}/{id}/webhook` | Receive signed events from a configured integration. |
| GET | `/instances` | List server instances and their status. |
| GET, DELETE | `/instances/{id}` | Inspect or remove an instance record. Details can include `storage_warnings` and `storage_checked_time` from the startup storage comparison. |
| GET | `/audit`, `/orgs/{org}/audit` | Read a paginated audit trail for your account or, as a manager, the organization. Superadmins can read the entire platform trail. The `user_id` filter accepts a username or ID on organization and platform-wide queries. |
| GET | `/stats`, `/stats/daily`, `/stats/dashboard` | Read task counters, daily numbers or dashboard statistics. |
| GET | `/orgs/{org}/stats`, `/orgs/{org}/stats/daily` | Read organization statistics. |
| GET | `/stats/platform`, `/stats/platform/orgs` | Read platform or per-organization aggregates as a superadmin. |
| POST | `/stats/daily/refresh` | Refresh daily aggregates as a superadmin. |

## File delivery and API discovery

| Method | Full server path | Purpose |
| --- | --- | --- |
| GET | `/artefact/{path...}` | Serve task artefacts and build logs. |
| GET | `/namespace/{path...}`, `/direct/{alias}/{path...}` | Serve namespace files by path or alias. For eligible S3 objects the server can return a 307 to a presigned or direct public URL. |
| GET | `/storage/{path...}` | Serve storage files subject to access checks. |
| GET | `/favicon`, `/images/logo`, `/images/logo_small` | Serve configured branding assets. |
| GET | `/api/v1/docs/index.html`, `/api/v1/docs/doc.json` | Open Swagger UI or download the OpenAPI 2.0 document, when enabled at the default path. |

Enable [Swagger](operations.md#rest-api-and-swagger) to inspect the OpenAPI document for the deployed version. Its visibility, inclusion and internal-route settings govern what that instance exposes in Swagger.
