---
title: "Other use cases"
linkTitle: "Overview"
---

These pages use Pawaanpu for a complete job, from the preparation of the node to the result. They need a [node](../getting-started/first-node.md) and `pawaanpuctl`.

| Use case | You will |
| --- | --- |
| [Test the ISO images of a distribution](test-iso.md) | Start an ISO in a virtual machine with BIOS and UEFI, install it, start the installed system and collect logs and screenshots. |
| [Test the Macaroni OS live ISO](macaroni-iso.md) | Do it with a desktop system: sign in to Xfce, check the services and save the screen of each phase. |
| [Build a RHEL 9 image from its ISO](rhel-image.md) | Install RHEL 9.2 without questions and get a qcow2 image with Pawaanpu, ready for `pawaanpu-hostd`. |
| [Build an Ubuntu 24.04 image from its ISO](ubuntu-image.md) | Do the same with the autoinstall of Ubuntu Server. |
| [Run the GitHub Actions of Pawaanpu](github-actions.md) | Execute the workflow of this project in a new Ubuntu machine, before the push. |
| [Kubernetes on three virtual machines](kubernetes/_index.md) | Create a cluster on a private network with NAT and a list of permitted registries, with k3s or with Macaroni OS and four networks (bridge, Cilium, kube-ovn, ovn-kubernetes), and deploy from one of its nodes. |
