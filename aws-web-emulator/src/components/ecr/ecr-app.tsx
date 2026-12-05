"use client"

import Box from "@cloudscape-design/components/box"
import Container from "@cloudscape-design/components/container"
import ContentLayout from "@cloudscape-design/components/content-layout"
import Header from "@cloudscape-design/components/header"
import KeyValuePairs from "@cloudscape-design/components/key-value-pairs"
import SpaceBetween from "@cloudscape-design/components/space-between"
import Toggle from "@cloudscape-design/components/toggle"
import { useQuery } from "@tanstack/react-query"
import { errorMessage, flash } from "@/components/console/flash"
import { CodeView } from "@/components/console/sections"
import { col, copyField, dateCol, dateField, JsonDocPanel, ob, ServiceLayout, ServiceRouter, Status, SubTable, sv, tagList, TagsPanel, textField, type FormSpec, type ServiceApp } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleBytes, consoleDate } from "@/lib/format"

const M = "ecr"
const PUB = "ecrpublic"
const base = { tagResource: false, model: M, linkColumn: 0 } as const

const tags = (model: string, arn: unknown) => (
  <TagsPanel
    id={`${model}-${arn}`}
    load={async () => ((await callAws<{ tags?: { Key: string; Value: string }[] }>(model, "ListTagsForResource", { resourceArn: arn })).tags ?? [])}
    save={async (add, remove) => {
      if (remove.length) await callAws(model, "UntagResource", { resourceArn: arn, tagKeys: remove })
      if (add.length) await callAws(model, "TagResource", { resourceArn: arn, tags: tagList(add) })
    }}
  />
)

function PushCommands({ uri }: { uri: string }) {
  const registry = uri.split("/")[0]
  const name = uri.split("/").slice(1).join("/")
  return (
    <Container header={<Header variant="h2" description="Use the following steps to authenticate and push an image to your repository.">Push commands</Header>}>
      <CodeView
        value={[
          "# 1. Retrieve an authentication token and authenticate your Docker client to your registry.",
          `aws ecr get-login-password --region ap-southeast-7 | docker login --username AWS --password-stdin ${registry}`,
          "",
          "# 2. Build your Docker image.",
          `docker build -t ${name} .`,
          "",
          "# 3. Tag your image so you can push it to this repository.",
          `docker tag ${name}:latest ${uri}:latest`,
          "",
          "# 4. Push the image to your repository.",
          `docker push ${uri}:latest`,
        ].join("\n")}
      />
    </Container>
  )
}

function Settings({ repo }: { repo: Item }) {
  const name = String(repo.repositoryName)
  const q = useQuery({ queryKey: ["emulator", "aws", M, "repo-settings", name], queryFn: async () => ob(((await callAws<Item>(M, "DescribeRepositories", { repositoryNames: [name] })).repositories as Item[])?.[0]) })
  const r = q.data ?? repo
  const set = async (op: string, input: Item, msg: string) => {
    try {
      await callAws(M, op, { repositoryName: name, ...input })
      flash.success(msg)
      await q.refetch()
    } catch (e) {
      flash.error(errorMessage(e))
    }
  }
  return (
    <Container header={<Header variant="h2">General settings</Header>}>
      <SpaceBetween size="l">
        <Toggle checked={r.imageTagMutability === "IMMUTABLE"} onChange={({ detail }) => void set("PutImageTagMutability", { imageTagMutability: detail.checked ? "IMMUTABLE" : "MUTABLE" }, "Tag immutability updated.")}>Tag immutability: prevent image tags from being overwritten</Toggle>
        <Toggle checked={Boolean(ob(r.imageScanningConfiguration).scanOnPush)} onChange={({ detail }) => void set("PutImageScanningConfiguration", { imageScanningConfiguration: { scanOnPush: detail.checked } }, "Scan on push updated.")}>Scan on push</Toggle>
        <KeyValuePairs columns={2} items={[{ label: "Encryption", value: ob(r.encryptionConfiguration).encryptionType === "KMS" ? `AWS KMS (${ob(r.encryptionConfiguration).kmsKey ?? "aws/ecr"})` : "AES-256" }, { label: "Created", value: consoleDate(sv(r.createdAt)) }]} />
      </SpaceBetween>
    </Container>
  )
}

