---
title: "Logs and rotation"
---

The server, the agent and the scheduler write their logs on standard output, or in a file that you can rotate without a restart. For the Pawaanpu daemons, see [their page](../pawaanpu/logs.md).

## Choose where the logs go

| Setup | What to do |
| --- | --- |
| systemd | Leave `general.logfile` empty and read the journal: `journalctl -u mottainai-agent -f`. The journal does its own rotation. |
| Container | Leave `general.logfile` empty. The container engine collects the output. |
| File | Set `general.logfile` and configure logrotate, as described below. |

The example configurations in the source already contain `logfile`. Remove it if you want the journal.

## 1. Write the logs in a file

Set a different file in the configuration of each daemon:

```yaml
general:
  loglevel: info
  logfile: /var/log/mottainai/mottainai-agent.log
```

`loglevel` can be `debug`, `info`, `warn` or `error`. Changing it requires a restart.

The daemon doesn't create the directory, and its user must be able to write the file. The first time, prepare both:

```console
$> sudo install -d -m 0755 /var/log/mottainai
$> sudo touch /var/log/mottainai/mottainai-agent.log
$> sudo chown mottainai-agent:mottainai /var/log/mottainai/mottainai-agent.log
$> sudo chmod 0640 /var/log/mottainai/mottainai-agent.log
$> sudo systemctl restart mottainai-agent
```

If the daemon can't open the file, it starts anyway, writes a warning and uses standard output.

This is the log of the daemon. The output of each task is a separate file, which you read from the [dashboard](../usage/dashboard.md) or with `mottainai-cli task log`.

## 2. Install the rotation

The source contains one logrotate file for each daemon:

| Daemon | File |
| --- | --- |
| `mottainai-server` | `contrib/logrotate/mottainai-server` |
| `mottainai-agent` | `mottainai-agent/contrib/logrotate/mottainai-agent` |
| `mottainai-scheduler` | `mottainai-scheduler/contrib/logrotate/mottainai-scheduler` |

Copy only those of the daemons on the machine, by hand or with `make`:

```console
$> sudo make install-logrotate LOGROTATE=mottainai-agent
```

This is the main part of the file of the agent:

```text
/var/log/mottainai/mottainai-agent.log {
    weekly
    rotate 8
    compress
    delaycompress
    missingok
    notifempty
    create 0640 mottainai-agent mottainai
    postrotate
        pkill -HUP -f '^/usr/bin/mottainai-agent ' || true
    endscript
}
```

Change the path, the user in `create` and the program in `postrotate` if yours are different. The second block of the file rotates the `.out.log` files written by OpenRC. The supervisor keeps them open, so they use `copytruncate` instead of a signal.

## 3. Check it

`--debug` shows what logrotate would do and changes nothing. `--force` rotates now:

```console
$> sudo logrotate --debug /etc/logrotate.d/mottainai-agent
$> sudo logrotate --force /etc/logrotate.d/mottainai-agent
$> ls -l /var/log/mottainai
```

The new file can stay empty until the daemon has something to write.

## How SIGHUP works

A process that has opened a file continues to write in it after a rename. The signal tells the daemon to open the path again:

{{< sequence "One rotation" >}}
actors:
  - {id: l, title: logrotate, detail: Every week}
  - {id: f, title: Directory of the logs, detail: /var/log/mottainai}
  - {id: d, title: Daemon, detail: server, agent or scheduler}
steps:
  - {from: d, to: f, text: "Writes agent.log"}
  - {from: l, to: f, text: "Renames it to agent.log.1"}
  - {from: d, to: f, text: "Still writes in agent.log.1"}
  - {from: l, to: f, text: "Creates an empty agent.log"}
  - {from: l, to: d, text: SIGHUP}
  - {from: d, to: f, text: "Opens the path again: writes the new agent.log"}
  - {from: l, to: f, text: "Compresses the older files"}
{{< /sequence >}}

| Situation | Effect of SIGHUP |
| --- | --- |
| `general.logfile` is set | The daemon opens the file again, and creates it if it doesn't exist |
| `general.logfile` is empty | Nothing |
| The file can't be opened, for example because the directory is missing | The daemon reports the error on standard error and continues in the previous file |

SIGHUP never stops the daemon and never interrupts tasks. It doesn't read the configuration again: to change an option, restart the daemon.

To rotate by hand, or with another tool, use the same two steps:

```console
$> sudo mv /var/log/mottainai/mottainai-agent.log /var/log/mottainai/mottainai-agent.log.1
$> sudo pkill -HUP -f '^/usr/bin/mottainai-agent '
```

Don't compress or delete the renamed file before the signal: the daemon is still writing in it. For this reason the examples use `delaycompress`.

## If something doesn't work

| Problem | What to check |
| --- | --- |
| The new file stays empty and `.log.1` grows | The signal didn't reach the daemon. Compare the pattern in `postrotate` with `pgrep -af mottainai-agent`. |
| The logs are in the journal and not in the file | The file wasn't writable at the start. Look for `Log file not available` in the journal. |
| logrotate reports `insecure permissions` | The directory is writable by a group or by everyone. Use mode `0755` and root as the owner. |
| The file doesn't change after a new `logfile` value | Restart the daemon. |
