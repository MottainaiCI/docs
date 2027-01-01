---
title: "Nodes with ssh-compose and lxd-compose"
linkTitle: "The cluster with one command"
---

From three hosts with SSH to the cluster with Pawaanpu, in three commands:

| | Command | Result |
| --- | --- | --- |
| 1 | `ssh-compose apply incus-ovn` | [Open vSwitch, OVN and the cluster of Incus or LXD](#the-nodes-with-ssh-compose) |
| 2 | `ssh-compose apply pawaanpu` | [`mottainai-pawaanpu` on each node](#pawaanpu-on-the-nodes-with-ssh-compose) |
| 3 | `lxd-compose apply incus-setup …` | [Networks and profiles for the containers](#the-resources-with-lxd-compose) |

Then a workspace of Pawaanpu can start your services in the cluster, also with `lxd-compose`: see [the example step by step](workspaces.md#a-service-with-lxd-compose-step-by-step).

Describe the cluster in a file, and create it with one command. You need it for real hosts, or to create the same cluster more than once.

The two projects start from `lxd-setup` of [lxd-compose-galaxy](https://github.com/MottainaiCI/lxd-compose-galaxy), that prepares one computer for the containers: here the same steps are for three nodes with OVN.

| | [ssh-compose](https://github.com/MottainaiCI/ssh-compose) | [lxd-compose](https://github.com/MottainaiCI/lxd-compose) |
| --- | --- | --- |
| Runs on | Your computer | A node of the cluster |
| Needs | SSH on the nodes | Only itself |
| Does | Packages, Open vSwitch, OVN, bridges, cluster of Incus, external network | Networks, profiles, containers. And the setup of its own node, one at a time. |
| Use it | To create the cluster, or to add what is missing | For everything that is in the cluster |

{{< modules "Who uses what" >}}
columns: 3
nodes:
  - {id: y, title: Your computer, detail: [ssh-compose], at: [1, 1]}
  - {id: n, title: Three nodes, detail: ["Open vSwitch, OVN, Incus:", the scripts of nodes], at: [2, 1], main: true}
  - {id: l, title: lxd-compose, detail: [On one node], at: [1, 2]}
  - {id: r, title: Resources of Incus, detail: ["Networks, profiles,", containers], at: [2, 2], main: true}
edges:
  - {from: y, to: n, text: SSH}
  - {from: l, to: r, text: API}
  - {from: n, to: r}
{{< /modules >}}

Both use the scripts of the directory `nodes`, the same of [the setup by hand](cluster.md).

## The nodes, with ssh-compose

The files are in `integrations/examples/incus-ovn/compose/ssh-compose`:

| File | Content |
| --- | --- |
| `render/default.yml` | Your values: the nodes, the card of the trunk, the external network. Usually the only one to change. |
| `remotes/config.yml` | How to reach each node with SSH |
| `envs/cluster.yml` | The steps |
| `../common/cluster.env.tmpl` | The values for the scripts of `nodes` |

```yaml
platform: incus        # Or lxd
os: macaroni           # Otherwise install the packages before
home: /root
nodes:
  - {name: incus-1, address: 10.78.0.11}
  - {name: incus-2, address: 10.78.0.12}
  - {name: incus-3, address: 10.78.0.13}
trunk: eth1
pool: local
uplink:
  gateway: 192.0.2.1/24
  ranges: 192.0.2.10-192.0.2.19
  routes: 192.0.2.64/26,198.51.100.0/24
  dns: 192.0.2.1
```

The name of each host must be already that of the list, with its number at the end, and `eth0` must have its address. In `remotes/config.yml` write the path of your key. The key of each host must be in `~/.ssh/known_hosts`: `host_key_check: strict` refuses the others.

The machines of these pages have no SSH server, because Pawaanpu enters through vsock. To use this project with them install `net-misc/openssh` in each one.

```console
$> cd integrations/examples/incus-ovn/compose/ssh-compose
$> ssh-compose validate
$> ssh-compose apply incus-ovn
…
>>> [incus-3] - cd /root/incus-ovn &&  bash ./init.sh uplink - ☕ 
Network UPLINK created
>>> [incus-3] - ovn-node check - ☕ 
ok    ovsdb-server     started
ok    ovs-vswitchd     started
ok    ovn-central      started
ok    ovn-controller   started
ok    lxcfs            started
ok    incus            started
ok    ovn northbound   follower, leader ded2, 3 servers
ok    ovn southbound   follower, leader 8837, 3 servers
ok    ovn connection   connected
ok    incus members    3 online of 3
🎉 All done!
```

From three empty nodes to the complete cluster it took about one minute, with the packages already installed.

### What it does

There are two groups, because the order is important: `first` creates the databases and the cluster, then `others` join one at a time.

| Flag | Step | Script |
| --- | --- | --- |
| `install_packages` | `app-emulation/incus`, `net-misc/openvswitch`, `net-misc/ovn`, `app-arch/gzip`, `www-apps/incus-ui` | `anise` |
| `setup_ovn` | Databases, controller, bridges | `ovn.sh`, `bridges.sh` |
| `setup_ui` | [Web interface](web-ui.md), only with Incus | `ui.sh` |
| `setup_cluster` | Cluster, tokens, `UPLINK`, final check | `init.sh` |

Execute it again when you want: a node that is already in the cluster remains as it is. To exclude a step:

```console
$> ssh-compose apply incus-ovn --disable-flag install_packages
```

**The token** of each node passes from the first group to the second in a variable:

```yaml
- event: post-node-sync
  flags: [setup_cluster]
  out2var: cluster_tokens
  commands:
    - cd /root/incus-ovn && bash ./init.sh token incus-2 incus-3
```

`cluster.env.tmpl` writes it in the file of the other nodes. SSH doesn't pass the variables to a command, if the server has no `AcceptEnv`. The tokens are valid once, but they're also in the output and in `envs/build/cluster.env`: delete that file at the end.

## Pawaanpu on the nodes, with ssh-compose

The project `pawaanpu`, in the same directory, installs the daemon on the nodes of the same list. It uses `install.sh` and `pki.sh` of [Nodes with lxd-compose or ssh-compose](../../getting-started/compose.md#what-the-installation-does). Add in `render/default.yml`:

```yaml
pawaanpu:
  client: alice
  source: files       # Or anise, for the packages
  programs: ../../../../../..
```

With `source: files` compile the programs with `make build`. `pawaanpuctl` must be in the `PATH`, to create the certificates:

```console
$> export PATH=$(git rev-parse --show-toplevel):$PATH
$> ssh-compose apply pawaanpu
…
>>> [incus-3] - sh /root/pawaanpu-setup/install.sh - ☕ 
mottainai-pawaanpu is ready on incus-3
🎉 All done!
```

The configuration is `../common/pawaanpu.yml.tmpl`, and has three differences from that of a normal host:

```yaml
transports:
  tcp:
    enabled: true
    # Incus and LXD already use 8443.
    ports: {control: 9443, data: 9444, events: 9445}
    access:
      allowed: [{{ .pawaanpu_client }}]
      isolation_allowed: [build, incus]
execution:
  user: mottainai-pawaanpu
  isolation_uid_start: 900000
isolation_profiles:
  incus:
    network: proxy
    proxy:
      allow: [images.linuxcontainers.org, images.lxd.canonical.com]
      allow_private: [{{ .cluster_api }}]
```

- **The ports**, because the API of the cluster uses 8443.
- **The profile `incus`**, for the commands that use the cluster. `cluster_api` is the list of the nodes, with the port 8443, and `allow` has the image servers of Incus and of LXD.
- **`isolation_uid_start`**: `lxd-compose` copies the files in a container with their owner, so the users of the workspaces must exist also there. 900000 is valid in a container, and comes before the users of the containers in `/etc/subuid`. Verify that file on your nodes.

Save a connection for each node:

```console
$> cd ../../../compose/common/pki
$> pawaanpuctl profile create incus-1 tcp:10.78.0.11 --ports 9443,9444,9445 \
     --server-name incus-1 --ca ca.crt --cert alice.crt --key alice.key
$> mkdir ~/hello && cd ~/hello
$> pawaanpuctl -p incus-1 run --workspace-from . -- hostname
incus-1
```

Without a profile, the commands of `alice` are executed by the user `mottainai-pawaanpu`, that doesn't administer the cluster.

## The resources, with lxd-compose

On one of the nodes, in `compose/lxd-compose`. The binary must be in the `PATH`, and the directory `nodes` two levels above, as in the repository:

```console
$> lxd-compose validate
$> lxd-compose apply incus-setup --enable-group setup --enable-flag setup_resources
Network web created.
Network k3s created.
Profile default updated correctly.
Profile net-web created correctly.
Profile vlan200 created correctly.
Profile vlan300 created correctly.
Profile k3s created correctly.
All done.
$> lxd-compose apply incus-setup --enable-group test
```

The group `test` launches a container on each node, and ends with an error if one doesn't reach the external network.

Without SSH, the same project also prepares the nodes, one at a time and on each one:

| Command: `lxd-compose apply incus-setup --enable-group setup --enable-flag …` | Where |
| --- | --- |
| `install_packages`, `setup_ovn`, and `setup_ui` with Incus, in this order | On each node, beginning with the first |
| `create_cluster` | On the first |
| `join_cluster`, with the token in `CLUSTER_TOKEN` | On the others |
| `setup_resources` | On one |

### The networks

One file for each network, in `networks/`:

```yaml
name: web
type: ovn
description: Containers, behind the router of OVN
config:
  network: UPLINK
  ipv4.address: 10.20.10.1/24
  ipv4.nat: "true"
  ipv6.address: none
```

`UPLINK` isn't here: in a cluster it must be defined on each node with `--target`, and `init.sh uplink` does it.

### The profiles

One file for each profile, in `profiles/`. Change a file and execute `lxd-compose profile create incus-setup -a -u`: the running instances receive the change immediately.

| Profile | For | Contains |
| --- | --- | --- |
| `default` | All | The disk in the pool of the node |
| `net-web` | With `default` | A card on `web` |
| `vlan200`, `vlan300` | [Containers on a VLAN](vlan-containers.md) | A card on the trunk, and the disk |
| `k3s` | [Kubernetes](k3s.md) | A card on `k3s`, the nested containers, the modules of the kernel |

`default` and `net-web` are used together, `-p default -p net-web`: one describes the disk, the other one the network.

```yaml
name: default
description: Disk in the local storage pool
devices:
  root:
    type: disk
    path: /
    pool: local
```

```yaml
name: net-web
description: Card on the network web of OVN
devices:
  eth0:
    type: nic
    name: eth0
    network: web
```

```yaml
name: vlan200
description: Card on the VLAN 200 of the trunk, without OVN
devices:
  eth0:
    type: nic
    name: eth0
    nictype: bridged
    parent: br-vlan
    vlan: "200"
  root:
    type: disk
    path: /
    pool: local
```

The profile `k3s` is explained [in its scenario](k3s.md#1-the-network-and-the-profile).

### Your containers

Add a file in `envs/` with a project that uses these profiles. This is the group `test`:

```yaml
- name: test
  connection: local-incus
  connection_type: incus   # lxd-6 with LXD
  common_profiles: [default, net-web]
  ephemeral: true
  nodes:
    - name: test-0
      image_source: alpine/3.22
      image_remote_server: images
      entrypoint: [/bin/sh, -c]
      hooks:
        - event: post-node-sync
          commands:
            - ping -c1 192.0.2.1
```

To install Pawaanpu in containers or on hosts with the same tools see [Nodes with lxd-compose or ssh-compose](../../getting-started/compose.md).
