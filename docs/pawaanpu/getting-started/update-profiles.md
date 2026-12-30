---
title: "Update a rootfs while the node works"
linkTitle: "Update a rootfs"
---

Replace the system of an isolation profile, create other profiles and remove them, without a restart and without interrupting the commands in progress.

You need the [node](first-node.md) of the first guide, with Linux 5.19 or later. If the node is an Incus or LXD container, first give it a filesystem that [supports the rootfs](incus-container.md): here also `agent.state_dir` must be on it.

{{< flow "What happens during an update" >}}
- title: Upload
  detail: The daemon extracts the archive in a new directory. The profile still uses the old one.
- title: Check
  detail: It verifies the architecture and tries to mount the new system.
- title: Switch
  detail: The new workspaces use the new rootfs. The others continue with the old one.
- title: Clean
  detail: The last two rootfs remain, to return to them. The others are deleted when no workspace uses them.
{{< /flow >}}

## 1. Permit the changes

Write this in `/etc/mottainai-pawaanpu/config.yml` and restart the daemon. Here `alice` is the local user with UID 1001:

```yaml
isolation_management: true
isolation_profiles:
  alpine:
    network: none
transports:
  unix:
    enabled: true
    mode: "0666"
    access:
      allowed: ["0", "1001"]
      admins: ["0"]
      isolation: alpine
      isolation_allowed: [team-go]
```

`isolation_management` lets the administrators change the profiles. **Who can use them is decided only here**: `team-go` doesn't exist yet, but alice can use it as soon as you create it.

## 2. Give a system to the profile

