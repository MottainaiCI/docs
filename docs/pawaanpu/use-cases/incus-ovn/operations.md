---
title: "Maintenance and monitoring of the nodes"
linkTitle: "I. Maintenance"
---

`mottainai-pawaanpu` is a service on each node. Use it to check the cluster, and to empty, update and restart a node without stopping the services.

It enters through vsock, a direct channel with the host. It works also when the network of the node is wrong, that with Open vSwitch can happen.

You need the [cluster](cluster.md).

The configuration is [`config.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/incus-ovn/config.yml), already in the image. Who has the right to a machine in `manage.access` of `pawaanpu-hostd` is `root` on that node: give it only to the administrators of the cluster.

## Monitor

`ovn-node check` ends with an error if a service, a database or a member isn't valid. Use its exit code:

```console
$> for n in 1 2 3; do run $n ovn-node check >/dev/null || echo "incus-$n: look at it"; done
```

It also finds a node that crashed, because the others see it `OFFLINE`. In that case [exclude its containers from the load balancers](load-balancer.md#a-node-that-crashes).

For Prometheus the daemon has [its metrics](../../setup.md#metrics-for-prometheus) on `127.0.0.1:9464` of each node, and also through vsock:

```console
$> pawaanpuctl --guest $(cat vm1) metrics
```

The processor, the memory and the disk of each machine are in `pawaanpuctl guest list`.

## Empty a node

Before an update or a reboot, move its containers. From any node:

```console
$> incus cluster evacuate incus-2
Are you sure you want to evacuate cluster member "incus-2"? (yes/no) [default=no]: yes
$> incus list -c nsL -f csv
app1,RUNNING,incus-3
db1,RUNNING,incus-1
web1,RUNNING,incus-1
web2,RUNNING,incus-1
web3,RUNNING,incus-3
```

The two containers of the node stopped and started on another one, with the same addresses, in 17 seconds. With local storage the disk is copied: with Ceph only the container moves. The service behind the load balancer lost 2 requests, sent each 200 ms.

Now work on the node, and restart it:

```console
$> pawaanpuctl --guest $(cat vm2) run --workspace-from nodes -- anise upgrade -y
$> pawaanpuctl guest stop $(cat vm2) && pawaanpuctl guest start $(cat vm2)
$> run 2 ovn-node check
```

And give back its containers:

```console
$> incus cluster restore incus-2
```

### How long a node needs

| | Time |
| --- | --- |
| Turn off a node, with the others running | About 10 seconds |
| Turn off the three nodes together | About 10 – 20 seconds for two of them, 55 for the last one |
| From the start of the machine to a valid node | About 30 seconds |

When the other two are already off, Incus and LXD don't have the majority of their database, and wait their limit of 40 seconds before they end. It isn't an error: don't interrupt the machine. After the start the containers need some seconds more to receive their address.

Do one node at a time, and wait for `3 servers` and `3 online of 3`. With two nodes stopped the databases of OVN and of Incus have no majority: the containers continue, but nothing can be changed.
