---
title: "File storage, quotas and CDN"
---

The metadata database stores projects, ACLs and file resource records. The default file backend stores task artefacts and reusable storage. Each namespace can use that backend or a named directory or S3 backend. A deployment can use MongoDB or ArangoDB with either file backend.

{{< flow "Where Mottainai writes build data" >}}
- title: Task or namespace client
  nodes:
    - Agent uploads artefacts.
    - Publisher uploads or tags namespace files.
- title: Mottainai API
  nodes:
    - Authorizes the operation.
    - Applies quota policy.
    - Records resource metadata.
- title: File backend
  nodes:
    - Task artefacts and reusable storage use the platform default.
    - Namespace files use the backend selected for that namespace.
    - Directory backend writes to the configured roots.
    - S3 backend writes objects under area prefixes.
    - Build logs go to the server filesystem in either mode.
{{< /flow >}}

## Directory backend

Use `dir` for directories owned by the Mottainai service. Provide durable, writable mounts. With several server replicas, make these paths accessible to each replica that needs to serve the same files or logs.

```yaml
storage:
  type: dir
  artefact_path: /srv/mottainai/artefact
  namespace_path: /srv/mottainai/namespace
  storage_path: /srv/mottainai/storage
```

## S3-compatible backend

The service writes objects under `[prefix/]artefacts/`, `[prefix/]namespaces/` and `[prefix/]storages/`. Mottainai records SHA-256 metadata on uploads and compares it when synchronizing files. Use the same backend settings on replicas and keep `artefact_path` available for build logs.

```yaml
storage:
  type: s3
  artefact_path: /srv/mottainai/artefact
  s3:
    endpoint: objects.example.org
    region: us-east-1
    bucket: mottainai
    prefix: ci
    use_ssl: true
    path_style: true
    create_bucket: false
    bucket_per_org: false
    presigned_ttl_sec: 0
```

Supply credentials via `MOTTAINAI_STORAGE__S3__ACCESS_KEY` and `MOTTAINAI_STORAGE__S3__SECRET_KEY`. With this example, provision the bucket first. For automatic per-organization buckets, set `bucket_per_org: true` and, optionally, `bucket_prefix`. The server creates buckets on the first write and needs permission to create them. Personal storage stays in the default bucket. Change `region` and `path_style` to match the endpoint.

| Resource | Path below its file area |
| --- | --- |
| Project namespace | `<org>/<project>/ns/<namespace>/` |
| User namespace | `<org>/<project>/users/<owner>/<namespace>/` |
| Organization storage | `org/<org>/_org/<storage>/` |
| Project storage | `org/<org>/<project>/<storage>/` |
| User storage in a project | `org/<org>/<project>/users/<owner>/<storage>/` |
| Personal storage | `users/<owner>/<storage>/` |
| Task artefacts | `<org>/<project>/users/<owner>/<task-id>/` |

## Namespace backends

Define additional backends under `storage.namespace_backends`. Choose a unique root for each directory backend. With multiple instances, place each directory on a shared filesystem and give every instance the same backend names and access to the same data.

```yaml
storage:
  type: dir
  artefact_path: /srv/mottainai/artefact
  namespace_path: /srv/mottainai/namespace
  storage_path: /srv/mottainai/storage
  namespace_backends:
    releases:
      type: s3
      s3:
        endpoint: s3.internal.example.org
        region: us-east-1
        bucket: mottainai-releases
        use_ssl: true
        path_style: true
```

In this example, provision the S3 bucket and set the backend's `access_key` and `secret_key` in the server configuration before enabling it. For an additional directory backend, use `type: dir` and `path` instead of the `s3` block.

As a superadmin, open **Organization → Namespace backends → Configure backends** to select the allowed backends and the organization's default. An organization without a policy uses the platform backend, called `default`. Changes to the policy apply to new namespaces. Use [migration](../usage/namespace.md#migrate-a-namespace) to move an existing namespace.

```console
$> mottainai-cli namespace backends
$> mottainai-cli org namespace-backends acme --set default --set releases --default default
$> mottainai-cli org namespace-backends acme
```

