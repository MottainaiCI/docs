---
title: "Manage the cluster from the browser"
linkTitle: "M. Web interface"
---

Use the web interface of Incus on the three nodes, with the same permissions of the command line.

You need the [cluster](cluster.md). The interface is the package `www-apps/incus-ui` of Macaroni OS. It's for Incus: for LXD there is no package.

{{< modules "The browser and the cluster" >}}
columns: 3
nodes:
  - {id: b, title: Browser, detail: [On your computer], at: [1, 1]}
  - {id: w, title: incus webui, detail: [On your computer, adds the certificate], at: [2, 1], main: true}
  - {id: i, title: Any node, detail: ["Port 8443:", "interface in /ui/, API in /1.0"], at: [3, 1]}
edges:
  - {from: b, to: w, text: localhost}
  - {from: w, to: i, text: TLS}
{{< /modules >}}

The interface is a group of static files: it has no users and no service of its own. `incusd` publishes them on the same port of the API, and the browser then uses the API as `incus` does.

## 1. Activate it on the nodes

[`ssh-compose`](compose.md) installs and activates it with the cluster, and the image of [`build.sh`](cluster.md#2-build-the-image) already contains it. By hand, on each node:

```console
$> anise install www-apps/incus-ui
$> echo 'INCUSD_UI="/usr/share/incus-ui"' >> /etc/conf.d/incus
$> rc-service incus restart
```

[`ui.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/nodes/ui.sh) does the last two steps, and doesn't restart anything if it's already active.

- **The containers continue** during `restart`. Don't use `stop` and `start`: `stop` turns them off.
- **On a cluster in use** restart one node at a time, and wait for `ONLINE` in `incus cluster list`.
- **Do it before you add nodes**: a restart cancels the tokens of `incus cluster add` that aren't used yet. The message on the new node is `No matching cluster join operation found`.

Verify each node:

```console
$> curl -sk -o /dev/null -w '%{http_code}\n' https://10.78.0.11:8443/ui/
200
```

With `404` the variable isn't read, or `/usr/share/incus-ui/index.html` is missing.

## 2. Enter from your computer

The simplest way needs only the command `incus`, and no certificate in the browser. On a node, create a token:

```console
$> incus config trust add laptop -q
```

On your computer:

```console
$> incus remote add cluster "<token>"
$> incus webui cluster:
Web server running at: http://127.0.0.1:38439/ui?auth_token=…
```

Open that address: `incus` adds your certificate to each request. It works until you stop the command. Who has the address with its token enters with your permissions, so don't share it.

Without the command `incus`, open `https://10.78.0.11:8443`. The page **Login with TLS** guides you to create a certificate, import it in the browser and make the cluster trust it. The browser doesn't know the certificate of the cluster: compare its fingerprint with that of `incus info` on the node before you accept it.

Each node shows the whole cluster: if one is turned off, use the address of another.

## 3. Limit a user to a project

The permissions are those of the certificate. With the project `ci` of [Workspaces](workspaces.md):

```console
$> incus config trust add bob --restricted --projects ci -q
```

`bob` uses the same commands of the step 2. In the interface there is only the project `ci`; for the others it answers `Project default could not be loaded`.

## What to know

- **The networks of OVN** of these pages are visible in **Networking**. The VLANs created with `ovn-nbctl` aren't, because Incus doesn't know them.
- **Port 8443** is on the administration network. Don't publish it with a floating address.

## Remove it

On each node:

```console
$> sed -i '/^INCUSD_UI=/d' /etc/conf.d/incus
$> rc-service incus restart
$> anise uninstall www-apps/incus-ui
```
