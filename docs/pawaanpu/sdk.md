---
title: "SDK, protocol and CI/CD"
---

Applications can use the Go SDK or generate a gRPC client from the definitions in `api/proto/v1`.

## Go SDK

```go
import pawaanpu "github.com/MottainaiCI/mottainai-pawaanpu/pkg/client"

func build(ctx context.Context) error {
	tls, err := pawaanpu.ClientTLS("alice.crt", "alice.key", "ca.crt", "")
	if err != nil {
		return err
	}
	client, err := pawaanpu.Dial(ctx,
		pawaanpu.Endpoint{Transport: "tcp", Host: "build1.example.org"},
		pawaanpu.Options{TLS: tls})
	if err != nil {
		return err
	}
	defer client.Close()

	ws, err := client.Workspaces.Create(ctx, pawaanpu.WorkspaceOptions{Name: "build"})
	if err != nil {
		return err
	}
	if err := client.Archives.Upload(ctx, ws.ID, "./sources", "sources"); err != nil {
		return err
	}
	run, err := client.Execution.Start(ctx, pawaanpu.ExecutionOptions{
		WorkspaceID: ws.ID, Command: []string{"make"}, WorkingDir: "sources"})
	if err != nil {
		return err
	}
	_, err = client.Logs.Copy(ctx, run.ID, os.Stdout, os.Stderr, nil)
	return err
}
```

To choose an [isolation profile](isolation.md#let-clients-choose), set `Isolation` in `WorkspaceOptions`. `ws.Isolation` describes the one in use.

The SDK renews the session and restores the connection of each plane. Logs and events continue from the last message received. Repeat a transfer if it was interrupted.

Starting an execution, creating a workspace and injecting a secret are safe to retry after a network failure. To retry from another process, pass the same key with `pawaanpu.WithIdempotencyKey`.

## gRPC protocol

1. Open a TLS 1.3 connection for each plane with the client certificate.
2. Call `SessionService.OpenSession`. The response contains the session ID, a token for each plane and the renewal token.
3. Send `x-pawaanpu-session` and `x-pawaanpu-token` as metadata on every other call. Use the token of the plane you are calling.
4. Call `RenewSession` before the session expires.

An upload is published only after the runtime receives the final `trailer` message with the checksum. For logs, resume with the last `next_offset`. For events, resume with the last cursor.

The [protocol reference](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/docs/protocol/README.md) describes transfers, errors and a Java client. The repository has complete examples in [Go](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/examples/go), [Python](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/examples/python), [TypeScript](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/examples/typescript) and [Rust](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/examples/rust) under [`integrations/examples`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/examples).

## CI/CD examples

The script [`integrations/examples/ci/pawaanpu-build.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/ci/pawaanpu-build.sh) uploads the sources, runs a command with live output, downloads the artefacts and cleans up, even if the job is cancelled.

```console
$> export PAWAANPU_ENDPOINT=tcp:build1.example.org
$> export PAWAANPU_CERT=ci.crt PAWAANPU_KEY=ci.key PAWAANPU_CA=ca.crt
$> BUILD_ARTIFACTS=dist BUILD_SECRETS=DEPLOY_TOKEN pawaanpu-build.sh make dist
```

| System | Example in the repository |
| --- | --- |
| Mottainai CI | [`pawaanpu` and `pawaanpu-vm` task types](../setup/agents/pawaanpu.md) |
| GitLab CI | [`integrations/gitlab/gitlab-ci.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/gitlab/gitlab-ci.yml) |
| GitHub Actions | [`integrations/github-actions`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/github-actions) |
| Jenkins | [`integrations/jenkins/Jenkinsfile`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/jenkins/Jenkinsfile) |
| OpenTofu | [`integrations/opentofu/main.tf`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/opentofu/main.tf) |
| Ansible | [`integrations/examples/ansible/playbook.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/ansible/playbook.yml) |
| lxd-compose, ssh-compose | [Installation in containers and on hosts with SSH](getting-started/compose.md) |

Adapt the definitions to your installation. Create one certificate for each project and give it a [policy](access.md#policies) with only the operations the build needs.
