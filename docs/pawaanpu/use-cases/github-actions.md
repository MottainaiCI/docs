---
title: "Run the GitHub Actions of Pawaanpu"
linkTitle: "GitHub Actions of Pawaanpu"
---

This use case runs the GitHub workflow of the `mottainai-pawaanpu` project in a virtual machine of your own, before the push. The machine is similar to those of GitHub: Ubuntu 26.04, the user `runner` and `sudo` without a password. At the end you throw it away.

It's useful when a job fails only on GitHub: you repeat it in a few minutes, without a new commit for every attempt, and you can enter the machine to look around.

{{< modules "From the sources to the result of the workflow" >}}
columns: 3
zones:
  - {title: "Host, with pawaanpu-hostd", at: [2, 1, 3, 2]}
nodes:
  - {id: r, title: pawaanpuctl, detail: [Sources of the project], at: [1, 1]}
  - {id: f, title: Flavor github, detail: [Ubuntu 26.04, Node.js and act], at: [2, 2]}
  - {id: h, title: pawaanpu-hostd, detail: [Creates and removes], at: [2, 1]}
  - {id: vm, title: New machine, detail: [act runs push.yml], at: [3, 1], main: true}
edges:
  - {from: r, to: h, both: true}
  - {from: f, to: vm}
  - {from: h, to: vm, both: true}
{{< /modules >}}

