---
title: "Secrets"
---

Use **Resources → Secrets** in the organization workspace to store credentials and set access rules. The **Linked to visible projects** view shows secrets available through your projects. Choose **My resources** to manage secrets you own. In the project's **Resources** tab, link the secret to the project, or grant the project read access from the organization's **Resource access** page. Delivery requires an ACL bound to the task's organization that grants access via its project, organization or visibility.

In the task editor's **Resources** step, add a secret and choose an environment variable or a file. The YAML form uses one destination per entry:

```yaml
secrets:
  - name: registry-token
    env: REGISTRY_TOKEN
  - name: deploy-key
    file: ssh/id_ed25519
```

File paths are relative to `MOTTAINAI_SECRETS_DIR`. The server validates environment names and rejects duplicate destinations and file traversal. For private source clones, set `privkey` to a secret name or ID holding an SSH key or `auth:<user>:<pass>`. The field rejects inline credentials.

The server stores task secret values in its metadata database, so apply any required encryption at rest to the database and its backups. At setup time the assigned agent receives a payload sealed with a per-task session key. The agent stages secret files in private temporary storage, injects them into the executor and removes them after use. SSH tasks also stage requested secret files in the remote task directory. Pawaanpu tasks keep them [in the memory of the node](../pawaanpu/secrets.md#secrets-of-mottainai-ci).

The agent masks qualifying values in task output. Masking works on chunks, so avoid printing credentials or relying on masking for values split across writes. Keep credentials out of task definitions and artefacts.