const repositories: ResourceDef = {
  ...base,
  path: "/ecr/repositories",
  title: "Private repositories",
  singular: "repository",
  description: "Repositories store your Docker and Open Container Initiative (OCI) images and artifacts.",
  operation: "DescribeRepositories",
  items: (p) => (p.repositories as Item[]) ?? [],
  key: (i) => String(i.repositoryName),
  display: (i) => String(i.repositoryName),
  columns: [
    col("name", "Repository name", (i) => i.repositoryName),
    col("uri", "URI", (i) => i.repositoryUri),
    dateCol("created", "Created at", "createdAt"),
    col("mutability", "Tag immutability", (i) => (i.imageTagMutability === "IMMUTABLE" ? "Immutable" : "Mutable")),
    col("scan", "Scan frequency", (i) => (ob(i.imageScanningConfiguration).scanOnPush ? "Scan on push" : "Manual")),
    col("encryption", "Encryption type", (i) => (ob(i.encryptionConfiguration).encryptionType === "KMS" ? "AWS KMS" : "AES-256")),
  ],
  details: [
    textField("Repository name", (i) => i.repositoryName),
    copyField("URI", (i) => i.repositoryUri),
    copyField("ARN", (i) => i.repositoryArn),
    textField("Registry ID", (i) => i.registryId),
    textField("Tag immutability", (i) => (i.imageTagMutability === "IMMUTABLE" ? "Immutable" : "Mutable")),
    textField("Scan on push", (i) => (ob(i.imageScanningConfiguration).scanOnPush ? "Enabled" : "Disabled")),
    textField("Encryption type", (i) => (ob(i.encryptionConfiguration).encryptionType === "KMS" ? "AWS KMS" : "AES-256")),
    dateField("Created at", "createdAt"),
  ],
  tabs: [
    {
      id: "images",
      label: "Images",
      render: (i) => (
        <SubTable
          title="Images"
          model={M}
          operation="DescribeImages"
          input={{ repositoryName: i.repositoryName }}
          items={(p) => (p.imageDetails as Item[]) ?? []}
          trackBy={(img) => String(img.imageDigest)}
          columns={[
            { id: "tag", header: "Image tag", cell: (img) => ((img.imageTags as string[] | undefined) ?? []).join(", ") || "<untagged>" },
            { id: "type", header: "Artifact type", cell: (img) => (String(img.imageManifestMediaType ?? "").includes("index") ? "Image Index" : "Image") },
            { id: "pushed", header: "Pushed at", cell: (img) => consoleDate(sv(img.imagePushedAt)) },
            { id: "size", header: "Size", cell: (img) => consoleBytes(Number(img.imageSizeInBytes ?? 0)) },
            { id: "digest", header: "Image digest", cell: (img) => <span style={{ wordBreak: "break-all" }}>{String(img.imageDigest)}</span> },
            { id: "scan", header: "Scan status", cell: (img) => <Status value={ob(img.imageScanStatus).status} /> },
            { id: "pulled", header: "Last pulled at", cell: (img) => consoleDate(sv(img.lastRecordedPullTime)) },
          ]}
          actions={[{ label: "Scan", run: (img) => callAws(M, "StartImageScan", { repositoryName: i.repositoryName, imageId: { imageDigest: img.imageDigest } }) }]}
          remove={{ run: (img) => callAws(M, "BatchDeleteImage", { repositoryName: i.repositoryName, imageIds: [{ imageDigest: img.imageDigest }] }) }}
        />
      ),
    },
    { id: "push", label: "Push commands", render: (i) => <PushCommands uri={String(i.repositoryUri)} /> },
    {
      id: "permissions",
      label: "Permissions",
      render: (i) => (
        <JsonDocPanel
          title="Repository policy"
          description="Repository policies control who can push and pull images in this repository."
          id={`ecr-policy-${i.repositoryName}`}
          load={async () => sv((await callAws<Item>(M, "GetRepositoryPolicy", { repositoryName: i.repositoryName }).catch(() => ({}) as Item)).policyText)}
          save={(policyText) => callAws(M, "SetRepositoryPolicy", { repositoryName: i.repositoryName, policyText })}
          remove={() => callAws(M, "DeleteRepositoryPolicy", { repositoryName: i.repositoryName })}
        />
      ),
    },
    {
      id: "lifecycle",
      label: "Lifecycle policy",
      render: (i) => (
        <JsonDocPanel
          title="Lifecycle policy"
          description='Lifecycle rules expire images automatically. Example: {"rules":[{"rulePriority":1,"selection":{"tagStatus":"untagged","countType":"sinceImagePushed","countUnit":"days","countNumber":14},"action":{"type":"expire"}}]}'
          id={`ecr-lifecycle-${i.repositoryName}`}
          load={async () => sv((await callAws<Item>(M, "GetLifecyclePolicy", { repositoryName: i.repositoryName }).catch(() => ({}) as Item)).lifecyclePolicyText)}
          save={(lifecyclePolicyText) => callAws(M, "PutLifecyclePolicy", { repositoryName: i.repositoryName, lifecyclePolicyText })}
          remove={() => callAws(M, "DeleteLifecyclePolicy", { repositoryName: i.repositoryName })}
        />
      ),
    },
    { id: "settings", label: "Settings", render: (i) => <Settings repo={i} /> },
    { id: "tags", label: "Tags", render: (i) => tags(M, i.repositoryArn) },
  ],
  create: { label: "Create repository", href: "/ecr/repositories/create" },
  deleteAction: { operation: "DeleteRepository", input: (i) => ({ repositoryName: i.repositoryName, force: true }), warning: "Deleting a repository also deletes all of its images." },
}

