---
title: "Authentication setup"
---

The dashboard signs in through the Mottainai API. Local authentication checks a password stored as a hash, LDAP verifies it against a directory, and OAuth delegates authentication to a forge. Once signed in, all three use a Mottainai session and the roles stored in Mottainai.

## Local accounts

With no providers configured, local authentication is enabled. To make it explicit, add this to the server YAML.

```yaml
auth:
  providers:
    - name: local
      type: local
      label: Mottainai account
```

{{< flow "Local sign-in" >}}
- title: Dashboard
  detail: Submits a username and password to the API.
- title: Local provider
  detail: Verifies the password against the account in the metadata database.
- title: Mottainai session
  detail: The API issues a session cookie after a successful check.
{{< /flow >}}

[Bootstrap a superadmin](_index.md#create-the-first-superadmin) on a fresh instance. A superadmin can create local users in **Users**. Self-registration requires the local provider, the runtime signup policy and a dashboard built with signup enabled. Registration checks a CAPTCHA and asks the user to confirm the new password.

## LDAP directory

Use a read-only service account to find entries and map their attributes. This example uses LDAPS and keeps local login available for the bootstrap account. Replace the sample bind password in the deployed configuration and restrict access to that file.

```yaml
auth:
  providers:
    - name: local
      type: local
    - name: corporate
      type: ldap
      label: Corporate directory
      auto_create: true
      link_by_email: false
      ldap:
        url: ldaps://ldap.example.org:636
        ca_cert_file: /etc/mottainai/ldap-ca.pem
        bind_dn: "cn=mottainai,ou=services,dc=example,dc=org"
        bind_password: "REPLACE_WITH_BIND_PASSWORD"
        base_dn: "ou=people,dc=example,dc=org"
        user_filter: "(&(objectClass=person)(uid=%s))"
        attr_username: uid
        attr_email: mail
        attr_name: cn
```

For StartTLS, use an `ldap://` URL and set `start_tls: true`. The user filter substitutes an escaped username for `%s`. Select **Corporate directory** on the sign-in form and enter the directory credentials.

{{< flow "LDAP search and user bind" >}}
- title: API receives credentials
  detail: The selected LDAP provider opens a TLS connection.
- title: Directory search
  detail: The service account searches under the configured base DN.
- title: User bind
  detail: The directory verifies the supplied password against the entry DN.
- title: Mottainai account
  detail: Resolve or provision the account, then issue the session.
{{< /flow >}}

`auto_create: true` provisions a standard account at first login. Roles and memberships are assigned in Mottainai. Keep `link_by_email` disabled when users can control or change the directory email attribute without verification.

## OAuth apps

Register an OAuth app on GitHub, Gitea or Forgejo. Configure the exact callback URL through the dashboard proxy. This example serves the dashboard at the root of `ci.example.org`. If it is served at `/ci/`, include that prefix before `/api/v1` in the callback.

```yaml
auth:
  providers:
    - name: local
      type: local
    - name: github
      type: github
      label: GitHub
      auto_create: true
      link_by_email: false
      oauth:
        client_id: "REPLACE_WITH_CLIENT_ID"
        client_secret: "REPLACE_WITH_CLIENT_SECRET"
        callback_url: https://ci.example.org/api/v1/auth/oauth/github/callback
```

For GitHub Enterprise, set `oauth.url` to the forge URL and `oauth.api_url` to its API base. For Gitea or Forgejo, use that provider type and set `oauth.url`. For example, a provider named `team-forge` with `type: forgejo` and `oauth.url: https://forge.example.org` takes the callback path `/api/v1/auth/oauth/team-forge/callback`. The provider name in the path is the configured `name`.

{{< flow "OAuth authorization code flow with PKCE" >}}
- title: Start sign-in
  detail: The Mottainai API stores state and a PKCE verifier.
- title: Authorize at the forge
  detail: The browser signs in and returns with an authorization code and state.
- title: Complete the callback
  detail: The API verifies state, exchanges the code and looks up the forge identity.
- title: Mottainai session
  detail: The API resolves the local account and returns the browser to the dashboard.
{{< /flow >}}

For LDAP and OAuth, the server first looks for a previously linked identity. If enabled, `link_by_email` can link an existing account with the same email, then `auto_create` can provision a new account. Users can also connect an OAuth identity from **Connected accounts** while signed in. Set `link_only: true` to make the provider available for account linking only.

The OAuth app here handles user identity. Configure [GitHub App repository automation](../usage/integrations.md#connect-a-github-app) separately. See [Dashboard and proxy](dockercompose.md#prefixes-and-https) and [Sessions and CORS](../usage/accounts.md#sessions-and-cors) for HTTPS, cookies and reverse proxies.
