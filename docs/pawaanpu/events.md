---
title: "Event forwarding"
---

`pawaanpu-events` reads the events of the runtimes and sends them to other systems. Messages use the CloudEvents 1.0 JSON format.

For a complete example with its logs, follow [Send the events to other systems](getting-started/events.md).

On Macaroni OS, install it with `sudo anise install dev-util/pawaanpu-events`. For another distribution, see [Install the programs](setup.md#install-the-programs).

```json
{
  "specversion": "1.0",
  "id": "run-cf77e8a7ab1ccfec0aaa:42",
  "source": "pawaanpu://runtimes/build-1",
  "type": "io.mottainai.pawaanpu.execution.exited",
  "subject": "exe-f3f7b0759a7748d660b4",
  "time": "2026-12-29T08:44:25.85Z",
  "datacontenttype": "application/json",
  "data": {}
}
```

{{< flow "From a run to your systems" >}}
- title: Runtime
  detail: Records what happens to workspaces, executions and transfers.
- title: pawaanpu-events
  detail: Reads the events, filters them by type and remembers the position.
- title: Sinks
  detail: Receive each event at least once.
  nodes:
    - Webhook or OpenTelemetry
    - NATS, MQTT or Kafka
{{< /flow >}}

## Configure a sink

```yaml
runtime_ca: /etc/mottainai-pawaanpu/tls/ca.crt
cert: /etc/mottainai-pawaanpu/tls/events.crt
key: /etc/mottainai-pawaanpu/tls/events.key
runtimes:
  - id: build-1
    endpoint: {transport: tcp, host: build1.example.org, server_name: build1.example.org}
state_dir: /var/lib/pawaanpu-events
sinks:
  - name: ci
    type: webhook
    url: https://ci.example.org/hooks/pawaanpu
    secret_file: /etc/mottainai-pawaanpu/webhook.secret
    types: ["execution.*"]
```

`server_name` is the name on the runtime certificate. It defaults to the `id`. The client certificate receives only the events of its own resources. To receive all of them, add its name to `access.admins` on the runtime. The `events.subscribe` permission is enough.

| Type | Delivered when | Authentication |
| --- | --- | --- |
| `webhook` | The receiver answers with 2xx | HMAC signature, bearer token or client certificate |
| `otlp` | The collector answers with 2xx | Bearer token or client certificate |
| `nats` | JetStream confirms, or the server receives it | User, token or client certificate |
| `mqtt` | The broker confirms with QoS 1 | User or client certificate |
| `kafka` | All replicas confirm | SASL SCRAM-SHA-512 or client certificate |

## Follow the virtual machines of a host

[`pawaanpu-hostd`](remote.md#create-virtual-machines) has events too: who created a machine, who rebooted it, who was refused. Add the host, next to the runtimes or in place of them:

```yaml
hosts:
  - name: host1
    address: host1.example.org:8446
sinks:
  - name: audit
    type: webhook
    url: https://audit.example.org/pawaanpu
    secret_file: /etc/mottainai-pawaanpu/webhook.secret
    types: ["vm.*", "guest.*"]
```

The client certificate receives the events of its own machines. To receive those of everyone, give its user a rule with `actions: [events]` and `guests: ["*"]` on the host. The `source` is `pawaanpu://hosts/host1`. The first start also sends the older events that the host still has.

| Event | When |
| --- | --- |
| `vm.created`, `vm.ready`, `vm.failed` | The creation starts, ends or fails |
| `vm.renewed`, `vm.removed` | The expiration moves with [the certificate of the machine](lifetimes.md#how-a-renewal-works), or the machine disappears. `reason` tells why. |
| `vm.shared`, `vm.unshared` | A user can enter, or not anymore. In `vm.unshared`, `state` is `revoked`, or `revocation_pending` if [the machine didn't confirm](getting-started/vm-flavors.md#if-the-machine-doesnt-confirm). |
| `vm.access_revoked` | A pending revocation is completed |
| `vm.draining`, `vm.undrained` | A drain starts or is cancelled |
| `vm.rebooting`, `vm.stopped`, `vm.started`, `vm.paused`, `vm.resumed` | The machine changes state |
| `vm.certificate_expiring` | 30 days before the certificates of a persistent machine expire. Reboot it. |
| `vm.denied` | A request was refused. Identical requests give at most one event a minute. |
| `guest.discovered`, `guest.changed`, `guest.lost` | The `discovery` command finds, changes or loses a guest |

The payload has the `actor`, who did it, and the `owner` of the machine. Without `actor`, the host did it. For a complete example, see [Follow what happens](getting-started/persistent-vms.md#8-follow-what-happens).

## Follow the isolation profiles

The runtimes send an event for each [change of a profile](isolation.md#change-the-profiles-without-a-restart). Add `isolation.*` to the `types` of a sink:

| Event | When |
| --- | --- |
| `isolation.created`, `isolation.updated`, `isolation.removed` | A profile changes. `author` is the client and `changed` lists the options. |
| `isolation.rolledback` | A profile returns to another rootfs. `revision` and `previous` are the numbers, `sha256` identifies the archive. |
| `isolation.draining`, `isolation.undrained` | A drain starts or ends. `clean` and `remove` say what happens to the workspaces. |
| `isolation.failed` | An upload wasn't applied, or a workspace can't be removed. `error` tells why. |
| `workspace.destroyed` with a `reason` | A cleaning removed the workspace |

Only administrators receive the events `isolation.*`. The identity of `pawaanpu-events` must be one of them.

## Handle duplicates and gaps

Events arrive in order and at least once. Ignore an event whose `id` you have already processed. If a sink is unavailable for so long that events expire on the runtime, it receives a message of type `io.mottainai.pawaanpu.gap`. A slow sink never slows down an execution.

## Verify a webhook

Webhooks follow the Standard Webhooks headers `Webhook-Id`, `Webhook-Timestamp` and `Webhook-Signature`. The signature is `v1,` followed by the Base64 HMAC-SHA256 of `<id>.<timestamp>.<body>`, with the content of `secret_file` as the key. Check the signature and refuse old timestamps. The repository has a sample receiver in [`integrations/examples/webhook`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/examples/webhook).