const pullThrough: ResourceDef = {
  ...base,
  path: "/ecr/pull-through-cache",
  title: "Pull through cache rules",
  singular: "pull through cache rule",
  description: "Cache images from an upstream registry in your private registry.",
  operation: "DescribePullThroughCacheRules",
  items: (p) => (p.pullThroughCacheRules as Item[]) ?? [],
  key: (i) => String(i.ecrRepositoryPrefix),
  noDetailPage: true,
  columns: [col("prefix", "Amazon ECR repository prefix", (i) => i.ecrRepositoryPrefix), col("upstream", "Upstream registry URL", (i) => i.upstreamRegistryUrl), col("registry", "Upstream registry", (i) => i.upstreamRegistry), dateCol("created", "Created at", "createdAt")],
  details: [],
  create: { label: "Add rule", href: "/ecr/pull-through-cache/create" },
  deleteAction: { operation: "DeletePullThroughCacheRule", input: (i) => ({ ecrRepositoryPrefix: i.ecrRepositoryPrefix }) },
}

const templates: ResourceDef = {
  ...base,
  path: "/ecr/creation-templates",
  title: "Repository creation templates",
  singular: "repository creation template",
  description: "Templates define the settings applied to repositories that ECR creates for you through pull through cache, replication, or create on push.",
  operation: "DescribeRepositoryCreationTemplates",
  items: (p) => (p.repositoryCreationTemplates as Item[]) ?? [],
  key: (i) => String(i.prefix),
  display: (i) => String(i.prefix),
  columns: [col("prefix", "Prefix", (i) => i.prefix), col("applied", "Applied for", (i) => ((i.appliedFor as string[] | undefined) ?? []).join(", ")), col("mutability", "Tag immutability", (i) => i.imageTagMutability), col("desc", "Description", (i) => i.description)],
  details: [textField("Prefix", (i) => i.prefix), textField("Applied for", (i) => i.appliedFor), textField("Tag immutability", (i) => i.imageTagMutability), textField("Encryption", (i) => ob(i.encryptionConfiguration).encryptionType), textField("Description", (i) => i.description), dateField("Created at", "createdAt")],
  create: { label: "Create template", href: "/ecr/creation-templates/create" },
  deleteAction: { operation: "DeleteRepositoryCreationTemplate", input: (i) => ({ prefix: i.prefix }) },
}

