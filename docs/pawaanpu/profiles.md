---
title: "Connection profiles"
---

A profile saves the address of a node and the paths of your certificates under a name. With one profile for each node, you don't need to export the variables again when you change node.

These are the connections of `pawaanpuctl` on your computer. They are different from the [isolation profiles](isolation.md) of a node.

## 1. Create the profiles

You need the certificates described in [Install a runtime](setup.md#create-the-certificates). Give a name, the endpoint and the options of the connection:

```console
$> pawaanpuctl profile create build1 tcp:build1.example.org \
     --cert pki/alice.crt --key pki/alice.key --ca pki/ca.crt
Profile build1 saved in /home/alice/.config/mottainai/pawaanpuctl-profiles.yml.
$> pawaanpuctl profile create vm105 vsock:105 \
     --cert pki/alice.crt --key pki/alice.key --ca pki/ca.crt
$> pawaanpuctl profile create local unix
```

The command checks the options and that the certificate files exist. It doesn't connect to the node.

| Connection | Command |
| --- | --- |
| Local node, default sockets | `profile create local unix` |
| Remote node | `profile create build1 tcp:build1.example.org` with the certificates |
| Virtual machine | `profile create vm105 vsock:105` with the certificates |
| Node on other ports | Add `--ports 18443,18444,18445` |
| Node behind a [relay](getting-started/relay.md) | `profile create edge1 tcp:relay.example.org` with `--ports`, `--server-name edge-1` and the certificates |
| Host with `pawaanpu-hostd` | `profile create host1 --host host1.example.org:8446` with the certificates |

## 2. Use a profile

```console
$> pawaanpuctl profile list
NAME    ENDPOINT                PORTS  HOST  GUEST  CERTIFICATE
build1  tcp:build1.example.org  -      -     -      /home/alice/pki/alice.crt
local   unix                    -      -     -      -
vm105   vsock:105               -      -     -      /home/alice/pki/alice.crt
$> pawaanpuctl -p build1 health
$> pawaanpuctl -p vm105 run --workspace-from ./sources -- make
```

To use the same profile for the whole terminal session, set the variable:

```console
$> export PAWAANPU_PROFILE=build1
$> pawaanpuctl workspace list
```

To choose a profile from a list and browse its content, use the [terminal UI](tui.md): `pawaanpuctl tui`.

## 3. Use a host with several machines

A profile with only `--host` is for the commands that manage the machines. To enter one of them, add its name:

```console
$> pawaanpuctl -p host1 guest list
$> vm=$(pawaanpuctl -p host1 guest create debian)
$> pawaanpuctl -p host1 --guest $vm run --workspace-from ./sources -- make
$> pawaanpuctl -p host1 guest destroy $vm
```

`debian` is the name of a [flavor](getting-started/vm-flavors.md) of the host.

## Which value is used

{{< flow "Where each option of the connection comes from" >}}
- title: First
  nodes:
    - Flag on the command line
- title: Then, with a profile
  nodes:
    - Value of the profile
- title: Without a profile
  nodes:
    - "Variable, such as PAWAANPU_ENDPOINT"
- title: Otherwise
  nodes:
    - Default value
{{< /flow >}}

- With a profile, the connection variables are ignored: the certificate of one node is never combined with the address of another.
- With a profile and `--endpoint`, the ports, server name and guest of the profile are ignored, because they belong to the other node. The certificates of the profile are used.
- If the profile doesn't exist, the command fails.
- `profile create` saves only what you write in the command, not the variables.

## Change or remove a profile

```console
$> pawaanpuctl profile create build1 tcp:build1.example.org --force \
     --cert pki/new.crt --key pki/new.key --ca pki/ca.crt
$> pawaanpuctl profile remove vm105
```

`--force` replaces the whole profile, so repeat all its options. `remove` keeps the certificates.

## The file of the profiles

The profiles are in `~/.config/mottainai/pawaanpuctl-profiles.yml`, readable only by you. You can also write it by hand:

```yaml
profiles:
  build1:
    endpoint: tcp:build1.example.org
    cert: ~/pki/alice.crt
    key: ~/pki/alice.key
    ca: ~/pki/ca.crt
  edge1:
    endpoint: tcp:relay.example.org
    ports: 9443,9444,9445
    server_name: edge-1
    cert: ~/pki/alice.crt
    key: ~/pki/alice.key
    ca: ~/pki/ca.crt
  host1:
    host: host1.example.org:8446
    cert: ~/pki/alice.crt
    key: ~/pki/alice.key
    ca: ~/pki/ca.crt
```

A relative path starts from the directory of this file. The file contains the paths of the keys, not the keys: if you copy it to another computer, copy the certificates too.

To use a different file, for example one for each project, set `--profiles-file` or `PAWAANPU_PROFILES_FILE`.
