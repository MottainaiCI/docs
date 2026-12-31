---
title: "Network and proxy of the cluster"
linkTitle: "1. Network and proxy"
---

Prepare on the host the private network of the [three machines](_index.md) and the proxy that gives them the images. Do it once for all the scenarios.

You need the host of [Virtual machines on request](../../getting-started/vm-flavors.md), root access, `nftables`, `iproute2`, `socat`, and `mottainai-pawaanpu` also on the host: here it's the proxy.

## 1. Create the network

Copy the files from the sources:

```console
$> cd integrations/examples/kubernetes
$> sudo install -m 0755 k8s-net /usr/local/sbin/
$> sudo install -m 0644 k8s-net.nft /etc/
```

In `/etc/k8s-net.nft`, replace `dns` with the address of your DNS server. Then create the network:

```console
$> sudo k8s-net
$> ip -br addr
k8s-br           UP             fe80::44b:dfff:fe96:cfef/64 
k8s-tap1         DOWN           
k8s-tap2         DOWN           
k8s-tap3         DOWN           
k8s-lan@if2      UP             fe80::6468:fcff:fee7:cbe7/64 
k8s-up@if3       UP             10.77.1.1/30 fe80::4c2a:aaff:fe93:4b5e/64 
$> sudo nsenter --net=/run/netns/k8s ip -br addr
lan0@if6         UP             10.77.0.1/24 fe80::10e5:dbff:fe40:449f/64 
wan0@if7         UP             10.77.1.2/30 fe80::7893:73ff:fe07:8d0f/64 
```

| Device | Where | Use |
| --- | --- | --- |
| `k8s-br` | Host | The switch of the cluster. It has no IPv4 address, so the machines don't reach the host with it. |
| `k8s-tap1`, `2`, `3` | Host | The network cards of the machines. They belong to the user of `pawaanpu-hostd`, that therefore doesn't need to be root. They're `UP` when a machine uses them. |
| `lan0` | Namespace `k8s` | The gateway of the machines |
| `wan0`, `k8s-up` | Namespace and host | The exit |

The script uses the user `mottainai-pawaanpu`. If `pawaanpu-hostd` runs as another one, set `K8S_NET_USER`. The network doesn't survive a restart of the host: run the script again, or use it in a [hook](../../setup.md#run-scripts-at-start-and-stop). `k8s-net stop` removes everything.

### What can leave

{{< modules "The path of the packets" >}}
columns: 3
zones:
  - {title: Namespace k8s, at: [2, 1, 2, 3]}
nodes:
  - {id: vm, title: Machine, detail: [10.77.0.12], at: [1, 2]}
  - {id: dns, title: "10.77.0.1:53", detail: [Sent to your DNS server], at: [2, 1]}
  - {id: nat, title: Firewall and NAT, detail: ["Other ports, only to", public addresses], at: [2, 2], main: true}
  - {id: no, title: Refused, detail: ["Ports 80 and 443,", "your networks, the host"], at: [2, 3]}
  - {id: host, title: Host, detail: ["Sees only 10.77.1.2,", second NAT], at: [3, 2]}
edges:
  - {from: vm, to: nat}
  - {from: nat, to: host}
{{< /modules >}}

There are two translations. The namespace replaces the address of the machine with `10.77.1.2`, and the host replaces that with its own. In this way all the rules of the cluster are in one place, and the host needs only one.

The counters show what passed and what was refused:

```console
$> sudo nsenter --net=/run/netns/k8s nft list ruleset | grep counter
		counter packets 4 bytes 987 reject
		iifname "lan0" meta l4proto { tcp, udp } th dport { 80, 443 } counter packets 12 bytes 720 reject
		iifname "lan0" oifname "wan0" ip daddr != { 10.0.0.0/8, … } counter packets 92 bytes 19576 accept
		iifname "lan0" counter packets 2 bytes 120 reject
		oifname "wan0" ip saddr 10.77.0.0/24 counter packets 127 bytes 22168 masquerade
```

## 2. Define the list of the registries

This isolation profile is the whitelist. Save it on the host as `/etc/mottainai-pawaanpu/profiles/images.yml`:

```yaml
network: proxy
proxy:
  allow:
    # Docker Hub, and the storage of its layers.
    - registry-1.docker.io
    - auth.docker.io
    - "*.docker.com"
    - "*.r2.cloudflarestorage.com"
    # The components of Kubernetes, for kubeadm.
    - registry.k8s.io
    - "*.registry.k8s.io"
    - "*.pkg.dev"
    # Cilium: the images and its chart.
    - quay.io
    - "*.quay.io"
    - helm.cilium.io
    # The example with a git repository: its files and its image.
    - github.com
    - ghcr.io
    - pkg-containers.githubusercontent.com
# The socket for the machines.
writable: [/run/k8s-proxy]
```