function RegistrySettings({ app }: { app: ServiceApp }) {
  const scanning = useQuery({ queryKey: ["emulator", "aws", M, "GetRegistryScanningConfiguration"], queryFn: () => callAws<Item>(M, "GetRegistryScanningConfiguration", {}) })
  const registry = useQuery({ queryKey: ["emulator", "aws", M, "DescribeRegistry"], queryFn: () => callAws<Item>(M, "DescribeRegistry", {}) })
  const scanType = sv(ob(scanning.data?.scanningConfiguration).scanType) ?? "BASIC"
  const rules = (ob(registry.data?.replicationConfiguration).rules as Item[] | undefined) ?? []
  return (
    <ServiceLayout app={app} breadcrumbs={[{ text: "Private registry", href: "/ecr/registry" }]}>
      <ContentLayout header={<Header variant="h1" description={`Registry ID ${registry.data?.registryId ?? "–"}`}>Private registry</Header>}>
        <SpaceBetween size="l">
          <Container header={<Header variant="h2" description="Basic scanning uses the open-source Clair project. Enhanced scanning uses Amazon Inspector.">Scanning configuration</Header>}>
            <SpaceBetween size="m">
              <KeyValuePairs columns={2} items={[{ label: "Scan type", value: scanType === "ENHANCED" ? "Enhanced scanning" : "Basic scanning" }, { label: "Rules", value: String(((ob(scanning.data?.scanningConfiguration).rules as unknown[]) ?? []).length) }]} />
              <Toggle
                checked={scanType === "ENHANCED"}
                onChange={async ({ detail }) => {
                  try {
                    await callAws(M, "PutRegistryScanningConfiguration", { scanType: detail.checked ? "ENHANCED" : "BASIC", rules: [{ scanFrequency: detail.checked ? "CONTINUOUS_SCAN" : "SCAN_ON_PUSH", repositoryFilters: [{ filter: "*", filterType: "WILDCARD" }] }] })
                    flash.success("Scanning configuration updated.")
                    await scanning.refetch()
                  } catch (e) {
                    flash.error(errorMessage(e))
                  }
                }}
              >
                Enhanced scanning for all repositories
              </Toggle>
            </SpaceBetween>
          </Container>
          <SubTable
            title="Replication rules"
            description="Replicate images to other Regions or accounts."
            model={M}
            operation="DescribeRegistry"
            input={{}}
            items={(p) => ((ob(p.replicationConfiguration).rules as Item[] | undefined) ?? []).map((r, n) => ({ ...r, _n: n }))}
            trackBy={(r) => String(r._n)}
            columns={[
              { id: "dest", header: "Destinations", cell: (r) => ((r.destinations as Item[] | undefined) ?? []).map((d) => `${d.region} (${d.registryId})`).join(", ") },
              { id: "filter", header: "Repository filters", cell: (r) => ((r.repositoryFilters as Item[] | undefined) ?? []).map((f) => f.filter).join(", ") || "All repositories" },
            ]}
            create={{
              title: "Add replication rule",
              sections: [{ title: "Destination", fields: [
                { id: "region", label: "Destination Region", type: "select", default: "ap-southeast-1", options: ["ap-southeast-1", "ap-northeast-1", "us-east-1", "us-west-2", "eu-west-1"].map((r) => ({ value: r, label: r })) },
                { id: "prefix", label: "Repository prefix filter", optional: true, placeholder: "prod" },
              ] }],
              submit: async (v) => {
                const next = [...rules.map((r) => ({ destinations: r.destinations, ...(r.repositoryFilters ? { repositoryFilters: r.repositoryFilters } : {}) })), { destinations: [{ region: v.region, registryId: registry.data?.registryId }], ...(sv(v.prefix) ? { repositoryFilters: [{ filter: v.prefix, filterType: "PREFIX_MATCH" }] } : {}) }]
                await callAws(M, "PutReplicationConfiguration", { replicationConfiguration: { rules: next } })
                return "Replication rule added."
              },
            }}
            remove={{ run: async (r) => { await callAws(M, "PutReplicationConfiguration", { replicationConfiguration: { rules: rules.filter((_, n) => n !== r._n).map((x) => ({ destinations: x.destinations, ...(x.repositoryFilters ? { repositoryFilters: x.repositoryFilters } : {}) })) } }) } }}
          />
          <JsonDocPanel
            title="Registry permissions"
            description="Registry policies grant other accounts permission to replicate to, or create repositories in, your registry."
            id="ecr-registry-policy"
            load={async () => sv((await callAws<Item>(M, "GetRegistryPolicy", {}).catch(() => ({}) as Item)).policyText)}
            save={(policyText) => callAws(M, "PutRegistryPolicy", { policyText })}
            remove={() => callAws(M, "DeleteRegistryPolicy", {})}
          />
          {rules.length === 0 && <Box color="text-body-secondary">No replication rules are configured.</Box>}
        </SpaceBetween>
      </ContentLayout>
    </ServiceLayout>
  )
}