[`act`](https://github.com/nektos/act) reads the files in `.github/workflows` and executes their steps. It usually does it in Docker containers. Here it runs them directly in the machine, because the tests of Pawaanpu change user, create namespaces and use cgroups, as on GitHub.

The files of this page are in [`integrations/examples/github-actions`](https://github.com/MottainaiCI/mottainai-pawaanpu/tree/master/integrations/examples/github-actions). The times are those of our host, with 8 CPUs and KVM.

## 1. Build the image

You need the host prepared in [Virtual machines on request](../getting-started/vm-flavors.md#1-install-the-programs), with 10 GB of free disk. Get the sources, build the programs and collect the files for the image:

```console
$> git clone https://github.com/MottainaiCI/mottainai-pawaanpu.git
$> cd mottainai-pawaanpu
$> make build
$> mkdir -p ~/github-image/files
$> cp mottainai-pawaanpu pawaanpuctl ~/github-image/files/
$> cp contrib/systemd/mottainai-pawaanpu.service contrib/systemd/pawaanpu-provision.service ~/github-image/files/
```

The repository uses SHA-256 hashes, so it needs git 2.29 or later.

[`build.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/github-actions/build.sh) downloads the cloud image of Ubuntu, Node.js and `act`, verifies their checksums and starts the image once to prepare it:

```console
$> examples=$PWD/integrations/examples/github-actions
$> cd ~/github-image
$> $examples/build.sh files github.qcow2
resolute-server-cloudimg-amd64.img: OK
node-v24.24.0-linux-x64.tar.xz: OK
act_Linux_x86_64.tar.gz: OK
PAWAANPU IMAGE READY
image: github.qcow2
file format: qcow2
virtual size: 30 GiB (32212254720 bytes)
disk size: 943 MiB
...
```

It takes about 3 minutes and a half. If it stops, read `image.log`.

At the first boot, [`setup.sh`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/github-actions/setup.sh) installs what the jobs need. These are its main choices:

| Choice | Why |
| --- | --- |
| User `runner` with `sudo` without a password | The workflows of GitHub expect it |
| `-P ubuntu-latest=-self-hosted` in the configuration of `act` | The steps run in the machine and not in a container |
| Node.js | The actions, like `actions/setup-go`, are written in JavaScript |
| cloud-init, SSH and automatic updates disabled | Fast boot, and nothing disturbs the jobs |

The daemon executes the commands as `runner`:

```yaml
agent:
  name: vm
transports:
  vsock:
    enabled: true
execution:
  user: runner
```

**Who uses this image becomes `root` in the machine.** Use it only for disposable machines, and only with workflows that you trust: with `network: user` they reach the Internet and the network of the host.

## 2. Define the flavor

Add it to the configuration of `pawaanpu-hostd`, then restart it. The guide [Virtual machines on request](../getting-started/vm-flavors.md#4-define-the-flavors) shows the rest of the file and the certificates:

```yaml
flavors:
  github:
    type: qemu
    description: Ubuntu 26.04 for the GitHub workflows
    labels: {os: ubuntu2604}
    qemu:
      image: /var/lib/pawaanpu-hostd/images/github.qcow2
      cpus: 4
      memory: 4096
      network: user
manage:
  access:
    - users: [alice]
      flavors: [github]
```

The network is necessary: `act` downloads the actions from GitHub, and the actions download Go and GoReleaser.

## 3. The workflow

[`push.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/.github/workflows/push.yml) runs at every push and pull request:

| Step | What it does |
| --- | --- |
| Checkout code | Gets the sources. The SHA-256 hashes need `actions/checkout` 6.0.3 or later |
| Install Go | The version of the matrix, now 1.26 |
| Lint | `make lint` |
| Tests | `make test` as root, because the tests change user and create namespaces |
| Tests of the integrations | `make test-integrations`, for `pawaanpu-tunnel` and `pawaanpu-events` |
| Install GoReleaser | Only the program |
| Build test | `make goreleaser-snapshot`: the packages of all the architectures, without publishing them |

You don't change anything in it. The only difference is the checkout: `act` copies the files that you sent, so you test also the changes without a commit.

## 4. Run it

From the directory of the sources:

```console
$> time vm=$(pawaanpuctl guest create github --ttl 2h)

real	0m14.337s
user	0m0.008s
sys	0m0.006s
$> pawaanpuctl --guest $vm run --workspace-from . -- \
     sudo act push -P ubuntu-latest=-self-hosted -W .github/workflows/push.yml
[Build on push/Unit tests] ⭐ Run Set up job
[Build on push/Unit tests]   ✅  Success - Set up job
[Build on push/Unit tests] ⭐ Run Main Checkout code
[Build on push/Unit tests]   ✅  Success - Main Checkout code [2.767569252s]
[Build on push/Unit tests] ⭐ Run Main Install Go 1.26.x
[Build on push/Unit tests]   ✅  Success - Main Install Go 1.26.x [18.978613907s]
[Build on push/Unit tests] ⭐ Run Main Lint
[Build on push/Unit tests]   ✅  Success - Main Lint [52.635350439s]
[Build on push/Unit tests] ⭐ Run Main Tests
[Build on push/Unit tests]   ✅  Success - Main Tests [5m23.843854641s]
[Build on push/Unit tests] ⭐ Run Main Tests of the integrations
[Build on push/Unit tests]   ✅  Success - Main Tests of the integrations [6m14.444580871s]
[Build on push/Unit tests] ⭐ Run Main Install GoReleaser
[Build on push/Unit tests]   ✅  Success - Main Install GoReleaser [3.160073171s]
[Build on push/Unit tests] ⭐ Run Main Build test
[Build on push/Unit tests]   ✅  Success - Main Build test [6m19.730090903s]
[Build on push/Unit tests] ⭐ Run Post Install Go 1.26.x
[Build on push/Unit tests]   ✅  Success - Post Install Go 1.26.x [930.013347ms]
[Build on push/Unit tests] ⭐ Run Complete job
[Build on push/Unit tests]   ✅  Success - Complete job
[Build on push/Unit tests] 🏁  Job succeeded
```

This is a real execution, without the output of the single steps: 20 minutes in a machine with 4 GB of memory. `Job succeeded` is the result, and the exit code is 0 only in this case, so you can use the command in a script.

**`act` runs as `root`**, so also the steps without `sudo` do. To run them as `runner`, as on GitHub, remove `sudo` and the option `-P`, that `runner` already has in its configuration:

```console
$> pawaanpuctl --guest $vm run --workspace-from . -- act push -W .github/workflows/push.yml
...
[Build on push/Unit tests] 🏁  Job succeeded
Error: Error occurred running finally: [...] permission denied
```

The last line isn't an error of the workflow. The steps with `sudo` leave files of `root`, and at the end `act`, as `runner`, can't remove its copy of the sources. The exit code is 1 also when the job succeeds.

## 5. Look inside the machine

If a step fails, enter the machine as `runner` before you remove it, and repeat only that command:

```console
$> ws=$(pawaanpuctl --guest $vm workspace create debug)
$> pawaanpuctl --guest $vm upload $ws . .
$> pawaanpuctl --guest $vm run -it $ws -- bash
```

`act` installed Go in `~/.cache/act/tool_cache`, in the home of the user that executed it. Add its directory `bin` to `PATH`.

At the end remove the machine:

```console
$> pawaanpuctl guest destroy $vm
```

## Differences from GitHub

- **Programs:** the images of GitHub contain many more. If your workflow uses others, add them to the `apt-get install` of `setup.sh`.
- **Containers:** `container` and `services` of a job need Docker, which isn't in this image.
- **Secrets:** `act` has none of the secrets of the repository. Pawaanpu can [supply them](../secrets.md) without leaving them on the disk.
- **Release:** don't use `act` for `release.yml`: with its token it would publish a real release.
- **SHA-256:** the git library of `act` doesn't know these repositories and writes `core.repositoryformatversion does not support extension: objectformat`. The jobs run anyway, but the variables with the commit, like `github.sha`, aren't reliable.

A green result here doesn't replace that of GitHub, but it finds most of the errors before the push.
