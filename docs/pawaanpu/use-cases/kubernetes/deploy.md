---
title: "Deploy from a workspace of a node"
linkTitle: "4. Deploy from a workspace"
---

Use a second workspace, on a node of the cluster, to deploy an application. It works in the same way with [k3s](k3s.md) and with [kubeadm](macaroni.md).

There are two ways, for two different clients. A second example [takes the manifests from a git repository](#from-a-git-repository).

| | As administrator | [Only for one project](#only-for-one-project) |
| --- | --- | --- |
| Workspace | On `k8s-1`, without isolation | On any node, with the profile `deploy` |
| User of the commands | `root` of the machine | A user without privileges |
| Network | That of the node | Only `10.77.0.11:6443`, the API |
| Rights in Kubernetes | All | Those of its account |
| For | You | A CI job, an AI client |

The first example is [`hello.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/hello.yml): three web servers, one for each machine, and a service on the port 30080.

## As administrator

```console
$> ws=$(pawaanpuctl --guest $vm1 workspace create deploy)
$> pawaanpuctl --guest $vm1 upload $ws hello.yml hello.yml
$> pawaanpuctl --guest $vm1 run --name apply $ws -- kubectl apply -f hello.yml
deployment.apps/hello created
service/hello created
$> pawaanpuctl --guest $vm1 run --name rollout $ws -- kubectl rollout status deployment/hello
Waiting for deployment "hello" rollout to finish: 0 of 3 updated replicas are available...
Waiting for deployment "hello" rollout to finish: 1 of 3 updated replicas are available...
Waiting for deployment "hello" rollout to finish: 2 of 3 updated replicas are available...
deployment "hello" successfully rolled out
$> pawaanpuctl --guest $vm1 run $ws -- kubectl get pods -l app=hello -o wide
NAME                     READY   STATUS    RESTARTS   AGE   IP          NODE    NOMINATED NODE   READINESS GATES
hello-54b5559968-2mmrw   1/1     Running   0          13s   10.42.0.5   k8s-1   <none>           <none>
hello-54b5559968-9gqn8   1/1     Running   0          13s   10.42.1.2   k8s-3   <none>           <none>
hello-54b5559968-r2dmq   1/1     Running   0          13s   10.42.2.2   k8s-2   <none>           <none>
```

The images were downloaded through the proxy. The service answers on every node, and sends each request to one of the three:

```console
$> pawaanpuctl --guest $vm1 run $ws -- sh -c \
     'for i in $(seq 24); do curl -s http://10.77.0.12:30080/ | grep Hostname; done | sort | uniq -c'
      7 Hostname: hello-54b5559968-cx6gx
      6 Hostname: hello-54b5559968-fmvlj
     11 Hostname: hello-54b5559968-jxbt7
```

### Read the logs

Pawaanpu keeps the output of each command, also after its end. With `--name` it's easier to find:

```console
$> pawaanpuctl --guest $vm1 ps --all
ID                        WORKSPACE                NAME      STATE   EXIT  STARTED
exe-14c8eca3d95f980c7d6d  ws-646785b3350a0d9c6345  apply     exited  0     2026-12-31 00:02:46
exe-90cf2ed168d31f28a925  ws-646785b3350a0d9c6345  requests  exited  0     2026-12-31 00:03:00
exe-ca775f18d4c85d369e38  ws-646785b3350a0d9c6345  rollout   exited  0     2026-12-31 00:02:47
$> pawaanpuctl --guest $vm1 logs exe-ca775f18d4c85d369e38
Waiting for deployment "hello" rollout to finish: 0 of 3 updated replicas are available...
Waiting for deployment "hello" rollout to finish: 1 of 3 updated replicas are available...
Waiting for deployment "hello" rollout to finish: 2 of 3 updated replicas are available...
deployment "hello" successfully rolled out
```

Those of the application come from Kubernetes:

```console
$> pawaanpuctl --guest $vm1 run $ws -- kubectl logs -l app=hello --prefix
[pod/hello-54b5559968-2mmrw/whoami] 2026/12/31 00:02:54 Starting up on port 80
[pod/hello-54b5559968-9gqn8/whoami] 2026/12/31 00:02:59 Starting up on port 80
[pod/hello-54b5559968-r2dmq/whoami] 2026/12/31 00:02:59 Starting up on port 80
```

## Only for one project

A CI job must update its application, but not administer the machine or read the secrets of the others. Two protections work together:

{{< modules "Two protections for the same command" >}}
columns: 3
zones:
  - {title: Machine k8s-2, at: [1, 1, 2, 2]}
nodes:
  - {id: w, title: Isolated workspace, detail: [kubectl and its account], at: [1, 1]}
  - {id: p, title: Proxy of the daemon, detail: ["Permits only", "10.77.0.11:6443"], at: [2, 1], main: true}
  - {id: s, title: Machine, detail: ["No credentials of", "the node, no sudo"], at: [1, 2]}
  - {id: a, title: API of Kubernetes, detail: ["Permits only the", namespace demo], at: [3, 1]}
edges:
  - {from: w, to: p}
  - {from: p, to: a}
{{< /modules >}}

The images of this guide already contain the profile, in the [configuration of the daemon](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/config.yml):

```yaml
transports:
  vsock:
    enabled: true
    access:
      isolation_allowed: [deploy]
isolation_profiles:
  deploy:
    network: proxy
    proxy:
      allow_private: ["10.77.0.11:6443"]
```

`allow_private` is necessary because the API has an internal address.

### 1. Create a limited account

As administrator, on `k8s-1`:

```console
$> adm() { pawaanpuctl --guest $vm1 run --workspace-from empty -- "$@"; }
$> adm kubectl create namespace demo
namespace/demo created
$> adm kubectl -n demo create serviceaccount deployer
serviceaccount/deployer created
$> adm kubectl -n demo create rolebinding deployer --clusterrole=edit --serviceaccount=demo:deployer
rolebinding.rbac.authorization.k8s.io/deployer created
$> adm kubectl -n demo create token deployer --duration=1h > sa-token
$> adm kubectl config view --raw --minify -o 'jsonpath={.clusters[0].cluster.certificate-authority-data}' > ca-data
```

Write its `kubeconfig`:

```console
$> cat > kubeconfig <<EOF
apiVersion: v1
kind: Config
clusters: [{name: k8s, cluster: {server: "https://10.77.0.11:6443", certificate-authority-data: $(cat ca-data)}}]
users: [{name: deployer, user: {token: $(cat sa-token)}}]
contexts: [{name: demo, context: {cluster: k8s, user: deployer, namespace: demo}}]
current-context: demo
EOF
$> chmod 600 kubeconfig && rm sa-token ca-data
```

### 2. Deploy

The workspace is on another node, `k8s-2`. The account arrives as a secret and is never on the disk of the machine. If the first example is still there, use another `nodePort`, such as 30081:

```console
$> ws=$(pawaanpuctl --guest $vm2 workspace create --isolation deploy deploy)
$> pawaanpuctl --guest $vm2 workspace list
ID                       NAME    OWNER       ISOLATION               CREATED
ws-afd5688bf15c6853d447  deploy  cert:alice  deploy (network proxy)  2026-12-31 00:04:04
$> pawaanpuctl --guest $vm2 upload $ws hello.yml hello.yml
$> k() { pawaanpuctl --guest $vm2 run --secret-file kubeconfig=kubeconfig $ws -- \
     sh -c "KUBECONFIG=\$PAWAANPU_SECRETS_DIR/kubeconfig $*"; }
$> k kubectl apply -f hello.yml
deployment.apps/hello created
service/hello created
$> k kubectl rollout status deployment/hello
deployment "hello" successfully rolled out
$> k kubectl get pods -o wide
NAME                     READY   STATUS    RESTARTS   AGE   IP          NODE    NOMINATED NODE   READINESS GATES
hello-54b5559968-5nr4s   1/1     Running   0          3s    10.42.1.3   k8s-3   <none>           <none>
hello-54b5559968-6xzp7   1/1     Running   0          3s    10.42.0.6   k8s-1   <none>           <none>
hello-54b5559968-7rftc   1/1     Running   0          3s    10.42.2.3   k8s-2   <none>           <none>
```

With k3s, `kubectl` also writes warnings about `/etc/rancher/k3s/config.yaml: permission denied`. It's correct: that file contains the password of the cluster.

### 3. Verify the limits

```console
$> k kubectl get nodes
Error from server (Forbidden): nodes is forbidden: User "system:serviceaccount:demo:deployer" cannot list resource "nodes" in API group "" at the cluster scope
$> k kubectl -n kube-system get secrets
Error from server (Forbidden): secrets is forbidden: User "system:serviceaccount:demo:deployer" cannot list resource "secrets" in API group "" in the namespace "kube-system"
$> pawaanpuctl --guest $vm2 run $ws -- id
uid=1900000000(pawaanpu) gid=1900000000(pawaanpu) groups=1900000000(pawaanpu)
$> pawaanpuctl --guest $vm2 run $ws -- curl -sS http://10.77.0.12:30080/
pawaanpu proxy: destination not permitted
$> pawaanpuctl --guest $vm2 run $ws -- ls /var/lib/rancher
ls: cannot access '/var/lib/rancher': No such file or directory
$> pawaanpuctl --guest $vm2 run $ws -- sudo -n id
sudo: The "no new privileges" flag is set, which prevents sudo from running as root.
```

With kubeadm, the workspace sees the names of the files in `/etc/kubernetes`, but it can't read the credentials:

```console
$> pawaanpuctl --guest $vm2 run $ws -- cat /etc/kubernetes/kubelet.conf
cat: /etc/kubernetes/kubelet.conf: Permission denied
```

In this example the client chooses the profile. To impose it on a CI job, [assign it to its identity](../../isolation.md#assign-a-profile) in `config.yml`: without a profile, its commands would be `root`.

## From a git repository

In a real project the manifests are in a repository, and a release is a tag. The workspace downloads that version and applies it: from your computer you send only a script.

The example is [podinfo](https://github.com/stefanprodan/podinfo), a small web application whose directory `kustomize` contains a deployment, a service and an autoscaler.

{{< modules "From the repository to the cluster" >}}
columns: 4
zones:
  - {title: Machine k8s-2, at: [1, 1, 2, 2]}
nodes:
  - {id: w, title: Isolated workspace, detail: ["git-deploy: git fetch,", kubectl apply], at: [1, 1], main: true}
  - {id: p, title: Proxy of the daemon, detail: ["Permits github.com", "and 10.77.0.11:6443"], at: [2, 1]}
  - {id: a, title: API of Kubernetes, detail: [Namespace demo], at: [2, 3]}
  - {id: h, title: Proxy of the host, detail: ["10.77.0.1:3128,", its own list], at: [3, 1]}
  - {id: g, title: github.com, detail: [Tag v7.1.0], at: [4, 1]}
edges:
  - {from: w, to: p}
  - {from: p, to: h}
  - {from: h, to: g}
  - {from: p, to: a}
{{< /modules >}}

The machines can't reach a web site directly, so there are two lists to update. Both already contain what this example needs:

| List | Where | Hosts |
| --- | --- | --- |
| Of the workspace | Profile `deploy-git`, in the [configuration of the machines](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/config.yml) | `github.com` |
| Of the cluster | [`images.yml`](network.md#2-define-the-list-of-the-registries), on the host | `github.com` for the files, `ghcr.io` and `pkg-containers.githubusercontent.com` for the image |

```yaml
isolation_profiles:
  deploy-git:
    network: proxy
    proxy:
      allow: [github.com]
      allow_private: ["10.77.0.11:6443"]
isolation_proxy:
  upstream: http://10.77.0.1:3128
```

`isolation_proxy` sends the permitted requests to the proxy of the host. The API has an internal address and is reached directly. If your machines were created before this profile existed, build the image again.

The image needs `git`: the Ubuntu one already contains it. On Macaroni OS add `dev-vcs/git` to [`terragon/packages`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/terragon/packages).

### 1. Deploy a tag

Use the [limited account](#1-create-a-limited-account) of the previous example, and send the script [`git-deploy`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/git-deploy):

```console
$> ws=$(pawaanpuctl --guest $vm2 workspace create --isolation deploy-git podinfo)
$> pawaanpuctl --guest $vm2 upload $ws git-deploy git-deploy
$> k() { pawaanpuctl --guest $vm2 run --secret-file kubeconfig=kubeconfig $ws -- \
     sh -c "KUBECONFIG=\$PAWAANPU_SECRETS_DIR/kubeconfig $*"; }
$> k ./git-deploy https://github.com/stefanprodan/podinfo v7.1.0 kustomize
commit 22cc9488154ed7ab702cb3977d833e484edc4f81 2026-12-21 Merge pull request #628 from stefanprodan/release-7.1.0
service/podinfo created
deployment.apps/podinfo created
horizontalpodautoscaler.autoscaling/podinfo created
Waiting for deployment "podinfo" rollout to finish: 0 of 2 updated replicas are available...
Waiting for deployment "podinfo" rollout to finish: 1 of 2 updated replicas are available...
deployment "podinfo" successfully rolled out
$> k kubectl get pods
NAME                       READY   STATUS    RESTARTS   AGE
podinfo-5f6b786874-8cpk4   1/1     Running   0          56s
podinfo-5f6b786874-xqwns   1/1     Running   0          56s
```

The three arguments are the repository, the version and the directory. The script:

1. Downloads **only that version**, a tag, a branch or a commit, without the history.
2. Writes the commit in the output, so the [logs](#read-the-logs) tell what you installed.
3. Applies the directory with `kubectl apply -k` if it contains `kustomization.yaml`, otherwise all its files with `-f`.
4. Waits for the deployments. If one doesn't start within 3 minutes the command fails, and a CI job with it.

Check the application from the node, as administrator:

```console
$> adm sh -c 'curl -s http://$(kubectl -n demo get svc podinfo -o jsonpath={.spec.clusterIP}):9898/'
{
  "hostname": "podinfo-5f6b786874-8cpk4",
  "node": "k8s-1",
  "version": "7.1.0",
...
```

This output comes from a cluster with only the first node. With three nodes, the pods can be on any of them.

### 2. Update it

Run the same command with the new version. The workspace keeps the repository, so it takes a few seconds, and Kubernetes changes only what's different. The previous tag brings back the old version:

```console
$> k ./git-deploy https://github.com/stefanprodan/podinfo <new tag> kustomize
```

Prefer a tag or a commit to a branch: with a branch, two runs can install different versions.

### 3. Use a private repository

Pass a token with read access as a [secret](../../secrets.md). `git` receives it from the environment, so it's neither in the URL nor on the disk:

```console
$> pawaanpuctl --guest $vm2 run --secret-file kubeconfig=kubeconfig --secret-env GIT_TOKEN=token $ws -- \
     sh -c 'KUBECONFIG=$PAWAANPU_SECRETS_DIR/kubeconfig ./git-deploy https://github.com/example/shop v1.4.0 deploy'
```

The images of a private registry need another credential, in the cluster: an `imagePullSecret`.

### 4. When it doesn't work

| Message | Reason |
| --- | --- |
| `CONNECT tunnel failed, response 403` | The host isn't in one of the two lists. The [log of the proxy](network.md#4-when-an-image-doesnt-arrive) contains its name. |
| `couldn't find remote ref v0.0.0` | The tag doesn't exist. |
| `Authentication failed` | The token is missing, expired or without rights on that repository. |
| `Forbidden` from the API | The manifests create something outside of `demo`, or resources of the whole cluster. Give that right to the account only if you trust the repository. |

**Who writes in the repository decides what runs in the namespace.** The account limits the damage to `demo`, so don't use the administrator for this.

Remove the application with `k kubectl delete -k source/kustomize`.

## Network policies

[`policy.yml`](https://github.com/MottainaiCI/mottainai-pawaanpu/blob/master/integrations/examples/kubernetes/policy.yml) admits to the web servers only the pods with the label `access=hello`. The same test on the five clusters:

| Request | A. k3s | B. Normal network | C. Cilium | D. kube-ovn | E. ovn-kubernetes |
| --- | --- | --- | --- | --- | --- |
| Before the policy | Permitted | Permitted | Permitted | Permitted | Permitted |
| Without the label | Refused | **Permitted** | Refused | Refused | Refused |
| With the label | Permitted | Permitted | Permitted | Permitted | Permitted |

**In the scenario B Kubernetes accepts the policy, but nobody applies it.** There's no error. If your application needs policies, use one of the others:

```console
$> adm kubectl run denied --image=docker.io/library/busybox:1.37 --restart=Never --command -- wget -qO- -T4 http://hello
pod/denied created
$> sleep 10
$> adm kubectl logs denied
wget: download timed out
$> adm kubectl run allowed --labels=access=hello --image=docker.io/library/busybox:1.37 --restart=Never --command -- wget -qO- -T4 http://hello
pod/allowed created
$> adm kubectl logs allowed
Hostname: hello-54b5559968-g98vj
...
```

This is the output with Cilium, kube-ovn and ovn-kubernetes, that discard the packets. k3s refuses the connection immediately.
