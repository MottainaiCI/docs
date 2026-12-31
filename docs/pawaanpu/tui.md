---
title: "Browse from the terminal"
linkTitle: "Terminal UI"
---

`pawaanpuctl tui` shows your machines, their workspaces and their commands in an interactive terminal. You move with the arrows instead of copying IDs from one command to the next. It works like the [TUI of `mottainai-cli`](../usage/cli.md#monitor-from-a-terminal).

{{< modules "Enter goes down, Esc returns" >}}
columns: 5
nodes:
  - {id: p, title: Profiles, detail: [Saved connections], at: [1, 1], main: true}
  - {id: g, title: Guests, detail: [Only with a host], at: [2, 1]}
  - {id: w, title: Workspaces, detail: [Of the runtime], at: [3, 1]}
  - {id: e, title: Executions, detail: [Of the workspace], at: [4, 1]}
  - {id: l, title: Logs, detail: [Live output], at: [5, 1]}
edges:
  - {from: p, to: g}
  - {from: g, to: w}
  - {from: w, to: e}
  - {from: e, to: l}
{{< /modules >}}

## Start

[Save your connections](profiles.md) first, then:

```console
$> pawaanpuctl tui
```

The first view is the list of the profiles. Press `Enter` on one of them:

- **Profile with a host:** you see the guests of `pawaanpu-hostd`. `Enter` on a guest opens its workspaces.
- **Other profiles:** you see immediately the workspaces of the runtime.

```text
Profile: lab               <enter> open   <u> undrain        <esc> back
Address: localhost:8446    <d> describe   <w> renew          <q> quit
Guest:   -                 </> filter     <ctrl+d> destroy
Version: 0.1.0             <s> shell      <:> command
                           <n> drain      <?> help
───────────────────────────────────────────────── guests[2] ──────────────────────────────────────────────────
 ID             STATE   HEALTH  FLAVOR  OWNER  EXPIRES  ADDRESSES  CPU    DISK         ACTIONS
 k8s-1-70ed9cc9 running healthy k8s-1   alice  in 1h    10.77.0.11 0.09/2 2.0/18.2 GiB drain,undrain,renew,s…
 k8s-2-7a34cf4d running healthy k8s-2   alice  in 1h    10.77.0.12 0.17/2 2.0/18.2 GiB drain,undrain,renew,s…

 <profiles>   <guests>
```

See [the meaning of `ADDRESSES`, `CPU` and `DISK`](getting-started/vm-flavors.md#addresses-cpu-and-disk). A narrow terminal omits the last columns: with 80 characters you see up to `CPU`. The last column, `SOURCE`, is the [discovery](remote.md#find-the-guests-automatically) that found the guest. `d` shows everything.

The header shows the keys available for the selected row. The last line shows where you are.

| Command | Result |
| --- | --- |
| `pawaanpuctl -p lab tui` | Opens the profile `lab` immediately. `Esc` returns to the list. |
| `pawaanpuctl tui --readonly` | Disables shells and every action that changes something |
| `pawaanpuctl tui --refresh 10s` | Changes the interval of the refresh. Default: 5 seconds, `0` disables it. |

Without a profile, the connection of the [options and variables](profiles.md#which-value-is-used), if you defined one, is the first row with the name `(current)`.

## Keys

| Key | Where | Action |
| --- | --- | --- |
| `Enter` | Everywhere | Open. On an execution, show its logs. |
| `Esc` | Everywhere | Remove the filter, or return to the previous view |
| `d` | Everywhere | Describe the object in YAML |
| `/` | Everywhere | Filter the rows with a regular expression |
| `<`, `>`, `!` | Everywhere | Choose the column to sort, reverse the order |
| `s` | Guests, workspaces | Open a [shell](cli.md#open-a-shell). On a guest it uses a temporary workspace. |
| `t`, `o`, `b` | Guests | Start, stop, reboot |
| `n`, `u` | Guests | [Drain](getting-started/persistent-vms.md#5-reboot-without-breaking-the-tasks), undrain |
| `w` | Guests | Renew the expiration, with the default duration of the host |
| `a` | Executions | Attach to a running execution |
| `x` | Executions | Cancel |
| `Ctrl-D` | Guests, workspaces | Destroy the machine, or remove the workspace |
| `f`, `w` | Logs | Follow the end of the output, wrap the long lines |
| `?`, `q` | Everywhere | Help, return or quit |

Stop, reboot, drain, cancel and `Ctrl-D` ask for a confirmation. A workspace with a running command isn't removed: cancel its executions first.

For the guests, you see only the actions that the [host permits you](remote.md#start-and-stop-the-guests).

## Change view with a command

Press `:` and write a name. `Tab` completes it.

| Command | View |
| --- | --- |
| `:profiles`, `:ctx` | Profiles. `:ctx build1` opens one of them. |
| `:guests`, `:g` | Guests of the host |
| `:workspaces`, `:ws` | Workspaces |
| `:executions`, `:ps` | All the executions. `:ps running` shows only those not finished. |
| `:q` | Quit |

## Shells

During a shell or an attach, the TUI leaves the terminal to the command and returns at its end. Press `Ctrl-]` to leave the command running: you find it in `:ps running`, and `a` returns to it.

## Limits

- **Logs:** a long output starts from its last 512 KiB, and the view keeps the last 5000 lines without colors. For the whole output, use `pawaanpuctl logs`.
- **Guests:** to open a guest it must be running and yours, or shared with you. For the other guests of a host, create a profile with their endpoint.
- **Not available yet:** flavors, isolation profiles, secrets, transfers and events. Use the [other commands](cli.md#command-reference).
