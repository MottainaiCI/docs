---
title: "Security: choose the protection"
linkTitle: "Overview"
---

No configuration is right for everybody. A machine for your own builds and one that runs the code of strangers need different protections, and each protection has a price in work, speed or freedom. This section compares the solutions, with what they don't protect, and links to the guide for each one.

Start from one question: **whose code will run, and what can it damage?**

{{< modules "More distance from the code, more work" >}}
columns: 4
nodes:
  - {id: a, title: Your code, detail: [Default configuration], at: [1, 1]}
  - {id: b, title: Colleagues and CI, detail: ["Isolation profile,", network with a list], at: [2, 1], main: true}
  - {id: c, title: AI clients, detail: ["Isolation profile,", better in a machine], at: [3, 1]}
  - {id: d, title: Strangers, detail: ["A virtual machine for each,", destroyed at the end], at: [4, 1]}
edges:
  - {from: a, to: b}
  - {from: b, to: c}
  - {from: c, to: d}
{{< /modules >}}

## Choose by situation

| Situation | Recommended | What remains exposed | Guide |
| --- | --- | --- | --- |
| Only you, with your projects | Default | Everything that the user of the commands can read | [Your first node](../getting-started/first-node.md) |
| Several people or CI jobs on one node | An isolation profile for each client | The kernel, shared by all | [Workspace isolation](../isolation.md) |
| Many users through one gateway | A profile for each delegate, and a closed one as default | The gateway, that can become any of them | [Give each user of the gateway its own isolation](../getting-started/delegated-isolation.md) |
| Builds that install packages | A profile with a rootfs | The same, and the sites of the packages | [Install packages in a workspace](../getting-started/install-packages.md) |
| Administration of the node | A dedicated client with `sudo`, and an isolated profile with limits as default | The whole node, to that client | [Administer and isolate on the same node](../getting-started/host-packages.md#5-administer-and-isolate-on-the-same-node) |
| A daemon started without `root` | Only one client, in a small environment | The daemon and its keys, to every command | [Daemon without root](execution.md#daemon-without-root) |
| An AI client on your projects | A profile with the proxy, and few directories in `roots` | What you put in the workspace, sent to the permitted sites | [Let an AI client build your project](../getting-started/ai-client/_index.md) |
| CI jobs with code that you don't know | A new virtual machine for each task | The network, if the machine has one | [Mottainai CI tasks](../getting-started/mottainai-ci.md#5-use-a-new-virtual-machine-for-each-task) |
| Machines on request for many people | `pawaanpu-hostd`, with flavors and limits | The host, to who administers `pawaanpu-hostd` | [Create virtual machines on request](../getting-started/vm-flavors.md) |
| Deploy on Kubernetes from CI | A profile that reaches only the API, and an account with few rights | The namespace of that account | [Deploy only for one project](../use-cases/kubernetes/deploy.md#only-for-one-project) |

## The pages of this section

| Page | It compares |
| --- | --- |
| [Where commands run](execution.md) | Default, `sudo`, isolation profiles, rootfs, containers and virtual machines. Also their network and the limits of memory, CPU and processes. |
| [Who connects, and how](connections.md) | Certificates, Unix sockets, SSH, relay, `pawaanpu-hostd`, gateway with tokens or OIDC |
| [Kernel, modules and Secure Boot](kernel.md) | What signatures protect, and what is missing in the example machines |

## What no solution protects

- **A client with permission to run commands.** A [policy](../access.md#policies) limits the operations of the API, not what a command does. Only the isolation and the virtual machines limit the command.
- **Data sent to a permitted site.** The [proxy](../proxy.md#limits) checks where a connection goes, not its content.
- **A secret used by a malicious command.** It can [print it or send it](../secrets.md#limits). Give credentials with few rights and a short life.
- **The machine below.** Who is `root` on a node reads everything on it. Who controls the host of a virtual machine can read its disk and its memory.

## Before you open a node to others

1. **Write `allowed` on each listener.** [Empty means every certificate of your CA](../access.md).
2. **Keep `ca.key` away from the nodes.** Who has it can become any client.
3. **Assign an isolation profile** to each client that doesn't administer the node.
4. **Choose the network of the commands.** Prefer `none`, then the proxy with a short list.
5. **Set limits** for memory, CPU and processes. **They are off by default, also with a profile:** they need `limits` in the profile and [`execution.cgroup_parent`](execution.md#the-limits-of-the-resources), different for systemd and OpenRC. The disk space isn't limited: use a separate file system.
6. **Limit the ports** 8443 – 8445 with the firewall to the networks of the clients.
7. **Turn on `logging.audit`**, to know [who did what](../setup.md#monitor-it).
8. **Plan how to exclude somebody.** There's no list of revoked certificates: you remove the name from `allowed`, or from the rules of the gateway. By default certificates last one year: with a shorter life, who is excluded leaves by itself. At the end of a certificate the node also closes the open connections.
9. **Update the kernel of the node.** It's the wall between the isolated workspaces.
