---
title: "Agent setup for LXD and Incus tasks"
linkTitle: "LXD and Incus"
---

Tasks of type `lxd` and `incus` run in a new system container. The types `lxd-vm` and `incus-vm` use a new virtual machine. Incus uses the same `lxd_*` options as LXD.

Before you start, [register an agent and a scheduler](../agent-ephemeral.md#register-an-agent) in the organization `acme`.

## 1. Give the agent access to the service

For Incus:

```console
$> usermod -aG incus-admin mottainai-agent
$> sudo -u mottainai-agent incus list
```

For LXD, the group is `lxd` and the command is `lxc list`.

**Warning:** these groups are equivalent to root access on the host.

## 2. Describe the image servers

The agent reads `config.yml` in `lxd_config_dir`, in the format of the `incus` and `lxc` clients. Save this file as `/etc/mottainai/incus/config.yml`:

```yaml
default-remote: local
remotes:
  local:
    addr: unix://
    public: false
  images:
    addr: https://images.linuxcontainers.org
    protocol: simplestreams
    public: true
aliases: {}
```

`local` is where the containers run. `images` is where the agent looks for the images. These remotes don't appear in **Agent remotes**, and the `remote` field of a task doesn't select them.

## 3. Configure the agent

```yaml
web:
  application_url: https://ci.example.org
agent:
  token_file: /etc/mottainai/agent-token
  node_id_file: /var/lib/mottainai/builder-01.id
  build_path: /srv/mottainai/build
  executor: [incus]
  concurrency: 2
  queues:
    incus: 2
  lxd_config_dir: /etc/mottainai/incus/
  lxd_profiles: [default]
```

For LXD, use `executor: [lxd]`. Restart the agent. It appears under **Nodes** with its executors and queues.

## 4. Run a task

```yaml
name: Check Debian
type: incus
image: images:debian/12
queue: incus
script:
  - mkdir -p artefacts
  - cat /etc/debian_version | tee artefacts/version.txt
```

Submit it and follow the log:

```console
$> mottainai-cli task create --project acme/web --yaml task.yaml
$> mottainai-cli task attach TASK_ID
$> mottainai-cli task download TASK_ID ./out
```

## Run tasks in virtual machines

Add the type and a queue with a lower limit, because each machine reserves its own memory:

```yaml
agent:
  executor: [incus, incus-vm]
  concurrency: 2
  queues:
    incus: 2
    incus-vms: 1
```

```yaml
name: Check the kernel
type: incus-vm
image: images:debian/12
queue: incus-vms
script:
  - uname -r
```

The host needs `/dev/kvm`. The image must be of the virtual machine type and contain the LXD or Incus agent, like those of the public image servers. The architecture is that of the host. At the end, the machine is removed without waiting for its shutdown.

## Options

| Option | Meaning |
| --- | --- |
| `lxd_endpoint` | Socket of the service. Without it, the client uses the default path. |
| `lxd_profiles` | Profiles of the containers and machines. Use them for networks, disks and limits. |
| `lxd_ephemeral_containers` | Create ephemeral containers. Default: `true`. |
| `lxd_disable_local`, `lxd_excluded_remotes` | Remotes where the agent doesn't look for images. |
| `lxd_cache_registry` | Where to save the images created with `cache_image`. |