Remove what your scenario doesn't use: k3s needs only Docker Hub. Permit the profile to who creates the workspace, for example on the local socket, in `/etc/mottainai-pawaanpu/config.yml`:

```yaml
transports:
  unix:
    enabled: true
    access:
      isolation_allowed: [images]
```

```console
$> sudo install -d -m 1777 /run/k8s-proxy
$> sudo mottainai-pawaanpu print
$> sudo systemctl restart mottainai-pawaanpu
```

## 3. Give the proxy to the machines

The proxy listens only on `127.0.0.1:3128` of its workspace, where the machines can't arrive. Two `socat` carry that port to the gateway, through a socket. They don't decide anything: each request is still checked by `mottainai-pawaanpu`.

{{< modules "From a machine to a registry" >}}
columns: 4
zones:
  - {title: Namespace k8s, at: [2, 1, 2, 1]}
  - {title: Workspace images, at: [3, 1, 3, 1]}
nodes:
  - {id: c, title: containerd, detail: ["HTTPS_PROXY=", "10.77.0.1:3128"], at: [1, 1]}
  - {id: g, title: socat, detail: ["10.77.0.1:3128 to", proxy.sock], at: [2, 1]}
  - {id: w, title: socat, detail: [proxy.sock to, "127.0.0.1:3128"], at: [3, 1]}
  - {id: d, title: mottainai-pawaanpu, detail: ["Checks the list, then", connects], at: [3, 2], main: true}
  - {id: r, title: Registry, detail: [registry.k8s.io], at: [4, 2]}
edges:
  - {from: c, to: g}
  - {from: g, to: w}
  - {from: w, to: d}
  - {from: d, to: r}
{{< /modules >}}

```console
$> ws=$(sudo pawaanpuctl workspace create --isolation images images)
$> sudo pawaanpuctl run -d --name proxy $ws -- socat \
     UNIX-LISTEN:/run/k8s-proxy/proxy.sock,fork,mode=0666,unlink-early TCP:127.0.0.1:3128
exe-34cb72d895b816f0b96c
$> sudo systemd-run --unit k8s-proxy nsenter --net=/run/netns/k8s socat \
     TCP-LISTEN:3128,bind=10.77.0.1,reuseaddr,fork UNIX-CONNECT:/run/k8s-proxy/proxy.sock
```

Every user of the host can use the socket. To avoid it, restrict the permissions of `/run/k8s-proxy`.

## 4. When an image doesn't arrive

A registry often sends the client to another domain for the layers. If it isn't in the list, the download fails with `Forbidden`:

```console
$> crictl pull quay.io/prometheus/busybox:latest
… failed to do request: Head "https://quay.io/v2/prometheus/busybox/manifests/latest": Forbidden
```

The log of the daemon on the host contains the exact name to add:

```console
$> sudo pawaanpuctl runtime-logs | grep "refused by the isolation"
{"address":"cdn.registry.k8s.io:443","level":"warning","msg":"connection refused by the isolation","time":"2026-12-31T00:13:28Z","workspace":"ws-410f1d5b7c6fb26f53fc"}
{"address":"europe-west8-docker.pkg.dev:443","level":"warning","msg":"connection refused by the isolation","time":"2026-12-31T00:14:11Z","workspace":"…"}
```

In our tests `kubeadm` stopped here twice, and these two lines are the reason for `*.registry.k8s.io` and `*.pkg.dev`. The mirror changes with your position. The rules belong to the workspace: after a change create a new one, and start the first `socat` again.

## If it doesn't work

| Problem | Solution |
| --- | --- |
| The machines don't reach each other, and Docker is on the host | Docker refuses the forwarded traffic, also on the bridges. Permit it: `sudo iptables -I DOCKER-USER -i k8s-br -j ACCEPT`, and the same with `-i k8s-up` and `-o k8s-up`. |
| `could not configure /dev/net/tun` | The user of `pawaanpu-hostd` isn't that of the devices. With systemd, add also `DeviceAllow=/dev/net/tun rw` to its unit. |
| `Proxy CONNECT aborted` | One of the two `socat` isn't running. Look at `pawaanpuctl ps` and `systemctl status k8s-proxy`. |

Next: [create the virtual machines](machines.md).
