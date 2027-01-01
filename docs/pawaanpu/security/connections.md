---
title: "Security: who connects, and how"
linkTitle: "Who connects, and how"
---

Every solution answers two questions: who proves the identity of the client, and who can read the traffic. [Access and listeners](../access.md) explains the options.

| Solution | Identity | Who can read the traffic | Ports to open on the node |
| --- | --- | --- | --- |
| [Direct, with certificates](#direct-with-certificates) | Certificate | Nobody in the middle | 8443 – 8445, or none with vsock |
| [Unix socket](#unix-socket) | Linux user | It stays on the machine | None |
| [SSH tunnel](#ssh-tunnel) | SSH key, and also the certificate if you want | Nobody, or the SSH server without certificates | That of SSH |
| [Relay](#relay) | Certificate | Nobody: the relay sees names, addresses and sizes | None, the node connects to the relay |
| [`pawaanpu-hostd`](#pawaanpu-hostd) | Certificate | Nobody on the network. Who administers the host controls its machines. | Those of the host |
| [Gateway](#gateway-with-tokens-or-oidc) | Token, OIDC or certificate | **The gateway** | Those of the node, only to the gateway |

## Direct, with certificates

- **Pros:** both sides prove who they are, with TLS 1.3. No service in the middle can read or change the commands.
- **Cons:** you distribute certificates and private keys. There's no list of revoked certificates: to exclude a client you change each node. When a certificate expires, its open connections, sessions and commands end too. With an empty `allowed`, every certificate of the CA enters.
- **Use it for** a few people or services that you know.
- **Guides:** [Your first node](../getting-started/first-node.md), [a virtual machine with vsock](../getting-started/virtual-machine.md), [without vsock](../getting-started/virtual-machine-tcp.md).

## Unix socket

- **Pros:** no certificate to protect. The kernel tells the daemon which Linux user connects.
- **Cons:** only from the same machine. `root` and the user of the daemon enter by default, and `root` is an administrator. Who becomes a permitted user has its rights.
- **Use it for** programs that work on the node.
- **Guide:** [Connect a program on the node](../getting-started/local-user.md).

## SSH tunnel

- **Pros:** it uses the access that you already control, without new ports. `pawaanpu-tunnel` never connects to a host that it can't verify.
- **Cons:** if you connect to a Unix socket, all who use that SSH user are the same client for Pawaanpu. Add the certificates to distinguish them. An SSH account can often do more than Pawaanpu: limit it too.
- **Use it for** machines that already accept SSH.
- **Guides:** [Reach a node through SSH](../getting-started/tunnel.md), [use a certificate instead](../getting-started/tunnel.md#6-use-a-certificate-instead).

## Relay

- **Pros:** the node opens no port, and TLS continues to the node. Who takes the relay can interrupt the connections, not read them.
- **Cons:** one more public machine to maintain. It knows who talks with whom, and when.
- **Use it for** nodes behind a NAT.
- **Guide:** [Reach a node behind a NAT](../getting-started/relay.md), with [what the relay can do](../getting-started/relay.md#8-check-what-the-relay-can-do).

## pawaanpu-hostd

- **Pros:** `manage.access` decides who creates and stops which machines, with limits for each user. A user doesn't see the machines of the others. Who is [removed from a shared machine](../getting-started/vm-flavors.md#8-share-a-machine) leaves immediately, if the machine answers: for the other case, choose [`strict_revocation`](../getting-started/vm-flavors.md#if-the-machine-doesnt-confirm). The connection arrives encrypted to the machine.
- **Cons:** on the ports of the machines it only forwards bytes, so it can't recognize the clients: who isn't admitted can still [occupy the connections](../getting-started/gateway-hostd.md#10-close-the-ports). Who controls the host controls the machines, their disks and their keys.
- **Use it for** machines on request, on a host administered by few people.
- **Guides:** [Reach virtual machines from another computer](../getting-started/hostd.md), [machines on request](../getting-started/vm-flavors.md), [share a machine](../getting-started/vm-flavors.md#8-share-a-machine).

## Gateway with tokens or OIDC

- **Pros:** one HTTPS port and the rules in one place. The nodes never receive the tokens and admit only `delegated:*`. To exclude somebody you change one file.
- **Cons:** it reads the requests of its users, and holds the key of the delegation CA: **who takes the gateway can become any delegated user**. Limit it on the nodes with `delegated_policy` and `delegated_isolation`, that apply also in that case.
- **Use it for** many people, or clients without certificates.

| Credential | Pros | Cons | Guide |
| --- | --- | --- | --- |
| Token | Works with `curl` and every CI | It doesn't expire if you don't write `expires`. Who copies it can use it. | [Run commands over HTTPS](../getting-started/https-token.md) |
| OIDC | The accounts, and their closure, remain with your provider. Tokens have a short life. | You depend on the provider. Choose a [claim that users can't change](../getting-started/oidc.md#3-configure-the-gateway). | [Sign in with OIDC](../getting-started/oidc.md), [try it with Dex](../getting-started/oidc-demo.md) |
| Certificate | No token to steal from a log | The same limits of the direct connection | [Accept certificates too](../getting-started/https-token.md#7-accept-certificates-too) |

[Give each user of the gateway its own isolation](../getting-started/delegated-isolation.md) shows the delegates with different profiles, and what a stolen key of the gateway permits. Without `delegated_isolation`, a new user has no isolation.

[Control who can do what on your machines](../getting-started/gateway-hostd.md) puts the gateway, the policies and `pawaanpu-hostd` together, and tries to break the rules.

## AI clients

An AI client is a user that reads texts written by others, and those texts can try to give it orders.

- **Give it its own certificate**, never yours, with a policy and an isolation profile of the node: the AI client can't change them.
- **In `roots`** put only the directory of the project.
- **Keep the confirmation** in the AI client for the operations that create or destroy machines.
- **Store the secrets yourself**: the AI client receives [only their ID](../secrets.md#store-it-once-use-it-many-times). A command that it starts can still print the value.
- **Guides:** [AI clients with MCP](../mcp.md#limit-the-consequences), [check the limits](../getting-started/ai-client/_index.md#6-check-the-limits), [machines for an AI client](../getting-started/vm-flavors.md#9-give-the-machines-to-an-ai-client).

## Mottainai CI

The agent is a client as the others, with a certificate. By default all its tasks on a node are the same client and the same user, also those of different projects.

- **Assign a profile** to the certificate of the agent, or use [a new machine for each task](../../setup/agents/pawaanpu-vm.md).
- **The secrets** arrive to the node only for their task, but [the server stores them without encrypting them](../secrets.md#secrets-of-mottainai-ci): protect its database and the backups.
- **Guides:** [Run Mottainai CI tasks](../getting-started/mottainai-ci.md), [Pawaanpu runtimes](../../setup/agents/pawaanpu.md).
