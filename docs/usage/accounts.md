---
title: "Accounts and API tokens"
---

## Sign in and link identities

**Sign in** offers the authentication providers configured on your server. Local signup requires a CAPTCHA and password confirmation. With LDAP, sign in with directory credentials. `auto_create` provisions an account on first login and `link_by_email` can match an existing account.

| Provider | Use |
| --- | --- |
| Local | Account and password stored by the server. Enabled by default when no providers are configured. |
| LDAP | Directory lookup and password bind. Supports TLS and StartTLS. |
| GitHub, Gitea, Forgejo | OAuth sign-in or account linking. GitHub Enterprise is supported with its own URLs. |

Use the sidebar account link to open **My profile**. Open **Connected accounts** to connect or disconnect identity providers. Providers configured with `link_only` are available for identity linking. Local users can change their own password from their profile or with `mottainai-cli user password`. User creation and administrative edits require a superadmin. The server prevents deleting or demoting the last superadmin.

See [Authentication setup](../setup/authentication.md) for local, LDAP and OAuth configuration and sign-in flows.

## User directory

The **Users** directory supports search and pagination. Superadmins can list all users. Organization managers can list users in the organizations they manage. Community mode includes other users as directory entries with their IDs and usernames. Regular members can view their own profile and see their organization managers through the organization. Scoped tokens can access users allowed by their scope and omit the community directory.

Usernames are unique on the server. Role assignments, resource access rules, launcher ownership transfers and audit filters accept usernames or user IDs. The console suggests visible usernames as you type.

## User API tokens

Open **API tokens → New token**. Choose a personal, organization or project scope and read-only or read-write access. Set an expiration and copy the key shown after creation.

A scoped token acts inside its organization or project with the owner's permissions and omits superadmin access. Read-only tokens accept `GET`, `HEAD` and `OPTIONS`. The console shows status, expiration and last use. Renewing a token extends its validity without changing the key. The server applies `web.token_default_ttl` and `web.token_max_ttl` when configured.

```console
$> mottainai-cli token create --name ci --org acme --project web --access read --expires 90d
$> mottainai-cli token list
$> mottainai-cli token renew TOKEN_ID --expires 30d
```

For raw API requests, send `Authorization: token <key>`. To register a worker, use an [agent token](../setup/agent-ephemeral.md#register-an-agent).

## Sessions and CORS

The dashboard uses an encrypted, signed `MottainaiSession` cookie with `HttpOnly` and `SameSite=Lax` by default. Share `web.session_key` among server replicas to preserve sessions across requests and restarts. `web.session_max_age` defaults to 14 days.

For direct cross-origin browser requests, list exact allowed origins in `web.access_control_allow_origin`. Wildcard CORS does not allow credentials. For a dashboard on a different site, cookie use requires HTTPS and `web.session_same_site: none`, and the browser must allow the cookie. Writes authenticated by a session are checked against the allowed origin or referer.

Registration CAPTCHA state lives in memory. Configure sticky sessions for signup when multiple replicas serve requests. See [Dashboard and proxy](../setup/dockercompose.md) for prefix and callback configuration.
