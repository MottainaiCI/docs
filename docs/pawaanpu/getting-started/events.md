---
title: "Send the events to other systems"
linkTitle: "Notifications with events"
---

`pawaanpu-events` tells other systems what happens on your nodes: a command started, a build failed, a workspace was removed. In this guide it sends signed webhooks to a small receiver that you can read and change.

{{< modules "From the node to your systems" >}}
columns: 4
nodes:
  - {id: a, title: pawaanpuctl, detail: [Certificate of alice, Runs commands], at: [1, 1]}
  - {id: n, title: Node node1, detail: [Keeps the events], at: [2, 1]}
  - {id: e, title: pawaanpu-events, detail: [Certificate of events, Can't run commands], at: [3, 1], main: true}
  - {id: w, title: Receiver, detail: ["Your program,", chat or CI], at: [4, 1]}
edges:
  - {from: a, to: n}
  - {from: n, to: e, text: Events}
  - {from: e, to: w, text: HTTP}
{{< /modules >}}

This guide is complete: you don't need the previous ones. You can try it on **one computer** by copying the commands in order, in the same terminal. For real use, run each step on the machine that it names. The **Copy** button leaves out the prompt `$>` and the output.

## 1. Install the programs

The receiver of this guide needs Python 3, which most distributions already have. On Macaroni OS, for a test on one computer:

```console
$> sudo anise install dev-util/mottainai-pawaanpu dev-util/pawaanpuctl dev-util/pawaanpu-events app-misc/jq-bin
$> id mottainai-pawaanpu 2> /dev/null || sudo useradd --system --shell /sbin/nologin mottainai-pawaanpu
```

On another distribution, use [the binaries or the sources](../setup.md#install-the-programs) of Pawaanpu.

## 2. Create the certificates

`alice` runs commands, `events` only reads the events:

```console
$> mkdir -p ~/pawaanpu-events && cd ~/pawaanpu-events
$> pawaanpuctl pki -d pki ca
$> pawaanpuctl pki -d pki server server node1
$> pawaanpuctl pki -d pki client alice
$> pawaanpuctl pki -d pki client events
```

## 3. Prepare the node

```console
$> sudo install -d -m 0700 /etc/mottainai-pawaanpu/tls
$> sudo install -m 0644 pki/ca.crt pki/server.crt /etc/mottainai-pawaanpu/tls
$> sudo install -m 0600 pki/server.key /etc/mottainai-pawaanpu/tls
$> sudo tee /etc/mottainai-pawaanpu/config.yml > /dev/null <<'EOF'
agent:
  name: node1
policies:
  only-events:
    allow: [events.subscribe]
transports:
  vsock:
    enabled: false
  tcp:
    enabled: true
    bind_address: 127.0.0.1
    access:
      allowed: [alice, events]
      admins: [events]
      identities:
        - {name: events, policy: only-events}
execution:
  user: mottainai-pawaanpu
EOF
$> sudo systemctl restart mottainai-pawaanpu     # or rc-service mottainai-pawaanpu restart
```

This replaces the configuration of the daemon. If you already use it, add these settings to yours.

A client normally receives only the events of its own workspaces. `admins` lets `events` receive those of everyone, and the policy `only-events` prevents it from doing anything else.

## 4. Start a receiver

This program checks the signature of each message and prints it. The signature proves that the message comes from who knows the secret, and that nobody changed it:

```console
$> openssl rand -hex 32 > webhook.secret
$> cat > receiver.py <<'EOF'
import base64, hashlib, hmac, http.server, json, time

secret = open("webhook.secret").read().strip().encode()

class Receiver(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        id, sent = self.headers.get("Webhook-Id", ""), self.headers.get("Webhook-Timestamp", "0")
        digest = hmac.new(secret, f"{id}.{sent}.".encode() + body, hashlib.sha256).digest()
        expected = "v1," + base64.b64encode(digest).decode()
        valid = hmac.compare_digest(expected, self.headers.get("Webhook-Signature", ""))
        if not valid or abs(time.time() - int(sent)) > 300:
            print("REFUSED: wrong signature or old message", flush=True)
            self.send_response(401)
        else:
            event = json.loads(body)
            print(event["time"][11:19], event["type"].removeprefix("io.mottainai.pawaanpu."), event["subject"], flush=True)
            open("last.json", "wb").write(body)
            self.send_response(204)
        self.end_headers()

    def log_message(self, *args):
        pass

http.server.HTTPServer(("127.0.0.1", 8080), Receiver).serve_forever()
EOF
$> python3 receiver.py > receiver.log 2>&1 &
$> receiver=$!
```

## 5. Start pawaanpu-events

```console
$> cat > events.yml <<EOF
runtime_ca: $PWD/pki/ca.crt
cert: $PWD/pki/events.crt
key: $PWD/pki/events.key
runtimes:
  - id: node1
    endpoint: {transport: tcp, host: 127.0.0.1}
state_dir: $PWD/state
status: 127.0.0.1:9467
sinks:
  - name: receiver
    type: webhook
    url: http://127.0.0.1:8080/
    secret_file: $PWD/webhook.secret
    types: ["workspace.*", "execution.*"]
EOF
$> pawaanpu-events -c events.yml 2> events.log &
$> events=$!
$> sleep 2; curl -s http://127.0.0.1:9467/status | jq -c .
{"node1/receiver":{"connected":true,"queued":0,"delivered":0,"retries":0,"discarded":0,"gaps":0,"last_delivered":"0001-01-01T00:00:00Z"}}
```

| Setting | Meaning |
| --- | --- |
| `runtimes` | The nodes to follow. `id` must be the name in the certificate of the node, unless you set `server_name`. |
| `types` | The events to send. Without it, all of them. |
| `state_dir` | The position of each receiver, to continue from there after a restart. |

A receiver that isn't on the same computer needs an `https://` address.

## 6. Run some commands

As `alice`, one command that succeeds and one that fails:

```console
$> export PAWAANPU_ENDPOINT=tcp:127.0.0.1 PAWAANPU_SERVER_NAME=node1
$> export PAWAANPU_CERT=pki/alice.crt PAWAANPU_KEY=pki/alice.key PAWAANPU_CA=pki/ca.crt
$> ws=$(pawaanpuctl workspace create demo)
$> pawaanpuctl run $ws -- echo ok
ok
$> pawaanpuctl run $ws -- sh -c 'exit 3' || echo "exit code $?"
exit code 3
$> sleep 1; cat receiver.log
23:18:36 workspace.created ws-c51e4d4a3d55ca57b7e6
23:18:36 execution.started exe-2f177ad9db8736b93050
23:18:36 execution.exited exe-2f177ad9db8736b93050
23:18:36 execution.started exe-4b6bbf73be5cdfebc613
23:18:36 execution.exited exe-4b6bbf73be5cdfebc613
```

Look at a full message. It follows the CloudEvents 1.0 format:

```console
$> jq . last.json
{
  "specversion": "1.0",
  "id": "run-c212bc4b53b2a7ffc1a9:12",
  "source": "pawaanpu://runtimes/node1",
  "type": "io.mottainai.pawaanpu.execution.exited",
  "subject": "exe-4b6bbf73be5cdfebc613",
  "time": "2026-12-29T23:18:36.866799821Z",
  "datacontenttype": "application/json",
  "data": {
    "id": "run-c212bc4b53b2a7ffc1a9-12",
    "type": "execution.exited",
    "timestamp": "2026-12-29T23:18:36.866799821Z",
    "resource_id": "exe-4b6bbf73be5cdfebc613",
    "resource_type": "execution",
    "sequence": "12",
    "severity": "SEVERITY_WARNING",
    "session_id": "ses-c36999095d485e219165",
    "workspace_id": "ws-c51e4d4a3d55ca57b7e6",
    "execution_id": "exe-4b6bbf73be5cdfebc613",
    "payload": {
      "exit_code": 3
    }
  }
}
```

`exit_code` tells you that the build failed. The events contain names and identifiers, never the output of the commands or the values of the secrets.

## 7. Stop the receiver

{{< sequence "No event is lost" >}}
actors:
  - {id: n, title: Node, detail: Keeps the events}
  - {id: e, title: pawaanpu-events, detail: Knows the position}
  - {id: r, title: Receiver, detail: Stopped, then restarted}
steps:
  - {from: n, to: e, text: Event 1}
  - {from: e, to: r, text: Webhook refused}
  - {from: e, to: e, text: "Wait and try again, a little longer each time"}
  - {from: n, to: e, text: Event 2 waits in the queue}
  - {from: e, to: r, text: "Event 1, when the receiver is back"}
  - {from: r, to: e, text: 204, reply: true}
  - {from: e, to: r, text: "Event 2, in order"}
{{< /sequence >}}

Run a command while the receiver is down. The command isn't slowed down:

```console
$> kill $receiver
$> pawaanpuctl run $ws -- echo "nobody is listening"
nobody is listening
$> sleep 2; tail -n 1 events.log
{"time":"2026-12-29T23:18:38.748025231Z","level":"WARN","msg":"event not delivered","sink":"receiver","runtime":"node1","id":"run-c212bc4b53b2a7ffc1a9:15","attempt":2,"error":"dial tcp 127.0.0.1:8080: connect: connection refused"}
```

Start it again. The events arrive in order:

```console
$> : > receiver.log
$> python3 receiver.py >> receiver.log 2>&1 &
$> receiver=$!
$> until [ $(grep -c exited receiver.log) -ge 1 ]; do sleep 1; done
$> cat receiver.log
23:18:37 execution.started exe-60cfa6ee05462c710dc4
23:18:37 execution.exited exe-60cfa6ee05462c710dc4
```

The same happens if `pawaanpu-events` stops: at the next start, it continues from the position in `state_dir`.

```console
$> kill $events
$> : > receiver.log
$> pawaanpuctl run $ws -- echo "nobody is forwarding"
nobody is forwarding
$> pawaanpu-events -c events.yml 2>> events.log &
$> events=$!
$> until [ $(grep -c exited receiver.log) -ge 1 ]; do sleep 1; done
$> cat receiver.log
23:18:40 execution.started exe-1394fabfe1c2a02a5072
23:18:40 execution.exited exe-1394fabfe1c2a02a5072
```

A receiver can get the same event twice, for example if it stops before it answers. Ignore an `id` that you have already processed.

## 8. Check the signature

Send a false message, as someone without the secret would do:

```console
$> curl -s -o /dev/null -w '%{http_code}\n' -H 'Webhook-Id: 1' -H "Webhook-Timestamp: $(date +%s)" \
    -H 'Webhook-Signature: v1,AAAA' -d '{"type": "false"}' http://127.0.0.1:8080/
401
$> tail -n 1 receiver.log
REFUSED: wrong signature or old message
```

## 9. Read the logs

`pawaanpu-events` writes only what needs attention. The state is at the address `status`:

```console
$> jq -r '[.time[11:19], .level, .msg, .attempt] | map(select(. != null)) | join("  ")' events.log
23:18:37  WARN  event not delivered  1
23:18:38  WARN  event not delivered  2
$> curl -s http://127.0.0.1:9467/status | jq .
{
  "node1/receiver": {
    "connected": true,
    "queued": 0,
    "delivered": 2,
    "retries": 0,
    "discarded": 0,
    "gaps": 0,
    "last_delivered": "2026-12-29T23:18:41.033721287Z",
    "cursor": "run-c212bc4b53b2a7ffc1a9:21"
  }
}
```

| Message | Meaning |
| --- | --- |
| `event not delivered` | The receiver didn't accept it. `attempt` counts the attempts, and `error` explains why. |
| `event discarded` | The receiver answered that the message is wrong, for example with 400, so it isn't sent again. |
| `events of the runtime interrupted` | The connection with the node failed. It starts again by itself. |

## 10. Keep it running

```console
$> kill $events $receiver
$> sudo install -m 0644 pki/events.crt /etc/mottainai-pawaanpu/tls/events.crt
$> sudo install -o mottainai-pawaanpu -m 0600 pki/events.key /etc/mottainai-pawaanpu/tls/events.key
$> sudo chown mottainai-pawaanpu /etc/mottainai-pawaanpu/tls
$> sudo install -o mottainai-pawaanpu -m 0600 webhook.secret /etc/mottainai-pawaanpu/webhook.secret
$> sed "s#$PWD/pki#/etc/mottainai-pawaanpu/tls#; s#$PWD/state#/var/lib/pawaanpu-events#; s#$PWD/webhook#/etc/mottainai-pawaanpu/webhook#" events.yml | sudo tee /etc/mottainai-pawaanpu/events.yml > /dev/null
$> sudo systemctl enable --now pawaanpu@events     # or rc-update add pawaanpu-events; rc-service pawaanpu-events start
```

With systemd, read the log with `journalctl -u pawaanpu@events`. With OpenRC, it's in `/var/log/mottainai/pawaanpu-events.log`.

## 11. Remove everything

```console
$> sudo systemctl disable --now pawaanpu@events mottainai-pawaanpu     # or rc-service <name> stop
$> cd && rm -r ~/pawaanpu-events
```

This leaves the files in `/etc/mottainai-pawaanpu`.

## If something doesn't work

| Symptom | What to check |
| --- | --- |
| Nothing arrives, and `events.log` is empty | `types` must match the events, and `events` must be in `admins`. |
| `events of the runtime interrupted` | The node is running, and its name is in its certificate. |
| The receiver prints `REFUSED` | Both sides must use the same secret, and their clocks must agree within five minutes. |

## Next steps

- Send the events to [OpenTelemetry, NATS, MQTT or Kafka](../events.md#configure-a-sink): change `type` and `url` of the sink.
- Follow the nodes of a [relay](relay.md) or of a [host of virtual machines](hostd.md): use its address in `runtimes`.