const publicRepos: ResourceDef = {
  tagResource: false,
  model: PUB,
  linkColumn: 0,
  path: "/ecr/public-repositories",
  title: "Public repositories",
  singular: "public repository",
  description: "Public repositories in Amazon ECR Public Gallery are visible to anyone.",
  operation: "DescribeRepositories",
  items: (p) => (p.repositories as Item[]) ?? [],
  key: (i) => String(i.repositoryName),
  display: (i) => String(i.repositoryName),
  columns: [col("name", "Repository name", (i) => i.repositoryName), col("uri", "URI", (i) => i.repositoryUri), dateCol("created", "Created at", "createdAt")],
  details: [textField("Repository name", (i) => i.repositoryName), copyField("URI", (i) => i.repositoryUri), copyField("ARN", (i) => i.repositoryArn), dateField("Created at", "createdAt")],
  tabs: [
    {
      id: "images",
      label: "Images",
      render: (i) => (
        <SubTable title="Images" model={PUB} operation="DescribeImages" input={{ repositoryName: i.repositoryName }} items={(p) => (p.imageDetails as Item[]) ?? []} trackBy={(img) => String(img.imageDigest)} columns={[{ id: "tag", header: "Image tag", cell: (img) => ((img.imageTags as string[] | undefined) ?? []).join(", ") || "<untagged>" }, { id: "digest", header: "Digest", cell: (img) => dash(img.imageDigest) }, { id: "pushed", header: "Pushed at", cell: (img) => consoleDate(sv(img.imagePushedAt)) }]} />
      ),
    },
    {
      id: "catalog",
      label: "Catalog data",
      render: (i) => (
        <SubTable title="Catalog data" model={PUB} operation="GetRepositoryCatalogData" input={{ repositoryName: i.repositoryName }} items={(p) => [ob(p.catalogData)]} trackBy={() => "catalog"} columns={[{ id: "desc", header: "Description", cell: (c) => dash(c.description) }, { id: "os", header: "Operating systems", cell: (c) => ((c.operatingSystems as string[] | undefined) ?? []).join(", ") || "–" }, { id: "arch", header: "Architectures", cell: (c) => ((c.architectures as string[] | undefined) ?? []).join(", ") || "–" }]} />
      ),
    },
    { id: "tags", label: "Tags", render: (i) => tags(PUB, i.repositoryArn) },
  ],
  create: { label: "Create repository", href: "/ecr/public-repositories/create" },
  deleteAction: { operation: "DeleteRepository", input: (i) => ({ repositoryName: i.repositoryName, force: true }) },
}

