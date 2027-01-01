---
title: "Keep virtual machines and maintain them"
linkTitle: "Persistent virtual machines"
---

A machine created [on request](vm-flavors.md) expires and disappears. A **persistent** machine stays: it keeps its disk, has no expiration and starts again after a restart of the host. See [the differences](../lifetimes.md#compare-them), also with a workspace that has a rootfs. Use it for build nodes that keep their caches, or for a workstation that you don't want to rebuild every day.

In this guide an operator creates two persistent machines. The Mottainai CI agent finds them by itself and shares the tasks between them, also while the operator reboots them. An AI client can use one of them, but can't modify it. An auditor sees everything that happens.

{{< modules "Who does what" >}}
columns: 3
nodes:
  - {id: o, title: "olga, operator", detail: [Creates and reboots, the machines], at: [1, 1]}
  - {id: a, title: mottainai-agent, detail: [Uses the machines, for the tasks], at: [1, 2]}
  - {id: i, title: assistant, detail: ["AI client: creates only", temporary machines], at: [1, 3]}
  - {id: h, title: pawaanpu-hostd, detail: ["Rules, states", and events], at: [2, 2], main: true}
  - {id: v1, title: builder-eb8363dd, detail: [Persistent], at: [3, 1]}
  - {id: v2, title: builder-fd829cf0, detail: [Persistent], at: [3, 2]}
  - {id: s, title: auditor, detail: [Receives the events], at: [3, 3]}
edges:
  - {from: o, to: h}
  - {from: a, to: h}
  - {from: i, to: h}
  - {from: h, to: v1}
  - {from: h, to: v2}
  - {from: h, to: s}
{{< /modules >}}

## 1. Prepare the host

You need the programs and the image of steps 1 and 2 of [Create virtual machines on request](vm-flavors.md#1-install-the-programs). For step 8, also install `dev-util/pawaanpu-events`. Work in a new directory with a copy of the image:

```console
$> mkdir -p ~/pawaanpu-fleet && cd ~/pawaanpu-fleet
$> cp ~/pawaanpu-flavors/pawaanpu.qcow2 .
$> pawaanpuctl pki -d pki ca
$> pawaanpuctl pki -d pki server hostd localhost 127.0.0.1
$> for user in olga mottainai-agent assistant auditor; do pawaanpuctl pki -d pki client $user; done
```

The system in the image must turn off when it receives the ACPI signal of the power button. The Alpine image of that guide already does.

## 2. Decide who can keep a machine

The right to create a persistent machine is separate from `flavors`. Give it to complete user names: wildcards aren't accepted.

```console
$> cat > hostd.yml <<EOF
public:
  address: 127.0.0.1
state_dir: $PWD/state
flavors:
  builder:
    type: qemu
    description: Alpine Linux for the builds
    qemu:
      image: $PWD/pawaanpu.qcow2
      cpus: 2
      memory: 768
  small:
    type: qemu
    description: Alpine Linux for short jobs
    qemu:
      image: $PWD/pawaanpu.qcow2
      cpus: 1
      memory: 512
vms:
  state_dir: $PWD/state/vms
  max_persistent: 4
  max_persistent_per_user: 2
manage:
  address: 127.0.0.1:8446
  cert: $PWD/pki/hostd.crt
  key: $PWD/pki/hostd.key
  client_ca: $PWD/pki/ca.crt
  access:
    - users: [olga]
      persistent: [builder]
    - users: [assistant]
      flavors: [small]
    - users: [auditor]
      guests: ["*"]
      actions: [events]
EOF
$> pawaanpu-hostd -c hostd.yml 2> hostd.log &
$> hostd=$!
```

| Setting | Meaning |
| --- | --- |
| `persistent` | The flavors that these users can create without an expiration. `flavors` is only for the temporary ones. |
| `state_dir` | Where the host keeps the events and the guests in drain. Default `/var/lib/pawaanpu-hostd`. |
| `vms.max_persistent`, `max_persistent_per_user` | How many persistent machines can exist, also when they're off. Default 4 and 2. |
| `vms.stop_timeout` | How long the host waits for a machine to turn off by itself. Default `1m`. |
| `actions: [events]` | Permission to read the events of the guests in `guests`. `"*"` doesn't include it. |

## 3. Create the machines

`--share` lets the agent enter:

```console
$> export PAWAANPU_HOST=localhost:8446 PAWAANPU_CA=pki/ca.crt
$> export PAWAANPU_CERT=pki/olga.crt PAWAANPU_KEY=pki/olga.key
$> pawaanpuctl guest create builder --persistent --share mottainai-agent
builder-fd829cf0
$> pawaanpuctl guest create builder --persistent --share mottainai-agent
builder-eb8363dd
$> pawaanpuctl guest create builder --persistent
ERROR: RESOURCE_EXHAUSTED: limit of 2 machines of the user reached
$> pawaanpuctl guest list
ID                STATE    HEALTHY  OWNER  EXPIRES  CPU     DISK         ACTIONS
builder-eb8363dd  running  true     olga   never    0.00/2  0.2/1.9 GiB  start,stop,reboot,drain,undrain,share,destroy
builder-fd829cf0  running  true     olga   never    0.00/2  0.2/1.9 GiB  start,stop,reboot,drain,undrain,share,destroy
```

The AI client can't do the same:

```console
$> assistant="--cert pki/assistant.crt --key pki/assistant.key"
$> pawaanpuctl $assistant guest create builder --persistent
ERROR: NOT_FOUND: flavor builder not found
$> pawaanpuctl $assistant guest create small --persistent
ERROR: PERMISSION_DENIED: persistent machines of the flavor small not permitted
```

The owner can enter a persistent machine and work in it like any other. Its disk is a complete copy of the image, so check the free space. Later changes to the image or to the flavor don't affect the machines that already exist.

## 4. Let the agent find the machines

Usually each machine is a runtime in the configuration of the agent. Here you write only the address of the host and the labels to look for. Every machine has the labels of its flavor, and `flavor` with its name:

```yaml
default-runtime: builders
runtimes:
  builders:
    host: localhost:8446
    select: {flavor: builder}
    wait: 30m
    tls: {cert: mottainai-agent.crt, key: mottainai-agent.key, ca: ca.crt}
```

Save it as `config.yml` in the `pawaanpu_config_dir` of the agent, together with the three files of `tls`. The tasks are normal tasks of type `pawaanpu`, with `remote: builders`. For each one, the agent asks the host for the list and takes the machine that is running fewer of its tasks:

```text
>> Selecting a virtual machine of the runtime builders on the host localhost:8446...
Using the virtual machine builder-eb8363dd
Runtime builders (builder-eb8363dd) workspace: ws-0b23591ae30bf6dc049d
```

When you create or remove a machine, you don't touch the agent: the next task sees the change.

## 5. Reboot without breaking the tasks

`stop` and `reboot` act immediately. `drain` first keeps the new work away and lets the current work end:

{{< modules "The states of a machine" >}}
columns: 3
nodes:
  - {id: d, title: drain, detail: ["No new work, until", someone runs undrain], at: [1, 1]}
  - {id: r, title: running, detail: [Accepts new work], at: [2, 1], main: true}
  - {id: s, title: stopped, detail: ["Off until start,", the disk remains], at: [3, 1]}
  - {id: dr, title: drain-reboot, detail: ["No new work, reboots,", then running again], at: [2, 2]}
edges:
  - {from: r, to: d, both: true}
  - {from: r, to: s, both: true}
  - {from: r, to: dr, both: true}
{{< /modules >}}

| Command | What happens | Afterwards |
| --- | --- | --- |
| `guest drain <id>` | Waits for the end of the connections. It never closes them. | The machine stays in `drain`, for example for an update by hand. Put it back with `undrain`. |
| `guest drain <id> --reboot` | Waits for the end of the connections, at most one hour or `--max-wait`. Then it reboots **anyway**. | The machine is available again by itself. |

While a task of 12 seconds runs on the first machine, Olga reboots both. `--detach` doesn't wait for the result:

```console
$> pawaanpuctl guest drain builder-eb8363dd --reboot --max-wait 30m --detach
builder-eb8363dd
$> pawaanpuctl guest list
ID                STATE         HEALTHY  OWNER  EXPIRES  CPU     DISK         ACTIONS
builder-eb8363dd  drain-reboot  true     olga   never    0.00/2  0.2/1.9 GiB  start,stop,reboot,drain,undrain,share,destroy
builder-fd829cf0  running       true     olga   never    0.00/2  0.2/1.9 GiB  start,stop,reboot,drain,undrain,share,destroy
$> pawaanpuctl guest drain builder-fd829cf0 --reboot --detach
builder-fd829cf0
```

The first task ends normally on its machine. A task that arrives now finds both in drain, waits, and continues on the first that returns:

```text
>> Selecting a virtual machine of the runtime builders on the host localhost:8446...
Waiting for a machine of the host localhost:8446: 2 drain-reboot
Waiting for a machine of the host localhost:8446: 1 drain-reboot, 1 starting
Using the virtual machine builder-fd829cf0
```

{{< sequence "A reboot during a task, with one machine" >}}
actors:
  - {id: o, title: olga, detail: pawaanpuctl}
  - {id: a, title: Agent, detail: Two tasks}
  - {id: h, title: pawaanpu-hostd, detail: State of the machine}
  - {id: v, title: Machine, detail: Persistent}
steps:
  - {from: a, to: v, text: Task 1 works}
  - {from: o, to: h, text: drain --reboot}
  - {from: a, to: h, text: "Task 2: which machine?"}
  - {from: h, to: a, text: drain-reboot, reply: true}
  - {from: v, to: a, text: Task 1 ends, reply: true}
  - {from: h, to: v, text: "No connections: reboot"}
  - {from: a, to: h, text: "Task 2: which machine?"}
  - {from: h, to: a, text: "running, certificate", reply: true}
  - {from: a, to: v, text: Task 2 works}
{{< /sequence >}}

The task fails with a clear message if no machine returns within `wait`, or immediately if none is going to return:

```text
no machine of the host localhost:8446 accepts new tasks: 2 stopped
```

Without `--detach`, `drain` returns when no one is connected, and `drain --reboot` when the machine is available again. For the whole host, use `--all`:

```console
$> pawaanpuctl guest drain --all
builder-eb8363dd
builder-fd829cf0
$> pawaanpuctl guest list
ID                STATE  HEALTHY  OWNER  EXPIRES  CPU     DISK         ACTIONS
builder-eb8363dd  drain  true     olga   never    0.00/2  0.2/1.9 GiB  start,stop,reboot,drain,undrain,share,destroy
builder-fd829cf0  drain  true     olga   never    0.00/2  0.2/1.9 GiB  start,stop,reboot,drain,undrain,share,destroy
$> pawaanpuctl guest undrain --all
```

## 6. Restart the host

Restart `pawaanpu-hostd`. It turns off the persistent machines cleanly, then starts them again:

```console
$> kill $hostd; wait $hostd
$> pawaanpu-hostd -c hostd.yml 2>> hostd.log &
$> hostd=$!
$> sleep 7; pawaanpuctl guest list
ID                STATE    HEALTHY  OWNER  EXPIRES  CPU     DISK         ACTIONS
builder-eb8363dd  running  true     olga   never    0.00/2  0.2/1.9 GiB  start,stop,reboot,drain,undrain,share,destroy
builder-fd829cf0  running  true     olga   never    0.00/2  0.2/1.9 GiB  start,stop,reboot,drain,undrain,share,destroy
```

The commands that were running are interrupted, so put the machines in drain first. A machine that you had stopped stays off, and one in `drain` stays in drain.

## 7. Let an AI client use a machine

Olga shares one machine with the AI client:

```console
$> pawaanpuctl guest share builder-eb8363dd assistant
```

With the `hosts` option of [`pawaanpu-mcp`](../mcp.md#virtual-machines-for-ai-clients), the machine appears in `vm_list` of the assistant:

```json
{"machines":[{"flavor":"builder","host":"host1","labels":{"flavor":"builder"},"persistent":true,"runtime_id":"builder-eb8363dd","shared_by":"olga","state":"running"}],"total":1}
```

The assistant can create workspaces and run commands in it. These are the answers to `vm_destroy`, and to `workspace_create` during a drain:

```text
PERMISSION_DENIED: the persistent machines can be used but not modified by this server
FAILED_PRECONDITION: the machine doesn't accept new workspaces: it's in drain, use another one
```

Two settings must agree before an AI client can create persistent machines: `persistent_vms: true` in `mcp.yml`, and a `persistent` rule on the host for the user of its certificate. With `persistent_vms: true`, the tools `vm_drain`, `vm_undrain` and `vm_power` also appear. Give the AI client a certificate of its own. With yours, it would have your rights.

## 8. Follow what happens

Everyone sees the events of their own machines:

```console
$> pawaanpuctl guest events
2026-12-30 11:43:01  vm.created        builder-fd829cf0  actor=olga  owner=olga  persistent
2026-12-30 11:43:08  vm.ready          builder-fd829cf0  actor=olga  owner=olga  persistent
2026-12-30 11:43:08  vm.created        builder-eb8363dd  actor=olga  owner=olga  persistent
2026-12-30 11:43:14  vm.ready          builder-eb8363dd  actor=olga  owner=olga  persistent
2026-12-30 11:43:43  vm.draining       builder-eb8363dd  actor=olga  owner=olga  state=drain-reboot  persistent  (reboot within 30m0s)
2026-12-30 11:43:43  vm.draining       builder-fd829cf0  actor=olga  owner=olga  state=drain-reboot  persistent  (reboot within 1h0m0s)
2026-12-30 11:43:49  vm.rebooting      builder-fd829cf0  actor=olga  owner=olga  persistent  (drain: without connections)
2026-12-30 11:43:57  vm.rebooting      builder-eb8363dd  actor=olga  owner=olga  persistent  (drain: without connections)
2026-12-30 11:43:57  vm.started        builder-fd829cf0  actor=olga  owner=olga  persistent  (drain: without connections)
2026-12-30 11:44:05  vm.started        builder-eb8363dd  actor=olga  owner=olga  persistent  (drain: without connections)
2026-12-30 11:44:21  vm.shared         builder-eb8363dd  actor=olga  owner=olga  member=assistant  persistent
```

Add `--follow` to wait for the new ones. The auditor sees the events of all the users, and can send them to another system with [`pawaanpu-events`](../events.md#follow-the-virtual-machines-of-a-host). This small receiver saves them in a file:

```console
$> openssl rand -hex 32 > webhook.secret
$> cat > events.yml <<EOF
runtime_ca: $PWD/pki/ca.crt
cert: $PWD/pki/auditor.crt
key: $PWD/pki/auditor.key
hosts:
  - {name: host1, address: "localhost:8446"}
state_dir: $PWD/events-state
sinks:
  - name: audit
    type: webhook
    url: http://127.0.0.1:9000/pawaanpu
    secret_file: $PWD/webhook.secret
    types: ["vm.*", "guest.*"]
EOF
$> cat > receiver.py <<'EOF'
import json
from http.server import BaseHTTPRequestHandler, HTTPServer

class Receiver(BaseHTTPRequestHandler):
    def do_POST(self):
        event = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        with open("audit.jsonl", "a") as f:
            f.write(json.dumps(event) + "\n")
        self.send_response(204)
        self.end_headers()

    def log_message(self, *args):
        pass

HTTPServer(("127.0.0.1", 9000), Receiver).serve_forever()
EOF
$> python3 receiver.py &
$> receiver=$!
$> pawaanpu-events -c events.yml 2> events.log &
$> events=$!
$> sleep 3; pawaanpuctl $assistant guest destroy builder-eb8363dd
ERROR: PERMISSION_DENIED: destroy of builder-eb8363dd not permitted
$> sleep 2; tail -n 1 audit.jsonl | jq '{id, source, type, subject, payload: .data.payload}'
{
  "id": "49f65629e7c9239d:21",
  "source": "pawaanpu://hosts/host1",
  "type": "io.mottainai.pawaanpu.vm.denied",
  "subject": "builder-eb8363dd",
  "payload": {
    "action": "destroy",
    "actor": "assistant",
    "flavor": "builder",
    "owner": "olga",
    "persistent": true,
    "reason": "PERMISSION_DENIED: destroy of builder-eb8363dd not permitted"
  }
}
```

A real receiver must also [check the signature](events.md) of the messages. This one accepts anything, but only from the same computer.

## 9. Remove everything

Stopping `pawaanpu-hostd` doesn't remove the persistent machines. Destroy them first:

```console
$> pawaanpuctl guest destroy builder-eb8363dd
$> pawaanpuctl guest destroy builder-fd829cf0
$> kill $events $receiver $hostd
$> cd && rm -r ~/pawaanpu-fleet
```

## Good to know

- **A drain is an agreement.** `mottainai-agent` and `pawaanpu-mcp` respect it. The owner can still enter with `pawaanpuctl`, to do the maintenance.
- **Commands without a connection:** the host counts connections, not processes. It doesn't see a command left in the background by a client that disconnected, and a reboot interrupts it.
- **AI clients:** `pawaanpu-mcp` keeps an unused connection for 10 minutes, so a drain can last that much longer.
- **Sudden end of the host:** the machines restart as after a power failure, with their disk. The event `vm.stopped` is missing: you see two `vm.started` in a row.
- **Turned off from inside:** a machine that runs `poweroff` becomes `stopped` and stays off until `guest start`.
- **Certificates:** the host renews those of a machine at every start. They last a year. The event `vm.certificate_expiring` arrives 30 days before the end: a reboot is enough. `--ttl` and `guest renew` are only for the temporary machines: here they are refused.

## If something doesn't work

| Symptom | What to check |
| --- | --- |
| `persistent machines of the flavor … not permitted` | The user needs a rule with `persistent`. `flavors` isn't enough. |
| `no machine found` in the log of the task | The labels of `select`, and that the machine is shared with the user of the agent's certificate. |
| `1 not reachable` in the log of the task | The machine is on but its daemon doesn't answer. Read its `console.log` in `state/vms/persistent/<id>`, and `console.log.1` for the older output. |
| `drain --reboot` takes a long time | Someone is still connected, for example with an open shell. The machine reboots at the end of `--max-wait`. |
| The machine takes a minute to turn off | It doesn't react to the power button. Install `acpid` or the equivalent in the image. |

## Next steps

- [All the settings of the host](../remote.md#create-virtual-machines), and the [list of the events](../events.md#follow-the-virtual-machines-of-a-host).
- [Set up the agent](../../setup/agents/pawaanpu.md#find-the-machines-of-a-host).
