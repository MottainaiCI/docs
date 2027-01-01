---
title: "Install nodes with lxd-compose or ssh-compose"
linkTitle: "Nodes with lxd-compose or ssh-compose"
---

Describe your nodes in a file and install them all with one command. [lxd-compose](https://github.com/MottainaiCI/lxd-compose) creates Incus or LXD containers, [ssh-compose](https://github.com/MottainaiCI/ssh-compose) uses hosts that accept SSH. The result is the same: the daemon in execution, with TLS and a client that can use it.

{{< modules "One installation, two ways to get there" >}}
columns: 3
nodes:
  - {id: c, title: Your computer, detail: ["Programs, CA,", list of the nodes], at: [1, 1], main: true}
  - {id: l, title: lxd-compose, detail: [API of Incus or LXD], at: [2, 1]}
  - {id: s, title: ssh-compose, detail: [SSH and SFTP], at: [2, 2]}
  - {id: ct, title: New containers, detail: ["Debian, Alpine,", Macaroni Terragon], at: [3, 1]}
  - {id: h, title: Existing hosts, detail: [systemd or OpenRC], at: [3, 2]}
edges:
  - {from: c, to: l}
  - {from: c, to: s}
  - {from: l, to: ct}
  - {from: s, to: h}
{{< /modules >}}

Both projects are in [`integrations/examples/compose`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/examples/compose):

| File | Content |
| --- | --- |
| `lxd-compose/render/default.yml`, `ssh-compose/render/default.yml` | The nodes. Usually the only file to change. |
| `*/envs/pawaanpu.yml` | The project: which files to copy and which commands to run |
| `lxd-compose/lxd-conf/config.yml` | The Incus and LXD servers, and the servers of the images |
| `ssh-compose/remotes/config.yml` | How to reach the hosts with SSH |
| `common/config.yml.tmpl` | The [configuration of the daemon](../setup.md#configure-the-daemon) |
| `common/install.sh` | The installation on the node, as root |
| `common/pki.sh` | The certificates, on your computer |

## 1. Prepare the programs

In the Pawaanpu repository, [build the programs](../build.md). The projects take them from there, and `pawaanpuctl` must be in the `PATH` to create the certificates:

```console
$> make build
$> export PATH=$PWD:$PATH
$> cd integrations/examples/compose
```

On Macaroni OS you can use the packages in place of your build: set `source: anise` in `render/default.yml`.

## 2. In containers, with lxd-compose

Write the containers in `lxd-compose/render/default.yml`:

```yaml
connection: local-incus
client: alice
source: files
programs: ../../../../..
nodes:
  - name: pawaanpu-debian
    image: debian/13
  - name: pawaanpu-alpine
    image: alpine/3.23
  - name: pawaanpu-terragon
    image: macaroni/terragon-minimal
    remote: macaroni
```

`connection` is a name of `lxd-conf/config.yml`: `local-incus`, `local-lxd` or a remote server that you add. For a server of LXD write also `connection_type: lxd-6`. The containers use the profile `default`, that must have a disk and a network.

```console
$> cd lxd-compose
$> lxd-compose apply pawaanpu
...
>>> Creating container pawaanpu-debian...
>>> [pawaanpu-debian] - [started]
...
>>> [pawaanpu-debian] - sh /var/lib/pawaanpu-setup/install.sh
mottainai-pawaanpu is ready on pawaanpu-debian
...
All done.
```

The containers are unprivileged, with `security.nesting` for the [isolated workspaces](../isolation.md). For a workspace with its own system, continue with [the rootfs in a container](incus-container.md#2-prepare-the-rootfs).

## 3. On a host, with ssh-compose

Write how to reach the host in `ssh-compose/remotes/config.yml`:

```yaml
default-remote: build1
remotes:
  build1:
    host: 192.0.2.10
    port: 22
    protocol: tcp
    auth_type: publickey
    user: admin
    privatekey_file: /home/alice/.ssh/id_ed25519
```

And the node in `ssh-compose/render/default.yml`:

```yaml
nodes:
  - name: build1
    endpoint: build1
    home: /home/admin
    become: sudo -n
```

`become` needs `sudo` without password for that user. If you connect as root, remove it and write `home: /root`.

The project accepts only a host whose key is already in `~/.ssh/known_hosts`. Connect once with `ssh` and compare the fingerprint, then:

```console
$> ssh admin@192.0.2.10 true
$> cd ../ssh-compose
$> ssh-compose apply pawaanpu
...
>>> [build1] - sudo -n sh /home/admin/pawaanpu-setup/install.sh
mottainai-pawaanpu is ready on build1
All done!
```

The clients connect to the ports 8443, 8444 and 8445: open them in the firewall of the host only for the networks of your clients.

## 4. Use a node

The certificates are in `common/pki`. The one of the server contains the name of the node, not its address, so `--server-name` tells `pawaanpuctl` what to verify:

```console
$> cd ../common/pki
$> pawaanpuctl profile create build1 tcp:192.0.2.10 --server-name build1 \
     --ca ca.crt --cert alice.crt --key alice.key
```

Now run a command. `--workspace-from` uploads the current directory, so leave the one with the keys first:

```console
$> cd ~/my-project
$> pawaanpuctl -p build1 run --workspace-from . -- sh -c 'hostname; id -un'
build1
mottainai-pawaanpu
```

For a container, read its address with `incus list`.

The configuration also has the profile `closed`, without network:

```console
$> ws=$(pawaanpuctl -p build1 workspace create --isolation closed test)
$> pawaanpuctl -p build1 run $ws -- touch /etc/x
touch: cannot touch '/etc/x': Read-only file system
```

## What the installation does

1. `pki.sh` creates what is missing: the CA, the client and one certificate for each node. `ca.key` never leaves your computer.
2. The files go to a private directory of the node, that only its owner can read.
3. `install.sh` **validates the new configuration before it changes anything**. With an error, the daemon in use continues to work.
4. It installs the programs, the service of systemd or OpenRC, the user of the commands and the certificates, then restarts the daemon.
5. When the daemon answers, it deletes the private directory. Otherwise the command fails and the directory remains for the next attempt.

## Update the nodes

Change `config.yml.tmpl`, or build a new version, and run `apply` again. Existing containers are kept. The restart of the daemon ends the commands in progress: `install.sh` doesn't wait for them.

To renew a certificate, delete the directory of the node in `common/pki` and run `apply`. They last one year.

## Create also the Incus cluster

To create also the cluster of Incus that contains the nodes see [Incus with OVN: the cluster with one command](../use-cases/incus-ovn/compose.md). It installs the daemon on its nodes with the files of this page, and a workspace can then [start these containers in the cluster](../use-cases/incus-ovn/workspaces.md#a-service-with-lxd-compose-step-by-step).

## If something doesn't work

| Message | Reason |
| --- | --- |
| `the host key can't be verified`, `host key verification failed` | The key of the host isn't in `~/.ssh/known_hosts`, or it's different. |
| `sudo: a password is required` | The user of `become` needs `NOPASSWD`. |
| `certificate is valid for …, not …` | `--server-name` isn't the name of the node. |
| `error on read configuration` | An error in `config.yml.tmpl`. The previous configuration is still in use. |
| `doesn't answer: read its log` | On the node: `journalctl -u mottainai-pawaanpu`, or `/var/log/mottainai/mottainai-pawaanpu.log` with OpenRC. |
