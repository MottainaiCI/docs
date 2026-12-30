---
title: "Server setup"
---

Start the server API, then deploy the [dashboard](dockercompose.md) and connect an [agent and scheduler](agent-ephemeral.md) to an organization. Use binaries or container images built from the same development version.

## Choose an installation method

| Method | Use it to |
| --- | --- |
| [Anise packages](#install-with-anise) | Install the server, CLI and agent from a configured Macaroni OS repository. |
| [Build from source](#build-from-source) | Build all binaries from one server checkout. |
| [Containers](#run-the-server-in-a-container) | Run the API separately from its database and dashboard. |
| [System services](#install-as-services) | Run installed binaries on the host with systemd or OpenRC. |

## Install with Anise

On Macaroni OS, enable the Mottainai package repository for your system, refresh its index and install the components you need.

```console
$> anise repo update
$> anise install dev-util/mottainai-server dev-util/mottainai-cli
```

On an execution host, install `dev-util/mottainai-agent` with Anise and follow [Agents and schedulers](agent-ephemeral.md) to register it. Use [the same configuration keys](configuration.md) for a package-based deployment.

[Macaroni OS package manager documentation](https://www.macaronios.org/docs/pms/)

## Build from source

With Go 1.26 or newer, run `make build` in the server repository to build the server, CLI, agent, scheduler, exporter and importer. Prepare a local configuration from the sample.

```console
$> cp contrib/config/mottainai-server.yaml.example mottainai-server.yaml
```

Check the directory paths from the sample and give the process permission to write to them. To start from an empty YAML file, [configure your database](configuration.md#metadata-database) and [file backend](file-storage.md) first. MongoDB is the default metadata engine. ArangoDB is also supported. The database and file backend are independent choices.

## Run the server in a container

Use a Mottainai server image that provides the `daemon` command. Mount its YAML configuration, writable data directories and a persistent instance ID location. Configure the database URL with a hostname reachable inside the container.

This Compose service assumes a running MongoDB at `mongo.example.org` and an image supplied in `MOTTAINAI_SERVER_IMAGE`. If MongoDB is another Compose service, use its service name. Adapt the MongoDB credentials and transport for your database.

```yaml
services:
  api:
    image: ${MOTTAINAI_SERVER_IMAGE:?Set a compatible server image}
    command: ["--config", "/etc/mottainai/mottainai-server.yaml", "daemon"]
    environment:
      MOTTAINAI_WEB__LISTENADDRESS: 0.0.0.0
      MOTTAINAI_WEB__INSTANCE_ID_FILE: /srv/mottainai/server.id
      MOTTAINAI_DB__MONGO_URI: mongodb://mongo.example.org:27017
      MOTTAINAI_STORAGE__ARTEFACT_PATH: /srv/mottainai/artefact
      MOTTAINAI_STORAGE__NAMESPACE_PATH: /srv/mottainai/namespace
      MOTTAINAI_STORAGE__STORAGE_PATH: /srv/mottainai/storage
    ports:
      - "127.0.0.1:9090:9090"
    volumes:
      - ./mottainai-server.yaml:/etc/mottainai/mottainai-server.yaml:ro
      - mottainai-data:/srv/mottainai
volumes:
  mottainai-data:
```

Create the first superadmin by running this service with `daemon --setup-admin-user` and the bootstrap environment below. Then start the API normally. Deploy the [dashboard and proxy](dockercompose.md) separately, with `API_URL` pointing to the API service. Container networks can use the internal API port.

## Create the first superadmin

Provide `MOTTAINAI_ADMIN_USER`, `MOTTAINAI_ADMIN_EMAIL` and `MOTTAINAI_ADMIN_PASS` in the process environment, then run the server with the bootstrap flag. The following example uses a binary built from source.

```console
$> ./mottainai-server --config ./mottainai-server.yaml daemon --setup-admin-user
```

For unattended startup you can instead set `MOTTAINAI_ADMIN_PASS_FILE` to a password file encrypted with lxd-compose and supply its key via `MOTTAINAI_ADMIN_PASS_KEY` or `MOTTAINAI_ADMIN_PASS_KEY_FILE`. The bootstrap uses a database lock and creates the account only when no superadmin exists.

Subsequent starts use `daemon` without the bootstrap flag or credentials. Sign in through the dashboard and create an [organization and project](../usage/workspace.md) before registering a scheduler and agent.

## Install as services

The server checkout provides `make install-systemd` and `make install-openrc`. Each service reads `/etc/mottainai/<service>.yaml` and can use `/etc/mottainai/<service>.env` for environment variables. Names are `mottainai-server`, `mottainai-agent` and `mottainai-scheduler`. With OpenRC, service options go in `/etc/conf.d/<service>`.

On systemd, `mottainai-agent@<name>` and `mottainai-scheduler@<name>` use per-instance configuration files `/etc/mottainai/<name>.yaml` and optional `<name>.env`. Agent health checks can run with the systemd health timer or the OpenRC cron entry.

For database migration, use `mottainai-exporter` and `mottainai-importer`. Backend settings, instance history and API discovery are covered in [Server operations](operations.md).

## Split the API and webhook listener

Use `mottainai-server daemon` to serve the API and downloadable files. It also receives forge events by default. To run the webhook listener separately, set `web.embed_webhookserver: false` on API daemons, start `mottainai-server webhook` with its own address or port and instance ID, and route the forge hook path to that listener. Share the metadata database and webhook configuration.

For replicas, share the web session key, storage encryption key and required file or log storage. Give each process a separate instance ID file. Start with the [server configuration reference](configuration.md), then configure [authentication](authentication.md) and [file storage](file-storage.md).
