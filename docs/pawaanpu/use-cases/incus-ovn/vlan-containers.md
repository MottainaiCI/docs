---
title: "Containers directly on a VLAN"
linkTitle: "B. Containers on a VLAN"
---

Put containers on VLAN 200 or 300, next to the nodes and to the devices outside the cluster. The VLAN is a property of the network card of the instance, so you configure it with the API of Incus or LXD.

You need the [cluster](cluster.md). With LXD write `lxc` in place of `incus`.

{{< modules "Two containers on VLAN 200" >}}
columns: 5
zones:
  - {title: incus-1, at: [1, 1, 2, 1]}
  - {title: incus-3, at: [4, 1, 5, 1]}
nodes:
  - {id: c1, title: st1, detail: [Container, 10.20.200.51], at: [1, 1]}
  - {id: v1, title: br-vlan, detail: [Adds tag 200], at: [2, 1]}
  - {id: t, title: Trunk, detail: ["Frames with", VLAN 200], at: [3, 1], main: true}
  - {id: v3, title: br-vlan, detail: [Removes tag 200], at: [4, 1]}
  - {id: c3, title: st3, detail: [Container, 10.20.200.53], at: [5, 1]}
edges:
  - {from: c1, to: v1, both: true}
  - {from: v1, to: t, both: true}
  - {from: t, to: v3, both: true}
  - {from: v3, to: c3, both: true}
{{< /modules >}}

## 1. Create a profile for the VLAN

```console
$> incus profile create vlan200
$> incus profile device add vlan200 root disk path=/ pool=local
$> incus profile device add vlan200 eth0 nic nictype=bridged parent=br-vlan vlan=200
```

This is its content:

```console
$> incus profile show vlan200
config: {}
description: ""
devices:
  eth0:
    nictype: bridged
    parent: br-vlan
    type: nic
    vlan: "200"
  root:
    path: /
    pool: local
    type: disk
name: vlan200
```

| Key of `eth0` | Meaning |
| --- | --- |
| `nictype: bridged`, `parent: br-vlan` | The card is a port of the switch of the node, and not of a network of OVN |
| `vlan: "200"` | The tag that the switch adds and removes: the container doesn't see it |
| `security.mac_filtering: "true"` | Optional: the container can't use the MAC address of another one |

The same profile is valid on all the nodes, because `br-vlan` has the same name everywhere. For the other VLAN create `vlan300` with `vlan=300`. To keep the profiles in files see [lxd-compose](compose.md#the-profiles).

## 2. Launch the containers

```console
$> incus launch alpine st1 -p vlan200 --target incus-1
$> incus launch alpine st3 -p vlan200 --target incus-3
```

## 3. Give them an address

| Network of the container | Who gives the address |
| --- | --- |
| Managed by Incus or LXD, as `web` | Incus or LXD: it writes the options of the DHCP in OVN, and OVN answers |
| A VLAN, with `nictype=bridged` and `parent=br-vlan` | Not Incus and not LXD: for them `br-vlan` is a switch of the node, without addresses to assign |

On a VLAN choose one of these:

- the DHCP server that is already on that VLAN, if there is one;
- [the DHCP of OVN](vlan-router.md#3-give-the-addresses-with-dhcp), from the next scenario;
- a static address in the container, as here:

```console
$> incus exec st1 -- sh -c "printf 'auto lo\niface lo inet loopback\nauto eth0\niface eth0 inet static\n\taddress 10.20.200.51/24\n' > /etc/network/interfaces"
$> incus restart -f st1
```

Do the same in `st3` with `10.20.200.53`.

## 4. Check

From one container to the other, on another node, and to the card that [the scenario A](vlans.md) created on `incus-2`:

```console
$> incus exec st1 -- ping -c1 10.20.200.53
64 bytes from 10.20.200.53: seq=0 ttl=64 time=4.832 ms
$> incus exec st1 -- ping -c1 10.20.200.12
64 bytes from 10.20.200.12: seq=0 ttl=64 time=6.324 ms
```

On the node, the tag is on the port of the container:

```console
$> ovs-vsctl --columns=name,tag,vlan_mode find port tag=200
name                : veth8157ec7b
tag                 : 200
vlan_mode           : access
```

To move the containers of the profile to another VLAN change one value. They keep the old address, so they don't reach the new network until you change it:

```console
$> incus profile device set vlan200 eth0 vlan=300
```

## What you lose

These containers aren't in a network of OVN. The [floating addresses](floating-ip.md), the [load balancer](load-balancer.md) and the [ACLs](acl.md) of Incus and LXD are for the networks of type `ovn`, and don't apply to them. Use a VLAN when the container must be next to devices that are already there, and a network of OVN in the other cases.