Download two versions of the "mini root filesystem" of [Alpine Linux](https://alpinelinux.org/downloads/), to try an update. Upload the first one. You don't need to extract it:

```console
$> sudo pawaanpuctl isolation update alpine --rootfs alpine-minirootfs-3.21.4-x86_64.tar.gz --root
name:        alpine
state:       available
mode:        workspace
network:     none
rootfs:      /var/lib/mottainai-pawaanpu/rootfs/alpine/e5f52d56d807a069ae0acf9015a85c43
             7.5 MiB, 520 files, amd64, uploaded by uid:0 on 2026-12-30 13:08:52
sha256:      e5f52d56d807a069ae0acf9015a85c43e057acab1197518171017b68b19bf445
root:        true
defined by:  /etc/mottainai-pawaanpu/profiles/alpine.yml, in place of the configuration
changed:     2026-12-30 13:08:52
revisions:   1 in use, 0 previous, max 2 from the configuration
workspaces:  0
```

`config.yml` didn't change. The daemon wrote the new definition in `profiles/alpine.yml`, which prevails.

As alice, create a workspace:

```console
$> old=$(pawaanpuctl workspace create old)
$> pawaanpuctl run $old -- cat /etc/alpine-release
3.21.4
```

## 3. Update it with a command in progress

Leave a command running, that reads the version after a few seconds:

```console
$> pawaanpuctl run $old -- sh -c "sleep 30; cat /etc/alpine-release"
```

In the meantime, from another terminal, upload the second version:

```console
$> sudo pawaanpuctl isolation update alpine --rootfs alpine-minirootfs-3.22.1-x86_64.tar.gz
…
changed:     2026-12-30 13:08:52
revisions:   2 in use, 1 previous, max 2 from the configuration
workspaces:  1 (uid:1001: 1), 1 in use, 1 created before the last change
```

The command ends with `3.21.4`: nothing changed for its workspace. A new one has the new system:

```console
$> new=$(pawaanpuctl workspace create new)
$> pawaanpuctl run $new -- cat /etc/alpine-release
3.22.1
$> pawaanpuctl run $old -- cat /etc/alpine-release
3.21.4
```

To also remove the workspaces with the old system, when they're idle, add `--clean` to the update.

## 4. Return to the previous system

Every uploaded rootfs is a **revision** with a number. If the new one has a problem, look at the ones available and go back:

```console
$> sudo pawaanpuctl isolation revisions alpine
REVISION  IN-USE  UPLOADED             AUTHOR  ROOTFS        ARCH   SIZE     WORKSPACES
2         *       2026-12-30 16:31:59  uid:0   0e5cc5702ad7  amd64  7.9 MiB  1
1                 2026-12-30 16:31:58  uid:0   e5f52d56d807  amd64  7.5 MiB  1
$> sudo pawaanpuctl isolation rollback alpine
…
revisions:   1 in use, 1 previous, max 2 from the configuration
workspaces:  2 (uid:1001: 2), 0 in use, 1 created before the last change
```

The new workspaces have the old system again:

```console
$> test=$(pawaanpuctl workspace create test)
$> pawaanpuctl run $test -- cat /etc/alpine-release
3.21.4
$> pawaanpuctl workspace remove $test
```

Only the rootfs changes: the network, the limits and the other options of the profile remain as they are now. The workspaces created with revision 2 keep it. To remove them when they're idle, add `--clean`.

Without `--to`, the rollback uses the number before the one in use. The revision that you left remains available, so you can also go forward:

```console
$> sudo pawaanpuctl isolation rollback alpine --to 2
```

### How many revisions to keep

Each revision uses its own space on the disk. The daemon keeps two of them for each profile, in addition to the one in use, and then deletes the one used least recently. Change the number for all the profiles in `config.yml`, with a restart:

```yaml
isolation_revisions: 2
```

A single profile can have a different number, also higher. It applies immediately and remains after a restart:

```console
$> sudo pawaanpuctl isolation update alpine --revisions 5
…
revisions:   2 in use, 1 previous, max 5 only for this profile
$> sudo pawaanpuctl isolation update alpine --revisions default
…
revisions:   2 in use, 1 previous, max 2 from the configuration
```

With a lower number, the command lists the revisions that it will delete and asks for a confirmation. With `0` you can't go back, and an old rootfs is deleted when its last workspace ends.

## 5. Close the profile

A **drain** refuses the new workspaces. The existing ones continue to work:

```console
$> sudo pawaanpuctl isolation drain alpine
```

```console
$> pawaanpuctl workspace create third
ERROR: the isolation profile alpine is in drain: it doesn't accept new workspaces
$> pawaanpuctl run $old -- echo still works
still works
```

With `--clean` the workspaces are removed too, **with their files**. Each one is removed when nobody has used it for `--idle`, by default 10 minutes. After `--max-wait`, by default 1 hour, the commands still running are stopped. Short times are useful only for a test:

```console
$> sudo pawaanpuctl isolation drain alpine --clean --idle 3s --max-wait 8s
Workspaces of the profile alpine: 2 (uid:1001: 2), 1 in use.
They will be removed with their files, when idle for 3s and anyway after 8s.
Continue? [y/N] y
…
cleaning:    all the workspaces, when idle for 3s and anyway from 2026-12-30 13:09:00, by uid:0
```

After five seconds only the workspace with a command in progress remains, then it's removed too:

```console
$> sudo pawaanpuctl isolation list
NAME    STATE        NETWORK  ROOTFS                WORKSPACES  CHANGED
alpine  drain+clean  none     0e5cc5702ad7 (amd64)  1           2026-12-30 13:08:52
$> sudo pawaanpuctl isolation list
NAME    STATE  NETWORK  ROOTFS                WORKSPACES  CHANGED
alpine  drain  none     0e5cc5702ad7 (amd64)  0           2026-12-30 13:08:52
```

Open the profile again. This also stops a cleaning in progress:

```console
$> sudo pawaanpuctl isolation undrain alpine
```

## 6. Create another profile

Copy the first one and change what is different. `--rootfs` with another archive works here too:

```console
$> sudo pawaanpuctl isolation create team-go --from alpine --network proxy \
  --proxy-allow proxy.golang.org,sum.golang.org
```

The result is a file that you can read, edit and keep in your configuration management:

```console
$> cat /etc/mottainai-pawaanpu/profiles/team-go.yml
# Isolation profile team-go, see isolation_profiles of the configuration.
mode: workspace
network: proxy
proxy:
    allow:
        - proxy.golang.org
        - sum.golang.org
rootfs: /var/lib/mottainai-pawaanpu/rootfs/alpine/0e5cc5702ad72a4e151f219976ba946d
root: true
```

alice can use it immediately, because `isolation_allowed` contains its name:

```console
$> pawaanpuctl workspace create --isolation team-go go
ws-9a2a379ce595e6c23840
```

For any other name the command reminds you of the missing step:

```console
$> sudo pawaanpuctl isolation create other --network none
Warn: no client can use the profile other: add it to isolation_allowed on the configuration of the runtime and restart it
```

## 7. Edit a file by hand

Change `profiles/team-go.yml` with an editor, then apply it. A mistake doesn't damage the profile in use:

```console
$> sudo pawaanpuctl isolation reload
Error: /etc/mottainai-pawaanpu/profiles/team-go.yml: network: invalid value "brigde": use none, proxy, host or netns:<name>
ERROR: some files aren't valid: their profiles aren't changed
```

Until the reload, the daemon refuses to modify that profile, so it can't overwrite your work.

## 8. Remove a profile

```console
$> sudo pawaanpuctl isolation remove alpine
ERROR: the isolation profile alpine is defined by the configuration: it can be modified but not removed
$> sudo pawaanpuctl isolation remove team-go
ERROR: the isolation profile team-go has 1 workspaces: remove them or use the option clean
$> sudo pawaanpuctl isolation remove team-go --clean --idle 0s --yes
Workspaces of the profile team-go: 1 (uid:1001: 1), 0 in use.
They will be removed with their files, when idle for 0s and anyway after 1h0m0s.
The profile team-go is in drain: it will be removed after its workspaces
```

The file and, if nobody else uses it, the rootfs are deleted at the end.

## Use the image of a container

`--rootfs` accepts a tar of a complete system, also compressed with gzip or zstd, and `-` for the standard input. You can build the system with Docker or Podman:

```console
$> id=$(podman create registry.lan/build-base:13)
$> podman export $id | sudo pawaanpuctl isolation update debian --rootfs -
$> podman rm $id
```

Use `export`, that writes the files. The output of `save` contains the layers and isn't accepted. The variables, the user and the command of the image aren't used.

## If something doesn't work

| Message | What to do |
| --- | --- |
| `operation not permitted by the policy of the client: isolation.write` | The client isn't an administrator, or its policy doesn't list the [permissions](../isolation.md#who-can-change-a-profile). |
| `was modified outside of the daemon` | Someone edited the file. Check it and run `isolation reload`. |
| `not enough space for the rootfs … 256MiB must remain free` | Free space in `agent.state_dir`, or keep fewer [revisions](#how-many-revisions-to-keep). An old rootfs also remains until its workspaces exist. |
| `has no previous rootfs` | There is no revision with a lower number. See `isolation revisions` and choose one with `--to`. |
| `doesn't support the mapping of the users` | `agent.state_dir` is on a filesystem that can't contain a rootfs. See the [requirements](../isolation.md#requirements). |
| The profile is again as before | The daemon stopped during the upload. The partial files were deleted: repeat the update. |

## Next steps

- [All the options and the permissions](../isolation.md#change-the-profiles-without-a-restart).
- [Follow the changes](../events.md#follow-the-isolation-profiles) from another system.
