---
title: "Launch containers from an isolated workspace"
linkTitle: "J. Workspaces"
---

Permit to a job to launch containers in the cluster, without the rights of the administrator.

You need the [cluster](cluster.md) with the network `web`. `mottainai-pawaanpu` is already on each node, with the profiles of [`config.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/config.yml).

{{< modules "Three uses of the same daemon" >}}
columns: 3
nodes:
  - {id: a, title: alice, detail: [pawaanpuctl], at: [1, 2]}
  - {id: d, title: mottainai-pawaanpu, detail: [In each node], at: [2, 2], main: true}
  - {id: m, title: Without a profile, detail: [root on the node, "maintenance, ovn-node check"], at: [3, 1]}
  - {id: l, title: Profile incus, detail: ["Only the API of Incus,", with a restricted certificate], at: [3, 2]}
  - {id: b, title: Profile build, detail: [No network, "256 MiB, 1 cpu"], at: [3, 3]}
edges:
  - {from: a, to: d, text: vsock}
  - {from: d, to: m}
  - {from: d, to: l}
  - {from: d, to: b}
{{< /modules >}}

A job of your CI must launch containers, but not administer the cluster. Two limits work together:

- **The profile `incus`** of Pawaanpu: the command isn't root, doesn't see the files and the socket of Incus on the node, and from the network reaches only the port 8443 of the three nodes.
- **A certificate restricted to a project** of Incus: it doesn't see the other containers, and can use only the network `web`.

These are the two profiles, in the configuration of the daemon on each node:

```yaml
transports:
  vsock:
    enabled: true
    access:
      isolation_allowed: [build, incus]
isolation_profiles:
  # To compile or to execute programs that don't administer the cluster.
  build:
    network: none
    limits: {memory: 256MiB, cpu_millis: 1000, pids: 128}
  # Only the API of Incus, through the proxy of the daemon.
  incus:
    network: proxy
    proxy:
      allow_private: ["10.78.0.11:8443", "10.78.0.12:8443", "10.78.0.13:8443"]
    limits: {memory: 256MiB, cpu_millis: 1000, pids: 128}
```

They aren't the profiles of Incus, that describe the instances: these describe what a command of a workspace can use. See [the isolation profiles](../../security.md).

{{< sequence "A container from an isolated workspace" >}}
actors:
  - {id: a, title: alice, detail: pawaanpuctl}
  - {id: w, title: Workspace, detail: Profile incus}
  - {id: p, title: Proxy, detail: mottainai-pawaanpu}
  - {id: l, title: Incus, detail: Project ci}
steps:
  - {from: a, to: w, text: "Command and secret token"}
  - {from: w, to: p, text: "10.78.0.11:8443"}
  - {from: p, to: l, text: "Only the addresses in the list"}
  - {from: l, to: w, text: "Certificate accepted for ci", reply: true}
  - {from: w, to: l, text: "Launch job1"}
  - {from: w, to: a, text: "Output, then all is removed", reply: true}
{{< /sequence >}}

Create the project and its token, as administrator:

```console
$> incus project create ci -c features.images=false -c restricted=true \
     -c restricted.networks.access=web -c limits.containers=4
$> incus profile device add default root disk path=/ pool=local --project ci
$> incus profile device add default eth0 nic network=web --project ci
$> incus config trust add pawaanpu-ci --restricted --projects ci -q > token
```

With LXD the name is an option: `lxc config trust add --name pawaanpu-ci …`, and in the job `lxc remote add cluster 10.78.0.11 --token "…" --project ci` also selects the project.

The command of the job, in `job.sh`. Without `HOME` in the workspace `incus` has no place for its certificate:

```bash
export HOME=$PWD
incus remote add cluster "$(cat $PAWAANPU_SECRETS_DIR/token)"
incus remote switch cluster
incus project switch ci
incus launch images:alpine/3.22 job1
incus exec job1 -- cat /etc/alpine-release
incus delete -f job1
```

```console
$> pawaanpuctl --guest $(cat vm1) run --workspace-from job --isolation incus \
     --secret-file token=token -- bash job.sh
Launching job1
3.22.8
```

If the same job looks at the rest of the cluster:

```console
$> incus list --project default
+------+-------+------+------+------+-----------+----------+
| NAME | STATE | IPV4 | IPV6 | TYPE | SNAPSHOTS | LOCATION |
+------+-------+------+------+------+-----------+----------+
$> incus config set core.https_address=:8443
Error: Certificate is restricted
$> incus profile device add default eth1 nic network=db --project ci
Error: … Invalid device "eth1" on profile "default" of project "ci": Network not allowed in project
```

The token is valid only once. For the next jobs keep the workspace, or [load as a secret](../../secrets.md) the certificate that `incus` created in `.config/incus`.

## A service with lxd-compose, step by step

A more complete job: a workspace executes a project of `lxd-compose`, that creates two containers in the cluster and starts a service in them. Here the service is `mottainai-pawaanpu`, with [the project that you already know](../../getting-started/compose.md#2-in-containers-with-lxd-compose). Yours works in the same way.

{{< modules "From your computer to the service" >}}
columns: 3
nodes:
  - {id: y, title: Your computer, detail: ["Project, keys of the CA", pawaanpuctl], at: [1, 1]}
  - {id: w, title: Workspace on incus-2, detail: [Profile incus, lxd-compose], at: [2, 1], main: true}
  - {id: a, title: API of Incus, detail: [Only the project ci], at: [3, 1]}
  - {id: p1, title: pawaanpu-1, detail: [mottainai-pawaanpu], at: [3, 2]}
  - {id: p2, title: pawaanpu-2, detail: [mottainai-pawaanpu], at: [3, 3]}
edges:
  - {from: y, to: w, text: TLS}
  - {from: w, to: a, text: proxy}
  - {from: a, to: p1}
  - {from: a, to: p2}
{{< /modules >}}

You need the cluster and the daemon on the nodes created [with ssh-compose](compose.md), the network `web`, and `lxd-compose` on `incus-2`: `anise install app-emulation/lxd-compose`. With LXD the same scripts use `lxc`: change only `connection_type`. The files are in `integrations/examples/incus-ovn/compose/workspace`:

| File | Where it runs | What it does |
| --- | --- | --- |
| `project.sh` | A node, as administrator | Project `ci` and token |
| `prepare.sh` | Your computer | Collects the files for the workspace |
| `render.yml` | | The containers to create |
| `job.sh` | The workspace | Connects to the cluster, then `lxd-compose` |

**1. Create the project and the token.** On a node, once:

```console
$> sh project.sh > token
Project ci created
Device root added to default
Device eth0 added to default
```

If you have created `ci` with the commands above, give it only what is missing, `incus project set ci restricted.containers.nesting=allow`, and create another token. This service needs it for its own isolated workspaces. The containers can't be privileged.

**2. Choose the containers**, in `render.yml`. `connection` is the name of the remote that `job.sh` adds:

```yaml
connection: cluster
connection_type: incus   # lxd-6 for a cluster of LXD
client: alice
source: files
programs: ../../programs
nodes:
  - name: pawaanpu-1
    image: alpine/3.22
  - name: pawaanpu-2
    image: alpine/3.22
```

**3. Collect the files.** On your computer, after `make build` and with `pawaanpuctl` in the `PATH`:

```console
$> sh prepare.sh /tmp/service
$> ls /tmp/service
common  job.sh  lxd-compose  programs  render.yml
```

It also creates the certificates of the two containers. The keys of the CA and of `alice` aren't copied: who controls the workspace can't create other certificates.

**4. Create the workspace and upload them:**

```console
$> ws=$(pawaanpuctl -p incus-2 workspace create --isolation incus service)
$> pawaanpuctl -p incus-2 upload $ws /tmp/service .
```

**5. Start the service.** The token is a secret, only for this command:

```console
$> pawaanpuctl -p incus-2 run --max-duration 10m --secret-file token=token \
     $ws -- sh job.sh apply pawaanpu
Generating a client certificate. This may take a minute...
Apply project pawaanpu
…
>>> Creating container pawaanpu-1... - 🏭 
>>> [pawaanpu-1] - sh /var/lib/pawaanpu-setup/install.sh - ☕ 
mottainai-pawaanpu is ready on pawaanpu-1
…
mottainai-pawaanpu is ready on pawaanpu-2
All done.
```

It took 25 seconds. This is what `job.sh` does:

```bash
export HOME="$PWD/home"
client=incus
command -v incus > /dev/null || client=lxc
if ! $client remote list -f csv 2> /dev/null | grep -q '^cluster[ ,]'; then
	# The token is valid only once.
	$client remote add cluster "$(cat "$PAWAANPU_SECRETS_DIR/token")"
fi
$client remote switch cluster
$client project switch ci
cd lxd-compose
exec lxd-compose --lxd-config-dir "$HOME/.config/$client" --render-default ../render.yml "$@"
```

The client exchanges the token for a certificate in `$HOME/.config/incus` or `$HOME/.config/lxc`, and `lxd-compose` uses that directory, with the same remote and the same project.

**6. Look at the result**, from the workspace. The cluster has chosen the nodes:

```console
$> pawaanpuctl -p incus-2 run $ws -- sh -c 'HOME=$PWD/home incus list -c nsL -f compact'
   NAME   │ STATE │LOCATION
pawaanpu-1│RUNNING│incus-2
pawaanpu-2│RUNNING│incus-3
```

**7. Publish the service.** The workspace can't change the networks: the administrator does it, with [the load balancer of OVN](load-balancer.md). An address for each container, because a session of Pawaanpu belongs to one daemon:

```console
$> incus network load-balancer create web 192.0.2.81
$> for p in 8443 8444 8445; do
     incus network load-balancer backend add web 192.0.2.81 b$p 10.20.10.2 $p
     incus network load-balancer port add web 192.0.2.81 tcp $p b$p
   done
```

10.20.10.2 is the address of `pawaanpu-1` in `incus list --project ci`. Then from your computer, in the directory of the certificates:

```console
$> pawaanpuctl profile create pawaanpu-1 tcp:192.0.2.81 --server-name pawaanpu-1 \
     --ca ca.crt --cert alice.crt --key alice.key
$> cd ~/hello
$> pawaanpuctl -p pawaanpu-1 run --workspace-from . -- hostname
pawaanpu-1
```

**8. Update it.** Upload the changed files and execute it again, without the token: the certificate is in the workspace. The containers remain.

```console
$> pawaanpuctl -p incus-2 upload $ws /tmp/service .
$> pawaanpuctl -p incus-2 run $ws -- sh job.sh apply pawaanpu
```

**9. Remove everything:**

```console
$> pawaanpuctl -p incus-2 run $ws -- sh job.sh destroy pawaanpu
$> pawaanpuctl -p incus-2 workspace remove $ws
```

The certificate of the workspace remains valid in the cluster until you remove it: `incus config trust list`, then `incus config trust remove <fingerprint>`.

| Message | Reason |
| --- | --- |
| `No image found with alias or fingerprint …` | `lxd-compose` reads the list of the images itself: the server must be in `allow` of the profile. In the log of the daemon: `connection refused by the isolation`. |
| `sftp: "chown …: invalid argument"` | The user of the workspace doesn't exist in the container: see `isolation_uid_start` [in the configuration](compose.md#pawaanpu-on-the-nodes-with-ssh-compose). |
| The same error after you changed the profile | A workspace keeps the profile that it had when it was created: create another one, with a new token. |

## Compile without a network

To compile use the profile `build`, that has no network:

```console
$> pawaanpuctl --guest $(cat vm1) run --workspace-from project --isolation build -- make
```
