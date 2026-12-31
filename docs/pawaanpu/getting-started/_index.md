---
title: "Getting started with Pawaanpu"
linkTitle: "Choose a use case"
---

Each guide covers one use case, from the configuration to the result. Start with the first two, or go straight to the third if you prefer to try Pawaanpu in a virtual machine. Then open the ones you need. Commands start with `$>` and the lines without it are the output. The **Copy** button takes only the commands. The output comes from real runs: IDs, dates and sizes will differ on yours.

The guides use these machines. You can also use a single one for all of them.

| Machine | Name in the guides | Runs |
| --- | --- | --- |
| Node | `build1.example.org` | The daemon and your commands |
| Client | Your computer | `pawaanpuctl` |
| Gateway, only for the HTTPS guides | `gateway.example.org` | `pawaanpu-gateway` |

## Start here

| Guide | You will |
| --- | --- |
| [1. Your first node](first-node.md) | Install the daemon, create the certificates and run a command from your computer. |
| [2. Your first build](first-build.md) | Upload a project, build it and download the result. Also background commands, secrets and shells. |
| [3. A node in a virtual machine](virtual-machine.md) | Build an image, start a machine with its own kernel, run a command through vsock and throw it away. Complete: it doesn't need the other guides. |
| [3b. Without vsock](virtual-machine-tcp.md) | Do the same where `/dev/vhost-vsock` isn't available, through three local ports. |

## Install several nodes

| You want to | Guide |
| --- | --- |
| Install containers or hosts with one command | [Nodes with lxd-compose or ssh-compose](compose.md) |

## Choose where commands run

| You want to | Guide |
| --- | --- |
| Install packages without changing the node | [Install packages in a workspace](install-packages.md) |
| Install packages on the node itself, with `sudo` | [Install packages on the node](host-packages.md) |
| Replace that system without stopping the node | [Update a rootfs while the node works](update-profiles.md) |
| Do it on a node that is an Incus or LXD container | [Install packages on a node in an Incus container](incus-container.md) |
| Give the commands a network with NAT or a VPN, or publish a service | [Give the workspaces a network with NAT](network-nat.md) |
| Build for ARM64 on an AMD64 node | [Build for another architecture](another-architecture.md) |

## Reach nodes on other networks

| Where the node is | Guide |
| --- | --- |
| In virtual machines of another computer | [Reach virtual machines from another computer](hostd.md) |
| In a new virtual machine, created when you need it | [Create virtual machines on request](vm-flavors.md) |
| In a virtual machine with a ready image of a distribution | [Find the images for the virtual machines](image-remotes.md) |
| In virtual machines that stay, for builds or daily work | [Keep virtual machines and maintain them](persistent-vms.md) |
| Behind a NAT or a firewall | [Reach a node behind a NAT](relay.md) |
| On a machine that accepts SSH | [Reach a node through SSH](tunnel.md) |

## Connect other systems

| You want to | Guide |
| --- | --- |
| Use the nodes with `curl` and a token | [Offer a REST API with the gateway](gateway.md) |
| With different rights for each person, on virtual machines | [Control who can do what on your machines](gateway-hostd.md) |
| Give each of them different files and network | [Give each user of the gateway its own isolation](delegated-isolation.md) |
| See a complete sign-in with an identity provider | [Try OIDC with Dex](oidc-demo.md) |
| Receive a notification when a command ends | [Send the events to other systems](events.md) |

## Complete jobs

[Other use cases](../use-cases/_index.md) contains longer examples, such as [testing the ISO images of a distribution](../use-cases/test-iso.md).

## Choose the protection

[Security](../security/_index.md) helps you to choose between these guides, from the code that you run and from who uses the node.

## Choose who connects

| Client | Credential | Name on the node | Guide |
| --- | --- | --- | --- |
| Person or service with `pawaanpuctl` or the SDK | Certificate | `cert:alice` | [Your first node](first-node.md) |
| Program on the node | Linux user | `uid:1001` | [Connect a program on the node](local-user.md) |
| CI job or script over HTTPS | Service account token | `delegated:token:ci` | [Run commands over HTTPS](https-token.md) |
| Person or service of your identity provider | OIDC access token | `delegated:oidc:8f3a…` | [Sign in with OIDC](oidc.md) |
| Certificate over HTTPS | Certificate on the gateway | `delegated:mtls:alice` | [Run commands over HTTPS](https-token.md#7-accept-certificates-too) |
| AI client on your computer | Certificate of its own | `cert:assistant` | [Let an AI client build your project](ai-client/_index.md) |
| Mottainai CI agent | Certificate | `cert:mottainai-agent` | [Run Mottainai CI tasks](mottainai-ci.md) |

In `access.allowed` and `access.identities`, write certificates and Linux users without a prefix (`alice`, `1001`), and gateway users with the full name (`delegated:token:ci`).
