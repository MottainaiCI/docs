---
title: "Logs and rotation"
---

Each Pawaanpu daemon can write its log in a file, and opens it again when it receives SIGHUP. So you can rotate the logs while commands and connections continue.

## Three kinds of logs

| Log | Content | Rotation |
| --- | --- | --- |
| Daemon log | Start, listeners, refused requests, errors | With logrotate, described here |
| Audit log | One JSON line for each request: client, operation and result | With logrotate, described here |
| Output of the commands | What the executions print, read with `pawaanpuctl logs` | Automatic, with the limits in `logging.execution` |

An administrator can also read the last lines of the daemon log from another computer, without a file, with [`pawaanpuctl runtime-logs`](cli.md#read-the-daemon-log-with-runtime-logs).

## 1. Write the logs in a file

The option depends on the daemon:

| Daemon | Option | Without the option |
| --- | --- | --- |
| `mottainai-pawaanpu` | `logging.file` and `logging.audit` in the configuration | Standard output; no audit log |
| `pawaanpu-gateway`, `pawaanpu-hostd`, `pawaanpu-relay`, `pawaanpu-events`, `pawaanpu-mcp`, `pawaanpu-tunnel` | `--log-file` on the command line | Standard error |

For the node:

```yaml
logging:
  file: /var/log/mottainai-pawaanpu/node.log
  audit: /var/log/mottainai-pawaanpu/audit.log
```

The two paths must be absolute and different. Create the directory, then restart the node:

```console
$> sudo install -d -m 0755 /var/log/mottainai-pawaanpu
$> sudo systemctl restart mottainai-pawaanpu
```

The other daemons run as the `mottainai-pawaanpu` user, so prepare a file that it can write. If a daemon can't open its log file, it doesn't start.

### With systemd

The services of the optional daemons can't write in `/var/log`. For example, for `pawaanpu-hostd`:

```console
$> sudo install -d -m 0755 /var/log/mottainai
$> sudo touch /var/log/mottainai/pawaanpu-hostd.log
$> sudo chown mottainai-pawaanpu:mottainai-pawaanpu /var/log/mottainai/pawaanpu-hostd.log
$> sudo chmod 0640 /var/log/mottainai/pawaanpu-hostd.log
$> echo 'PAWAANPU_ARGS=--log-file /var/log/mottainai/pawaanpu-hostd.log' | sudo tee -a /etc/mottainai-pawaanpu/hostd.env
$> sudo systemctl edit pawaanpu@hostd
```

In the editor, permit the directory, then restart the service:

```ini
[Service]
ReadWritePaths=/var/log/mottainai
```

If the `.env` file already contains `PAWAANPU_ARGS`, add the option to that line. For `mcp`, the line is `PAWAANPU_ARGS=http --log-file …`. For the tunnel, the service is `pawaanpu-tunnel` and the options are in `tunnel.env`, after the name of the remote: `PAWAANPU_ARGS=host1 --log-file …`.

If you don't need a file, don't change anything: `journalctl -u pawaanpu@hostd` shows the logs, and the journal does its own rotation.

### With OpenRC

The script of the optional daemons already uses `--log-file` and creates `/var/log/mottainai/<daemon>.log`. The node needs the configuration above. The tunnel has no OpenRC script: add the option to the command that starts it.

## 2. Install the rotation

The source contains a logrotate file for each daemon in [`contrib/logrotate`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/develop/contrib/logrotate), with the name of the program. Install only those of the daemons on the machine:

```console
$> sudo make install-logrotate LOGROTATE="mottainai-pawaanpu pawaanpu-hostd"
```

| File | Logs |
| --- | --- |
| `mottainai-pawaanpu` | `/var/log/mottainai-pawaanpu/node.log` and `audit.log` |
| `pawaanpu-gateway`, `pawaanpu-hostd`, `pawaanpu-relay`, `pawaanpu-events`, `pawaanpu-mcp`, `pawaanpu-tunnel` | `/var/log/mottainai/<daemon>.log` |

This is the main part of the file of the node:

```text
/var/log/mottainai-pawaanpu/node.log /var/log/mottainai-pawaanpu/audit.log {
    weekly
    rotate 8
    compress
    delaycompress
    missingok
    notifempty
    sharedscripts
    create 0600 root root
    postrotate
        pkill -HUP -f '^/usr/bin/mottainai-pawaanpu daemon' || true
    endscript
}
```

`sharedscripts` sends one signal for the two files. If you must keep the audit log longer, move it to its own block and increase `rotate`.

## 3. Check it

```console
$> sudo logrotate --debug /etc/logrotate.d/mottainai-pawaanpu
$> sudo logrotate --force /etc/logrotate.d/mottainai-pawaanpu
```

`--debug` changes nothing; `--force` rotates now. You can see the same steps by hand. Rename the files, then use the node before the signal:

```console
$> cd /var/log/mottainai-pawaanpu
$> sudo mv node.log node.log.1 && sudo mv audit.log audit.log.1
$> pawaanpuctl workspace create two
ws-7d7ec5390ea41f02be17
$> sudo wc -l node.log.1 audit.log.1
  4 node.log.1
  6 audit.log.1
```

The request is in `audit.log.1`: the node is still writing in the renamed file. Send the signal and repeat:

```console
$> sudo pkill -HUP -f '^/usr/bin/mottainai-pawaanpu daemon'
$> pawaanpuctl workspace create three
ws-b176fd6da6473d36ff8b
$> sudo ls -l
-rw------- 1 root root  800 Dec 30 09:20 audit.log
-rw------- 1 root root 1600 Dec 30 09:20 audit.log.1
-rw-r----- 1 root root    0 Dec 30 09:20 node.log
-rw-r----- 1 root root  695 Dec 30 09:20 node.log.1
```

The new request is in the new `audit.log`. `node.log` stays empty until the daemon has something to write.

## How SIGHUP works

{{< sequence "One rotation" >}}
actors:
  - {id: l, title: logrotate, detail: Every week}
  - {id: f, title: Directory of the logs, detail: /var/log/mottainai-pawaanpu}
  - {id: d, title: Daemon, detail: mottainai-pawaanpu}
steps:
  - {from: d, to: f, text: "Writes node.log"}
  - {from: l, to: f, text: "Renames it to node.log.1"}
  - {from: d, to: f, text: "Still writes in node.log.1"}
  - {from: l, to: f, text: "Creates an empty node.log"}
  - {from: l, to: d, text: SIGHUP}
  - {from: d, to: f, text: "Opens the path again: writes the new node.log"}
  - {from: l, to: f, text: "Compresses the older files"}
{{< /sequence >}}

| Situation | Effect of SIGHUP |
| --- | --- |
| The daemon has log files | It opens all of them again, and creates those that don't exist |
| The daemon has no log files | Nothing |
| A file can't be opened, for example because the directory is missing | The daemon reports the error on standard error and continues in the previous file |

SIGHUP never stops the daemon: commands, terminals and connections continue. It doesn't read the configuration again: to change an option, restart the daemon.

## If something doesn't work

| Problem | What to check |
| --- | --- |
| The new file stays empty and `.log.1` grows | The signal didn't reach the daemon. Compare the pattern in `postrotate` with `pgrep -af pawaanpu`. |
| With systemd, the daemon doesn't start and reports `read-only file system` | Add the directory to `ReadWritePaths`. |
| The daemon doesn't start and reports `permission denied` | The file or its directory isn't accessible to the `mottainai-pawaanpu` user. |
| logrotate reports `insecure permissions` | The directory is writable by a group or by everyone. Use mode `0755` and root as the owner. |