On the same backend, tag, append, sync and clone use backend-side copies where available. Copies between backends stream through the server. With additional backends, use application quotas to account for files across backends. Filesystem quota providers apply to directories on the default backend.

## Dedicated S3 buckets

On either the default or a named S3 backend, configure `namespace_buckets` to make dedicated buckets available. Files use paths relative to the namespace root inside the bucket or its configured prefix.

| Mode | Lifecycle |
| --- | --- |
| Shared backend storage | The namespace uses the backend's bucket layout and its own namespace path. |
| `managed` | An organization manager creates a namespace whose bucket is created by Mottainai. Supply a bucket name or use `bucket_template`. The bucket must be new and is removed when the namespace is deleted. |
| `external` | The namespace uses a configured alias for an existing bucket or prefix. Mottainai manages namespace objects there and deletes them when the namespace is deleted. The bucket and its policies are managed externally. Use a dedicated prefix that contains only the namespace's files. External entries may not overlap. |

Dedicated buckets remain attached to their namespace. To move their contents, create a namespace on the destination backend and [sync the files](../usage/namespace.md#publish-or-synchronize-files).

## Symbolic links

Namespaces, storage and task artefacts support symbolic links to relative targets inside the same resource. The `dir` backend uses filesystem links. The S3 backend stores an empty object with the target in its `x-amz-meta-symlink` metadata. Inventory and archive operations preserve the link itself. Archive imports skip entries whose link targets escape the resource.

The file server returns HTTP 302 with `X-Mottainai-Symlink` and checks access again when the client requests the target URL. List endpoints with `?details=true` expose the link target alongside each entry's path and size so agents and CLI clients can recreate links locally. Tasks don't receive the links of a storage: [create them in the script](../usage/storage.md#symbolic-links-in-tasks).

## Quotas

Organization quotas apply by file area. Namespaces can have limits of their own. Exceeding an enforced limit returns HTTP 507. Set defaults for new quotas and apply explicit limits to existing resources.

```yaml
storage:
  quota:
    enable: true
    provider: app
    default_org: 200G
    default_namespace: 10G
    org_areas: [namespaces, storages, artefacts]
    rescan_sec: 600
```

{{< flow "Quota check on a write" >}}
- title: Incoming write
  detail: File upload, archive extraction or namespace copy.
- title: Applicable limit
  nodes:
    - Organization area quota.
    - Namespace quota where one exists.
- title: Enforcement
  nodes:
    - Within quota → write proceeds.
    - Over quota → API returns HTTP 507.
{{< /flow >}}

| Provider | Backend | Setup |
| --- | --- | --- |
| `app` | `dir`, `s3` | Mottainai counts bytes and periodically rescans the backend. |
| `zfs` | `dir` | Map each managed area to a root dataset with `zfs_datasets`. |
| `btrfs` | `dir` | Enable filesystem quotas. Each managed quota uses a subvolume. |
| `xfs` | `dir` | Enable XFS project quotas on the mount. Set `xfs_mountpoints` to override mount detection. |

ZFS and Btrfs need an empty directory or a new target for the first quota assignment. Nested accounting is provider-specific. For example, the application provider evaluates all quotas covering a key, while XFS enforces the project assigned to the file. S3 bucket limits can supplement application-level quotas when the object store supports them.

Organization managers can inspect area usage from **Organizations → your organization → Quotas**. Superadmins can set and remove organization-area limits from the same tab. Namespace readers can view usage on the namespace detail page, where an organization manager can set its limit. A limit of zero enables accounting without an enforced cap.

Use these CLI commands to inspect and set limits.

```console
$> mottainai-cli org quotas list acme
$> mottainai-cli org quotas set acme namespaces 200G
$> mottainai-cli namespace --org acme --project web quota show releases
$> mottainai-cli namespace --org acme --project web quota set releases 10G
```

## Publish behind a CDN

Use a public [namespace](../usage/namespace.md) to publish release files. The namespace backend and its settings determine what happens when clients request a canonical path such as `/namespace/acme/web/ns/releases/` or an alias such as `/direct/releases/`.

| Delivery | Browser request and response |
| --- | --- |
| Proxied | Mottainai serves the bytes and namespace cache headers. Point the CDN at the server and forward the full path, including the application prefix. |
| Presigned S3 | Mottainai checks access and returns HTTP 307 to a signed object URL. The client must be able to reach the signing endpoint. |
| Direct public S3 | Mottainai returns HTTP 307 to a public dedicated bucket URL. The bucket or CDN serves the bytes and controls their caching. |

### Cache proxied downloads

{{< flow "Public namespace delivery" >}}
- title: Download client
  detail: Requests a versioned file or release index.
- title: CDN
  detail: Serves fresh public content or revalidates it with the origin.
- title: Mottainai origin
  detail: Resolves the namespace and sets cache headers and ETag.
- title: dir or S3
  detail: Returns the bytes while Mottainai streams the response.
{{< /flow >}}

An example `cache` object for a namespace. Rules are evaluated in order against the file path starting with `/`. The first match overrides the namespace TTL, which otherwise falls back to `storage.namespace_cache_ttl`.

```yaml
cache:
  ttl: 86400
  immutable: false
  private: false
  rules:
    - pattern: '^/index\.json$'
      ttl: 0
    - pattern: '^/latest/'
      ttl: 30
```

- A zero TTL sends `no-cache`, so a cache revalidates before reuse. Forward `If-None-Match` and preserve `ETag` so clients can receive a 304. Allow range requests where your backend and CDN support them.
- Use long TTLs for versioned files and revalidation or a short TTL for mutable indexes. Set `immutable: true` only for namespaces whose positively cached files will keep the same bytes at the same URLs.
- Cache explicitly public namespace downloads only. Honor `Cache-Control: private` and bypass shared caches for API calls, authenticated downloads and signed redirects. If public content is withdrawn or an alias is repointed, purge the old CDN entries.
- For a proxied S3 origin, keep `presigned_ttl_sec: 0` on the namespace's backend and use the namespace's cache policy.

### Presigned S3 downloads and STS

Set `presigned_ttl_sec` on the relevant S3 backend to enable signed redirects. If clients reach S3 at a different address, set `presign_endpoint` to that host and optional port and set `presign_use_ssl` if its scheme differs. The public endpoint must route to the same S3 service and preserve the signed host. Treat each URL as a temporary download grant and bypass shared caches for these redirects.

Enable `sts.enable` and set `sts.role_arn` to sign with temporary role credentials. `sts.endpoint` can point at a separate STS endpoint. `sts.duration` defaults to `1h` and must exceed the presigned URL lifetime. If STS is unavailable, the server streams the object instead.

### Direct public S3 downloads

On an S3 backend, enable `namespace_buckets.public_direct`. For managed buckets, also enable `namespace_buckets.managed` and configure `public_url` as a client-reachable base URL, such as a CDN domain. The redirect targets `<public_url>/<bucket>/<file>`. Mottainai applies an anonymous read policy for objects in a managed public bucket.

For an external bucket, configure a public bucket or prefix under `namespace_buckets.external`. Merge this example into the S3 backend's settings after provisioning the bucket and its anonymous read access.

```yaml
namespace_buckets:
  public_direct: true
  external:
    site:
      bucket: downloads
      prefix: site
      public: true
      public_url: https://cdn.example.org/site
```

The entry's `public_url` points to the prefix itself, so a request for `index.html` redirects to `https://cdn.example.org/site/index.html`. Mottainai checks anonymous access when the feature is enabled, unless `verify_public` is false. Uploads and management requests still go through Mottainai. Configure cache headers and purging at the bucket or CDN for redirected downloads.

An organization manager can enable the redirect on a public namespace with a supported dedicated bucket. To make the namespace private, disable the redirect as part of the change. For an external bucket, also revoke public access at the object store or CDN if the objects should become private.

See the [configuration reference](configuration.md#file-storage-and-quotas) for every backend and quota key.
