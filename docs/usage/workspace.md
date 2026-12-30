---
title: "Organizations and projects"
---

Sign in to open **Overview**, then use **Organizations** to enter a workspace. The active organization's name appears in the top bar. Open **Build → Projects** to choose a project. Organizations have a built-in `default` project.

The [tour of the dashboard](dashboard.md) shows these pages with screenshots.

## Scope activity

The workspace sidebar groups pages under **Build**, **Resources**, **Infrastructure** and **Organization**, according to your permissions. Build and resource views follow the active organization. **My tasks** and **My pipelines** show the runs you own within that organization. Use **Organizations** again to switch workspaces or leave the active one.

In a project, use **Tasks**, **Pipelines**, **Resources**, **Repositories** and **Members**. Create a task or workflow from its corresponding tab to preselect the project. Every new task, pipeline and plan needs a project. A pipeline's tasks and a plan's runs inherit that project. Use [Repositories](repositories.md) for CI workflows tied to a source repository and for infrastructure workflows with state and run reports.

The organization directory supports search and pagination. **Search organizations** suggests matching names as you type. With community mode enabled, **Include community organizations** adds other organizations and their names and descriptions to the directory and suggestions.

## Manage membership and resources

| Scope | Roles and actions |
| --- | --- |
| Platform | Superadmins administer the installation. Signed-in users can create organizations and become managers of the organizations they create. |
| Organization | Managers administer all projects, membership, resource access and infrastructure. Organization members can create projects, view nodes and work in projects where they have a role. Removing an organization member also removes their project roles in that organization. |
| Project | Project admins manage membership and settings. Project members can run workloads and operate project tasks. A private project is visible to associated users and managers. A public project grants read access. |
| Collaborator | A user assigned directly to a project can work in it with their project role. Their organization workspace shows assigned projects and managers. Creating projects requires organization membership. |

Change membership in **Members** at the organization or project level. Enter a username or user ID. To add a collaborator, open the project and choose **Members → Set member role**. Open the project's **Resources** tab to see its namespaces and storage or link a secret or webhook. In the workspace's **Secrets** and **Webhooks** pages, use **Linked to visible projects** or **My resources** to choose the view. Organization managers can edit ACLs under **Resource access**.

In the **Organization** section, managers can view **Namespace backends**. Superadmins can select the allowed backends and a default for new namespaces. See [Namespace backends](../setup/file-storage.md#namespace-backends).

```console
$> mottainai-cli org create acme --description "ACME builds"
$> mottainai-cli project create acme web --visibility private
$> mottainai-cli project member acme web alice member
$> mottainai-cli project tasks acme web
$> mottainai-cli project pipelines acme web
```

Project and organization names can be used as `acme/web` when creating a task, pipeline or plan from the CLI.