const creates: Record<string, FormSpec> = {
  repositories: {
    title: "Create private repository",
    submitLabel: "Create",
    sections: [
      { title: "General settings", fields: [
        { id: "name", label: "Repository name", constraint: "2 to 256 characters: lowercase letters, numbers, hyphens, underscores, periods, and forward slashes." },
        { id: "immutable", label: "Image tag mutability", type: "select", default: "MUTABLE", options: [{ value: "MUTABLE", label: "Mutable", description: "Image tags can be overwritten." }, { value: "IMMUTABLE", label: "Immutable", description: "Image tags can't be overwritten." }] },
      ] },
      { title: "Encryption settings", fields: [{ id: "encryption", label: "Encryption configuration", type: "select", default: "AES256", options: [{ value: "AES256", label: "AES-256" }, { value: "KMS", label: "AWS KMS" }] }] },
      { title: "Image scan settings", fields: [{ id: "scan", label: "Scan on push", type: "toggle" }] },
      { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
    ],
    valid: (v) => /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*$/.test(String(v.name)),
    submit: async (v) => {
      await callAws(M, "CreateRepository", { repositoryName: v.name, imageTagMutability: v.immutable, encryptionConfiguration: { encryptionType: v.encryption }, imageScanningConfiguration: { scanOnPush: Boolean(v.scan) }, tags: tagList((v.tags as { Key: string; Value?: string }[]) ?? []) })
      return `Successfully created private repository, ${v.name}.`
    },
  },
  "pull-through-cache": {
    title: "Create pull through cache rule",
    sections: [{ title: "Upstream", fields: [
      { id: "upstream", label: "Upstream registry", type: "select", default: "ecr-public", options: [{ value: "ecr-public", label: "Amazon ECR Public", description: "public.ecr.aws" }, { value: "quay", label: "Quay", description: "quay.io" }, { value: "k8s", label: "Kubernetes", description: "registry.k8s.io" }, { value: "docker-hub", label: "Docker Hub", description: "registry-1.docker.io" }, { value: "github-container-registry", label: "GitHub Container Registry", description: "ghcr.io" }] },
      { id: "prefix", label: "Amazon ECR repository prefix", placeholder: "ecr-public" },
      { id: "secret", label: "Secrets Manager secret ARN", optional: true, description: "Required for Docker Hub and GitHub Container Registry." },
    ] }],
    submit: async (v) => {
      const urls: Record<string, string> = { "ecr-public": "public.ecr.aws", quay: "quay.io", k8s: "registry.k8s.io", "docker-hub": "registry-1.docker.io", "github-container-registry": "ghcr.io" }
      await callAws(M, "CreatePullThroughCacheRule", { ecrRepositoryPrefix: v.prefix, upstreamRegistryUrl: urls[String(v.upstream)], upstreamRegistry: v.upstream, ...(sv(v.secret) ? { credentialArn: v.secret } : {}) })
      return "Pull through cache rule created."
    },
  },
  "creation-templates": {
    title: "Create repository creation template",
    sections: [{ title: "Template", fields: [
      { id: "prefix", label: "Prefix", placeholder: "prod", description: "Use ROOT to apply the template to all repositories." },
      { id: "applied", label: "Applied for", type: "multiselect", default: ["PULL_THROUGH_CACHE"], options: [{ value: "PULL_THROUGH_CACHE", label: "Pull through cache" }, { value: "REPLICATION", label: "Replication" }, { value: "CREATE_ON_PUSH", label: "Create on push" }] },
      { id: "immutable", label: "Image tag mutability", type: "select", default: "MUTABLE", options: [{ value: "MUTABLE", label: "Mutable" }, { value: "IMMUTABLE", label: "Immutable" }] },
      { id: "description", label: "Description", optional: true },
    ] }],
    submit: async (v) => { await callAws(M, "CreateRepositoryCreationTemplate", { prefix: v.prefix, appliedFor: v.applied, imageTagMutability: v.immutable, ...(sv(v.description) ? { description: v.description } : {}) }); return "Template created." },
  },
  "public-repositories": {
    title: "Create public repository",
    sections: [{ title: "General settings", fields: [
      { id: "name", label: "Repository name" },
      { id: "description", label: "Description", optional: true },
      { id: "os", label: "Operating systems", type: "multiselect", optional: true, options: ["Linux", "Windows"].map((o) => ({ value: o, label: o })) },
      { id: "arch", label: "Architectures", type: "multiselect", optional: true, options: ["x86", "x86-64", "ARM", "ARM 64"].map((o) => ({ value: o, label: o })) },
    ] }],
    submit: async (v) => {
      await callAws(PUB, "CreateRepository", { repositoryName: v.name, catalogData: { ...(sv(v.description) ? { description: v.description } : {}), ...(((v.os as string[]) ?? []).length ? { operatingSystems: v.os } : {}), ...(((v.arch as string[]) ?? []).length ? { architectures: v.arch } : {}) } })
      return `Successfully created public repository, ${v.name}.`
    },
  },
}

export const ecrApp: ServiceApp = {
  id: "ecr",
  name: "Amazon Elastic Container Registry",
  home: "/ecr/repositories",
  nav: [
    { type: "section", text: "Private registry", items: [
      { type: "link", text: "Repositories", href: "/ecr/repositories" },
      { type: "link", text: "Features & Settings", href: "/ecr/registry" },
      { type: "link", text: "Pull through cache", href: "/ecr/pull-through-cache" },
      { type: "link", text: "Repository creation templates", href: "/ecr/creation-templates" },
    ] },
    { type: "section", text: "Public registry", items: [{ type: "link", text: "Repositories", href: "/ecr/public-repositories" }] },
  ],
  defs: { repositories, "pull-through-cache": pullThrough, "creation-templates": templates, "public-repositories": publicRepos },
  creates,
  pages: { registry: () => <RegistrySettings app={ecrApp} /> },
}

export function EcrApp({ path }: { path: string[] }) {
  return <ServiceRouter app={ecrApp} path={path.length ? path : ["repositories"]} />
}
