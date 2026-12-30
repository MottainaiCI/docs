---
title: "Dashboard and proxy"
---

The dashboard is a separate application. From the dashboard checkout, use Node.js 24 LTS and run:

```console
$> npm ci
$> npm run build
$> API_URL=http://127.0.0.1:9090 npm start
```

Open <http://localhost:3000/>. For development, run `API_URL=http://127.0.0.1:9090 npm run dev` and open <http://127.0.0.1:30000/>. The production proxy serves `build/` and forwards API and file requests to the configured server. Include the server's base path in `API_URL` when it runs under one.

## Containers and Compose

Build the dashboard image from its checkout:

```console
$> docker build -t mottainai-dashboard .
```

Add the dashboard to the same Compose project as the server. In this example the API service is named `mottainai`:

```yaml
services:
  dashboard:
    image: mottainai-dashboard
    environment:
      API_URL: http://mottainai:9090
    ports:
      - "127.0.0.1:3000:3000"
```

Use a server image that supports `daemon`. If an existing Compose file uses `command: ["web"]`, update it to `command: ["daemon"]` for the new server. Configure MongoDB or ArangoDB for metadata. For an S3-compatible file backend, the server checkout has a MongoDB and S3 deployment example under `contrib/docker-compose/`.

## Prefixes and HTTPS

- Set the same `APP_PREFIX`, such as `/ci/`, at build and proxy startup. For containers, pass it as a build argument. The browser then opens the dashboard at that prefix.
- Use the dashboard's public URL for OAuth callbacks. For example, with `/ci/` and an OAuth provider named `github`, use `https://dashboard.example.org/ci/api/v1/auth/oauth/github/callback`.
- Expose the integration callbacks through the public URL configured as `web.application_url` for [GitHub App setup](../usage/integrations.md).
- When an additional reverse proxy changes the public scheme or host, add the dashboard's exact public origin to `web.access_control_allow_origin` on the server. The dashboard proxy maps same-origin writes to the upstream origin.
- Serve the dashboard over HTTPS when using a Secure session cookie. See [sessions and CORS](../usage/accounts.md#sessions-and-cors) for direct cross-origin deployments.

| Dashboard setting | Purpose |
| --- | --- |
| `API_URL` | Server base URL, defaults to `http://localhost:9090`. Change it at proxy startup without rebuilding. |
| `APP_PREFIX` | Dashboard URL prefix, defaults to `/`. |
| `SIGNUP_ENABLE` | Set to `false` at build time to hide signup. Also accepted as a Docker build argument. |
| `HOST`, `PORT` | Proxy listen address and port, defaults to `0.0.0.0:3000`. |
| `PROXY_DEBUG` | Log forwarded request methods, paths and outcomes. |
| `STATIC_DIR` | Override the directory containing the built UI. |
| `USE_SSL`, `PRIVATE_KEYFILE`, `CERT_FILE` | Enable HTTPS on the Node proxy and provide its PEM key and certificate. |
| `INSECURE` | Disable upstream TLS certificate verification when explicitly set to `true`. |

To learn how to use it, take the [tour of the dashboard](../usage/dashboard.md).
