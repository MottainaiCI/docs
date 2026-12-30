---
title: "Webhooks and integrations"
---

Use **Resources → Webhooks** in the organization workspace to view hooks linked to visible projects or open **My resources** to manage your own hooks. Organization managers use **Organization → SCM integrations** to connect GitHub, GitLab, Gitea or Forgejo repositories to projects. **Connected accounts** manages your personal OAuth identities.

## Configure a webhook

### Prepare Mottainai

1. Open **Webhooks → New webhook**, choose the forge and save the hook.
2. Open **Delivery settings**. Copy the **Payload URL** and use **Show secret** to copy the generated secret. The URL ends with `/api/v1/hooks/<webhook-url-id>/<forge>`. Keep the application prefix if your server uses one. When hooks run on a separate listener, use its publicly reachable HTTPS base URL.
3. Open **Organizations → your organization → your project → Resources** and link the webhook. This link determines the run's destination project.
4. Either store a definition with **Set task** or **Set pipeline**, or commit a definition at the repository root as `.mottainai.yaml` or `.mottainai-pipeline.yaml`. The corresponding `.json` files also work. A stored definition takes precedence over its repository counterpart. **Use repository task** and **Use repository pipeline** remove the corresponding stored definition.

For a first test, commit this as `.mottainai.yaml` and ensure the organization has an agent listening on its configured webhook queue:

```yaml
name: Verify webhook delivery
type: docker
image: alpine:3.21
entrypoint: [/bin/sh, -c]
script:
  - echo "Received repository event"
```

