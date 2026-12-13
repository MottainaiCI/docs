---
title: "Mottainai CI"
description: "Build, test and publish software with distributed agents and workflows."
pipeline:
  - id: workflows
    label: Define the workflow
    output: Task definitions
  - id: executors
    label: Run on agents
    output: Build artefacts and logs
  - id: publishing
    label: Publish the output
    output: Published release files
---

{{< home-feature id="workflows" title="Define how your builds run" example="Example DAG" steps="Build Linux and ARM packages in parallel|Verify both packages|Publish after verification" >}}

Write commands in YAML or build a workflow in the console. Run steps in sequence or in parallel, or connect them in a dependency graph. Schedule a recurring plan, trigger a launcher on demand or start a run from a forge event.

[Explore tasks and pipelines](usage/tasksandpipelines.md)

{{< /home-feature >}}

{{< home-feature id="executors" title="Choose where they run" example="Example queue routing" steps="docker → container build agent|lxd → distribution test agent|remote → SSH execution host" >}}

Register agents in an organization and route workloads to queues for Docker, LXD, Incus or SSH. Keep work for different projects on separate agents and tune queue limits from the console.

[See the architecture](general.md) · [Register agents](setup/agent-ephemeral.md) · [See ARM and AMD64 examples](setup/mixed-fleet.md)

{{< /home-feature >}}

{{< home-feature id="publishing" title="Publish what they produce" example="Example release path" steps="Run artefact → release namespace|Release namespace → public alias|CDN → revalidated release index" >}}

Inspect live logs, download task artefacts and promote outputs into named namespaces. Serve public releases through a CDN, use directory or S3-compatible storage, and set quotas for shared resources.

[See file storage and publishing](setup/file-storage.md)

{{< /home-feature >}}

## Why Mottainai?

The name comes from the Japanese expression *mottainai* (もったいない), often translated as “What a waste!” It expresses regret when something of value goes unused or is thrown away before its potential is realized. In CI, it’s a fitting name for reusing build artefacts and making good use of available workers.

[The Japanese origins of mottainai](https://www.gov-online.go.jp/eng/publicity/book/hlj/html/201807/201807_12_en.html)

## Get started

Install the API server, connect the dashboard, then register an agent and scheduler for your first project.

{{< home-links "actions" >}}
- [Read the documentation](documentation.md)
- [Install Mottainai CI](setup/_index.md)
{{< /home-links >}}