For repository webhooks, Mottainai obtains the source and commit from the event and the queue from the server policy `system.webhook.default_queue`. Set **Clone credentials** to the name or ID of a suitable Mottainai secret if the server needs credentials to read the repository. See [runtime policies](../setup/configuration.md#runtime-policies) for `system.webhook` and `system.webhook.pull_request`.

### GitHub repository settings

1. Open the repository as an administrator. Go to **Settings → Webhooks → Add webhook**.
2. Paste the GitHub URL from Mottainai into **Payload URL**, select `application/json` in **Content type** and paste the Mottainai **Secret**.
3. Keep SSL verification enabled. Start with **Just the push event**. For pull requests, choose **Let me select individual events**, select **Pull requests** along with **Pushes** if needed, and enable pull-request processing in Mottainai.
4. Keep **Active** checked and save with **Add webhook**.

{{< doc-image "images/webhooks/github-add-webhook.png" "GitHub Add webhook form showing Payload URL, application/json, Secret, SSL verification and event selection." "1633" "1040" >}}
GitHub's **Add webhook** form. Replace the example URL with the one from Mottainai. [Screenshot source: Dify GitHub trigger guide](https://marketplace.dify.ai/plugin/langgenius/github_trigger)
{{< /doc-image >}}

GitHub sends a `ping` when you add the hook. Push a commit containing the example definition to test run creation. In **Settings → Webhooks**, open the hook and inspect the push under **Recent deliveries**. Mottainai validates the `X-Hub-Signature-256` signature using the shared secret. [GitHub webhook setup](https://docs.github.com/en/webhooks/using-webhooks/creating-webhooks) · [Viewing GitHub deliveries](https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/viewing-webhook-deliveries)

### GitLab project settings

1. Open the project as a Maintainer or Owner. Go to **Settings → Webhooks → Add new webhook**.
2. Paste the GitLab URL from Mottainai into **URL**. Paste the Mottainai **Secret token** into GitLab's **Secret token** field. This Mottainai receiver authenticates the `X-Gitlab-Token` header. On GitLab releases that also show a **Signing token** field, use **Secret token** for this receiver.
3. Under **Trigger**, start with **Push events**. Select **Tag push events**, **Merge request events** or **Issues events** only as needed. Merge requests also require server-side enablement.
4. Keep **Enable SSL verification** enabled and save with **Add webhook**.

{{< doc-image "images/webhooks/gitlab-webhook-settings.png" "GitLab Webhooks settings showing the URL, Secret token and Push events fields." "1788" "876" >}}
GitLab's webhook form showing the **Secret token** field and **Push events** trigger. Labels and layout can vary by version. [Screenshot source: GitLab webhook walkthrough](https://root3200.github.io/posts/Gitlab-to-confluence/)
{{< /doc-image >}}

Use the hook's **Test** action for a supported event when available, or push a commit containing the definition. Open the hook's **Recent events** to inspect the request and response. [GitLab webhook setup and testing](https://docs.gitlab.com/user/project/integrations/webhooks/)

### Verify the delivery and the run

Check **Tasks** or **Pipelines** inside the linked Mottainai project after the forge delivers the event. Delivery and run creation are separate. A `202 Accepted` means Mottainai accepted the event for background processing. The repository checkout and definition lookup happen afterward.

| Symptom | What to check |
| --- | --- |
| The forge cannot reach the endpoint | Check the public URL, application prefix, HTTPS certificate and routing to the webhook listener. |
| Mottainai responds with `401` | Check that the copied secret matches and that a reverse proxy forwards the forge's authentication header. |
| Mottainai responds with `404` | Check the webhook ID, the forge suffix and the target listener. |
| The delivery is accepted but no run appears | Check the server logs, project link, repository clone credentials and availability of the run definition on the delivered ref. Check the webhook's **Event filter**. An empty filter accepts supported refs. |
| A run appears but remains queued | Check `system.webhook.default_queue` and verify that the scheduler and an eligible agent monitor that queue. |

GitHub and GitLab ignore unsupported events through the webhook receiver, and deleted references or closed pull requests can also be ignored. Gitea and Forgejo support branch pushes, tag creation and pull requests using their HMAC-SHA256 signatures. The forge namespace on task environment variables identifies the source, for example `GITHUB_EVENT_*` or `GITLAB_EVENT_*`. Configure the server's forge token options if you also want commit status reporting.

## SCM integrations

Organization managers can map forge repositories to projects from **SCM integrations** in the organization workspace. These connections handle delivery, private repository checkout and result reporting. An OAuth identity provider can identify the author of an event. Configure `storage.encryption_key` to store the integration credentials.

After checkout, integrated webhooks look for `.mottainai` or `.mottainai-pipeline` on the event's source ref. Use the project's **Repositories** tab or the CLI to run [repository workflows](repositories.md) defined in the project configuration.

Events run as the linked author when that account has project access. Other events can use the integration or connection manager's identity, subject to project access and `system.webhook.internal_only`.

## Connect a GitHub App

1. Set `storage.encryption_key` on all relevant server instances so the server can store GitHub App credentials.
2. As an organization manager, open **SCM integrations** in the organization workspace. Create a GitHub App from a manifest or import an existing one.
3. Complete the browser setup through the public URL configured as `web.application_url`, then connect an installation from the integration.
4. Map installed repositories to projects. Optionally add a ref filter to a mapping.

When importing, use the displayed webhook, setup and callback URLs. Enable user authorization during installation. Configure read access to contents, metadata and pull requests, write access to checks and statuses, and the push and pull request events. For GitHub Enterprise, configure the instance web and API URLs and its identity provider.

The agent receives a repository-scoped read token for checkout and Mottainai publishes results as GitHub Check Runs. Removing a repository from an installation removes its mapping.

## Connect Gitea, Forgejo or GitLab

1. In the organization's **SCM integrations** page, choose **New Gitea**, **New Forgejo** or **New GitLab**.
2. Enter the forge **Instance URL** and **Access token**. GitLab defaults to `https://gitlab.com`. Optionally enter the **OAuth provider for author identities** for that instance and supply a **Read-only clone token** and **Clone username** for checkout.
3. Open an entry under **Namespaces**, select **Repositories**, map each repository to its Mottainai project and save. You can apply a ref filter such as `refs/heads/main`.

| Provider | Required token access | Webhook authentication |
| --- | --- | --- |
| Gitea, Forgejo | `read:user`, `read:organization`, `write:repository` and admin access to the mapped repositories. | HMAC-SHA256 via `X-Gitea-Signature` or `X-Forgejo-Signature`. |
| GitLab | `api` on a personal access token or on a group access token with Maintainer access. | `X-Gitlab-Token`. |

Mottainai generates the webhook secret and creates the webhook when you save the mapping. Removing a mapping removes its webhook. A repository rename preserves the mapping through the forge's repository ID. The integration publishes commit statuses using the access token. **Manage provider token** opens the forge's token settings, and **Edit** rotates stored credentials. For Gitea and Forgejo, put the Mottainai hostname in the forge's `[webhook] ALLOWED_HOST_LIST` when Mottainai is reachable only on a private address.

```console
$> mottainai-cli org integrations create acme forgejo --set url=https://codeberg.org --set-file token=forgejo.token
$> mottainai-cli org integrations connections acme forgejo INTEGRATION_ID
$> mottainai-cli org integrations map acme forgejo INTEGRATION_ID acme-git acme-git/site=web
```

In the final command, `acme-git` is the namespace and `web` is the Mottainai project. Use the numeric namespace ID shown by `connections` for GitLab, including subgroups.
