"use client"

import Container from "@cloudscape-design/components/container"
import Header from "@cloudscape-design/components/header"
import { CodeView } from "@/components/console/sections"
import { col, copyField, CountDashboard, dateCol, dateField, MapTags, ob, ServiceRouter, Status, stateCol, stateField, SubTable, sv, tagMap, textField, token, type FormSpec, type ServiceApp, type Values } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "imagebuilder"
const base = { tagResource: false, model: M, linkColumn: 0 } as const
const tagsOf = (v: Values) => { const t = tagMap((v.tags as { Key: string; Value?: string }[]) ?? []); return Object.keys(t).length ? t : undefined }
const tags = (arn: unknown) => <MapTags model={M} arn={String(arn)} />
const nameOf = (arn: unknown) => String(arn ?? "").split("/")[1] ?? String(arn ?? "")
const ownerFilter = (owner: string) => ({ owner })

const componentSource = { model: M, operation: "ListComponents", input: { owner: "Self" }, items: (p: Item) => (p.componentVersionList as Item[]) ?? [], value: (i: Item) => String(i.arn), label: (i: Item) => `${i.name} ${i.version}`, description: (i: Item) => String(i.platform) }
const parentSource = { model: M, operation: "ListImages", input: { owner: "Amazon" }, items: (p: Item) => (p.imageVersionList as Item[]) ?? [], value: (i: Item) => String(i.arn).replace(/\/[^/]+$/, "/x.x.x"), label: (i: Item) => String(i.name), description: (i: Item) => `${i.osVersion} · ${i.platform}` }
const recipeSource = { model: M, operation: "ListImageRecipes", items: (p: Item) => (p.imageRecipeSummaryList as Item[]) ?? [], value: (i: Item) => String(i.arn), label: (i: Item) => String(i.name), description: (i: Item) => String(i.arn) }
const infraSource = { model: M, operation: "ListInfrastructureConfigurations", items: (p: Item) => (p.infrastructureConfigurationSummaryList as Item[]) ?? [], value: (i: Item) => String(i.arn), label: (i: Item) => String(i.name) }

const components: ResourceDef = {
  ...base,
  path: "/imagebuilder/components",
  title: "Components",
  singular: "component",
  description: "Components are the building blocks of a recipe: documents that define the steps to build, validate, and test an image.",
  operation: "ListComponents",
  input: ownerFilter("Self"),
  items: (p) => (p.componentVersionList as Item[]) ?? [],
  expand: async (i) => {
    const builds = ((await callAws<Item>(M, "ListComponentBuildVersions", { componentVersionArn: i.arn })).componentSummaryList as Item[]) ?? []
    const latest = builds[builds.length - 1]
    if (!latest) return i
    return { ...i, ...ob((await callAws<Item>(M, "GetComponent", { componentBuildVersionArn: latest.arn })).component), versionArn: i.arn }
  },
  key: (i) => String(i.versionArn ?? i.arn),
  display: (i) => `${i.name} ${i.version}`,
  columns: [col("name", "Name", (i) => i.name), col("version", "Version", (i) => i.version), col("platform", "Platform", (i) => i.platform), col("type", "Type", (i) => i.type), col("owner", "Owner", (i) => i.owner), dateCol("created", "Date created", "dateCreated")],
  details: [textField("Name", (i) => i.name), textField("Version", (i) => i.version), copyField("ARN", (i) => i.arn), textField("Platform", (i) => i.platform), textField("Type", (i) => i.type), textField("Description", (i) => i.description), textField("Change description", (i) => i.changeDescription), textField("Supported OS versions", (i) => i.supportedOsVersions), stateField("Status", "status"), dateField("Date created", "dateCreated")],
  tabs: [
    { id: "document", label: "Content", render: (i) => <Container header={<Header variant="h2" description="Components are immutable. To change the document, create a new version.">Definition document</Header>}><CodeView value={sv(i.data)} /></Container> },
    { id: "tags", label: "Tags", render: (i) => tags(i.arn) },
  ],
  create: { label: "Create component", href: "/imagebuilder/components/create" },
  deleteAction: { operation: "DeleteComponent", input: (i) => ({ componentBuildVersionArn: i.arn }) },
}

const recipes: ResourceDef = {
  ...base,
  path: "/imagebuilder/image-recipes",
  title: "Image recipes",
  singular: "image recipe",
  description: "An image recipe defines the base image and the components to apply to produce the desired configuration.",
  operation: "ListImageRecipes",
  items: (p) => (p.imageRecipeSummaryList as Item[]) ?? [],
  expand: async (i) => ({ ...i, ...ob((await callAws<Item>(M, "GetImageRecipe", { imageRecipeArn: i.arn })).imageRecipe) }),
  key: (i) => String(i.arn),
  display: (i) => String(i.name),
  columns: [col("name", "Name", (i) => i.name), col("version", "Version", (i) => i.version), col("platform", "Platform", (i) => i.platform), col("parent", "Base image", (i) => nameOf(i.parentImage)), col("owner", "Owner", (i) => i.owner), dateCol("created", "Date created", "dateCreated")],
  details: [textField("Name", (i) => i.name), textField("Version", (i) => i.version), copyField("ARN", (i) => i.arn), textField("Platform", (i) => i.platform), copyField("Base image", (i) => i.parentImage), textField("Working directory", (i) => i.workingDirectory), textField("Description", (i) => i.description), dateField("Date created", "dateCreated")],
  tabs: [
    {
      id: "components",
      label: "Components",
      render: (i) => (
        <SubTable title="Components" model={M} operation="GetImageRecipe" input={{ imageRecipeArn: i.arn }} items={(p) => (ob(p.imageRecipe).components as Item[]) ?? []} trackBy={(c) => String(c.componentArn)} columns={[{ id: "name", header: "Component", cell: (c) => nameOf(c.componentArn) }, { id: "arn", header: "ARN", cell: (c) => dash(c.componentArn) }]} />
      ),
    },
    {
      id: "storage",
      label: "Storage",
      render: (i) => (
        <SubTable title="Block device mappings" model={M} operation="GetImageRecipe" input={{ imageRecipeArn: i.arn }} items={(p) => (ob(p.imageRecipe).blockDeviceMappings as Item[]) ?? []} trackBy={(b) => String(b.deviceName)} columns={[{ id: "dev", header: "Device name", cell: (b) => dash(b.deviceName) }, { id: "size", header: "Size (GiB)", cell: (b) => dash(ob(b.ebs).volumeSize) }, { id: "type", header: "Volume type", cell: (b) => dash(ob(b.ebs).volumeType) }]} />
      ),
    },
    { id: "tags", label: "Tags", render: (i) => tags(i.arn) },
  ],
  create: { label: "Create image recipe", href: "/imagebuilder/image-recipes/create" },
  deleteAction: { operation: "DeleteImageRecipe", input: (i) => ({ imageRecipeArn: i.arn }) },
}

const infra: ResourceDef = {
  ...base,
  path: "/imagebuilder/infrastructure-configurations",
  title: "Infrastructure configurations",
  singular: "infrastructure configuration",
  description: "Infrastructure configurations define the EC2 infrastructure that builds and tests your images.",
  operation: "ListInfrastructureConfigurations",
  items: (p) => (p.infrastructureConfigurationSummaryList as Item[]) ?? [],
  expand: async (i) => ({ ...i, ...ob((await callAws<Item>(M, "GetInfrastructureConfiguration", { infrastructureConfigurationArn: i.arn })).infrastructureConfiguration) }),
  key: (i) => String(i.arn),
  display: (i) => String(i.name),
  columns: [col("name", "Name", (i) => i.name), col("profile", "Instance profile", (i) => i.instanceProfileName), col("types", "Instance types", (i) => ((i.instanceTypes as string[] | undefined) ?? []).join(", ")), col("desc", "Description", (i) => i.description), dateCol("created", "Date created", "dateCreated")],
  details: [textField("Name", (i) => i.name), copyField("ARN", (i) => i.arn), textField("Instance profile", (i) => i.instanceProfileName), textField("Instance types", (i) => i.instanceTypes), textField("Subnet", (i) => i.subnetId), textField("Security groups", (i) => i.securityGroupIds), textField("Key pair", (i) => i.keyPair), textField("Terminate instance on failure", (i) => (i.terminateInstanceOnFailure === false ? "No" : "Yes")), textField("SNS topic", (i) => i.snsTopicArn), textField("S3 logs", (i) => { const l = ob(ob(i.logging).s3Logs); return l.s3BucketName ? `s3://${l.s3BucketName}/${l.s3KeyPrefix ?? ""}` : undefined }), textField("Description", (i) => i.description), dateField("Date created", "dateCreated")],
  tabs: [{ id: "tags", label: "Tags", render: (i) => tags(i.arn) }],
  create: { label: "Create infrastructure configuration", href: "/imagebuilder/infrastructure-configurations/create" },
  deleteAction: { operation: "DeleteInfrastructureConfiguration", input: (i) => ({ infrastructureConfigurationArn: i.arn }) },
}

const pipelines: ResourceDef = {
  ...base,
  path: "/imagebuilder/image-pipelines",
  title: "Image pipelines",
  singular: "image pipeline",
  description: "An image pipeline automates building, testing, and distributing images on a schedule or on demand.",
  operation: "ListImagePipelines",
  items: (p) => (p.imagePipelineList as Item[]) ?? [],
  key: (i) => String(i.arn),
  display: (i) => String(i.name),
  columns: [col("name", "Pipeline name", (i) => i.name), stateCol("status", "Pipeline status"), col("recipe", "Recipe", (i) => nameOf(i.imageRecipeArn ?? i.containerRecipeArn)), col("schedule", "Schedule", (i) => ob(i.schedule).scheduleExpression ?? "Manual"), dateCol("last", "Last run", "dateLastRun"), dateCol("next", "Next run", "dateNextRun")],
  details: [textField("Pipeline name", (i) => i.name), copyField("ARN", (i) => i.arn), stateField("Status", "status"), textField("Platform", (i) => i.platform), copyField("Image recipe", (i) => i.imageRecipeArn), copyField("Infrastructure configuration", (i) => i.infrastructureConfigurationArn), copyField("Distribution configuration", (i) => i.distributionConfigurationArn), textField("Schedule", (i) => ob(i.schedule).scheduleExpression ?? "Manual"), textField("Image tests", (i) => (ob(i.imageTestsConfiguration).imageTestsEnabled === false ? "Disabled" : "Enabled")), textField("Enhanced image metadata", (i) => (i.enhancedImageMetadataEnabled === false ? "Disabled" : "Enabled")), dateField("Date created", "dateCreated"), dateField("Last run", "dateLastRun")],
  tabs: [
    { id: "tags", label: "Tags", render: (i) => tags(i.arn) },
  ],
  actions: [
    { id: "run", text: "Run pipeline", enabled: (s) => s.length === 1 && s[0].status !== "DISABLED", run: (s) => callAws(M, "StartImagePipelineExecution", { imagePipelineArn: s[0].arn, clientToken: token() }), success: () => "Pipeline run started. The new image appears on the Images page." },
    { id: "disable", text: "Disable pipeline", enabled: (s) => s.length === 1 && s[0].status === "ENABLED", run: (s) => callAws(M, "UpdateImagePipeline", { imagePipelineArn: s[0].arn, imageRecipeArn: s[0].imageRecipeArn, infrastructureConfigurationArn: s[0].infrastructureConfigurationArn, status: "DISABLED", clientToken: token() }), success: () => "Pipeline disabled." },
    { id: "enable", text: "Enable pipeline", enabled: (s) => s.length === 1 && s[0].status === "DISABLED", run: (s) => callAws(M, "UpdateImagePipeline", { imagePipelineArn: s[0].arn, imageRecipeArn: s[0].imageRecipeArn, infrastructureConfigurationArn: s[0].infrastructureConfigurationArn, status: "ENABLED", clientToken: token() }), success: () => "Pipeline enabled." },
  ],
  create: { label: "Create image pipeline", href: "/imagebuilder/image-pipelines/create" },
  deleteAction: { operation: "DeleteImagePipeline", input: (i) => ({ imagePipelineArn: i.arn }) },
}

const images: ResourceDef = {
  ...base,
  path: "/imagebuilder/images",
  title: "Images",
  singular: "image",
  description: "Images that you created with Image Builder.",
  operation: "ListImages",
  input: ownerFilter("Self"),
  items: (p) => (p.imageVersionList as Item[]) ?? [],
  expand: async (i) => {
    const builds = ((await callAws<Item>(M, "ListImageBuildVersions", { imageVersionArn: i.arn })).imageSummaryList as Item[]) ?? []
    return { ...i, builds }
  },
  key: (i) => String(i.arn),
  display: (i) => `${i.name} ${i.version}`,
  columns: [col("name", "Name", (i) => i.name), col("version", "Version", (i) => i.version), col("type", "Type", (i) => i.type), col("platform", "Platform", (i) => i.platform), col("builds", "Build versions", (i) => ((i.builds as unknown[] | undefined) ?? []).length), dateCol("created", "Date created", "dateCreated")],
  details: [textField("Name", (i) => i.name), textField("Version", (i) => i.version), copyField("ARN", (i) => i.arn), textField("Type", (i) => i.type), textField("Platform", (i) => i.platform), textField("OS version", (i) => i.osVersion), textField("Build type", (i) => i.buildType), dateField("Date created", "dateCreated")],
  tabs: [
    {
      id: "builds",
      label: "Build versions",
      render: (i) => (
        <SubTable
          title="Build versions"
          model={M}
          operation="ListImageBuildVersions"
          input={{ imageVersionArn: i.arn }}
          items={(p) => (p.imageSummaryList as Item[]) ?? []}
          trackBy={(b) => String(b.arn)}
          columns={[
            { id: "arn", header: "Image build version", cell: (b) => String(b.arn).split("/").slice(-2).join("/") },
            { id: "status", header: "Status", cell: (b) => <Status value={ob(b.state).status} /> },
            { id: "reason", header: "Reason", cell: (b) => dash(ob(b.state).reason) },
            { id: "amis", header: "Output AMIs", cell: (b) => ((ob(b.outputResources).amis as Item[] | undefined) ?? []).map((a) => `${a.image} (${a.region})`).join(", ") || "–" },
            { id: "created", header: "Date created", cell: (b) => consoleDate(sv(b.dateCreated)) },
          ]}
          actions={[{ label: "Cancel build", enabled: (b) => ["PENDING", "BUILDING", "TESTING"].includes(String(ob(b.state).status)), run: (b) => callAws(M, "CancelImageCreation", { imageBuildVersionArn: b.arn, clientToken: token() }) }]}
        />
      ),
    },
  ],
}

const managedImages: ResourceDef = { ...images, path: "/imagebuilder/managed-images", title: "Managed images", description: "Base images that AWS manages, for use as the parent image of a recipe.", input: ownerFilter("Amazon"), expand: undefined, tabs: [], columns: [col("name", "Name", (i) => i.name), col("version", "Version", (i) => i.version), col("platform", "Platform", (i) => i.platform), col("os", "OS version", (i) => i.osVersion), dateCol("created", "Date created", "dateCreated")] }

const workflows: ResourceDef = {
  ...base,
  path: "/imagebuilder/workflows",
  title: "Workflows",
  singular: "workflow",
  description: "Image workflows define the sequence of steps that Image Builder runs to build and test images.",
  operation: "ListWorkflows",
  items: (p) => (p.workflowVersionList as Item[]) ?? [],
  key: (i) => String(i.arn),
  display: (i) => `${i.name} ${i.version}`,
  columns: [col("name", "Name", (i) => i.name), col("version", "Version", (i) => i.version), col("type", "Type", (i) => i.type), col("owner", "Owner", (i) => i.owner), dateCol("created", "Date created", "dateCreated")],
  details: [textField("Name", (i) => i.name), textField("Version", (i) => i.version), copyField("ARN", (i) => i.arn), textField("Type", (i) => i.type), textField("Description", (i) => i.description), dateField("Date created", "dateCreated")],
  create: { label: "Create workflow", href: "/imagebuilder/workflows/create" },
}

const stubDef = (path: string, title: string, operation: string): ResourceDef => ({ ...base, path: `/imagebuilder/${path}`, title, singular: title.toLowerCase(), operation, items: () => [], key: (i) => String(i.arn), columns: [col("name", "Name", (i) => i.name)], details: [] })

const defaultComponent = `name: HelloWorld
description: Run a command during the build phase.
schemaVersion: 1.0
phases:
  - name: build
    steps:
      - name: HelloWorldStep
        action: ExecuteBash
        inputs:
          commands:
            - echo "Hello World! Build."
`
const defaultWorkflow = `name: build-image
description: Build an image.
schemaVersion: 1.0
steps:
  - name: LaunchBuildInstance
    action: LaunchInstance
    onFailure: Abort
    inputs:
      waitFor: "ssmAgent"
`

const creates: Record<string, FormSpec> = {
  components: {
    title: "Create component",
    sections: [
      { title: "Component details", fields: [
        { id: "type", label: "Component type", type: "select", default: "Build", options: [{ value: "Build", label: "Build" }, { value: "Test", label: "Test" }] },
        { id: "platform", label: "Image operating system (OS)", type: "select", default: "Linux", options: [{ value: "Linux", label: "Linux" }, { value: "Windows", label: "Windows" }, { value: "macOS", label: "macOS" }] },
        { id: "name", label: "Component name" },
        { id: "version", label: "Component version", default: "1.0.0", constraint: "Major.minor.patch, for example 1.0.0." },
        { id: "description", label: "Description", optional: true },
      ] },
      { title: "Definition document", fields: [{ id: "data", label: "Content (YAML)", type: "json", rows: 14, default: defaultComponent }] },
      { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
    ],
    valid: (v) => /^\d+\.\d+\.\d+$/.test(String(v.version)),
    submit: async (v) => { await callAws(M, "CreateComponent", { name: v.name, semanticVersion: v.version, platform: v.platform, data: v.data, ...(sv(v.description) ? { description: v.description } : {}), tags: tagsOf(v), clientToken: token() }); return `Component ${v.name} created.` },
  },
  "image-recipes": {
    title: "Create image recipe",
    sections: [
      { title: "Recipe details", fields: [{ id: "name", label: "Name" }, { id: "version", label: "Version", default: "1.0.0" }, { id: "description", label: "Description", optional: true }] },
      { title: "Base image", fields: [{ id: "parent", label: "Managed image", type: "select", source: parentSource, description: "Use the latest available OS version of the selected image." }] },
      { title: "Components", fields: [{ id: "components", label: "Build and test components", type: "multiselect", source: componentSource, description: "Components run in the order that you choose them." }] },
      { title: "Storage (volumes)", fields: [{ id: "size", label: "Root volume size (GiB)", type: "number", default: "8" }, { id: "volType", label: "Volume type", type: "select", default: "gp3", options: ["gp3", "gp2", "io1", "io2"].map((t) => ({ value: t, label: t })) }] },
      { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
    ],
    submit: async (v) => {
      await callAws(M, "CreateImageRecipe", { name: v.name, semanticVersion: v.version, parentImage: v.parent, components: ((v.components as string[]) ?? []).map((componentArn) => ({ componentArn })), blockDeviceMappings: [{ deviceName: "/dev/xvda", ebs: { volumeSize: Number(v.size), volumeType: v.volType, deleteOnTermination: true } }], ...(sv(v.description) ? { description: v.description } : {}), tags: tagsOf(v), clientToken: token() })
      return `Image recipe ${v.name} created.`
    },
  },
  "infrastructure-configurations": {
    title: "Create infrastructure configuration",
    sections: [
      { title: "General", fields: [{ id: "name", label: "Name" }, { id: "description", label: "Description", optional: true }, { id: "profile", label: "IAM role (instance profile)", type: "select", source: { model: "iam", operation: "ListInstanceProfiles", items: (p) => (p.InstanceProfiles as Item[]) ?? [], value: (i) => String(i.InstanceProfileName), label: (i) => String(i.InstanceProfileName) }, description: "The instance profile must include the EC2InstanceProfileForImageBuilder and AmazonSSMManagedInstanceCore policies." }] },
      { title: "AWS infrastructure", fields: [
        { id: "types", label: "Instance type", type: "multiselect", default: ["t3.micro"], options: ["t3.micro", "t3.small", "t3.medium", "m5.large", "c5.large"].map((t) => ({ value: t, label: t })) },
        { id: "terminate", label: "Terminate instance on failure", type: "toggle", default: true },
        { id: "bucket", label: "S3 bucket for logs", optional: true },
      ] },
      { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
    ],
    submit: async (v) => {
      await callAws(M, "CreateInfrastructureConfiguration", { name: v.name, instanceProfileName: v.profile, instanceTypes: v.types, terminateInstanceOnFailure: Boolean(v.terminate), ...(sv(v.bucket) ? { logging: { s3Logs: { s3BucketName: v.bucket } } } : {}), ...(sv(v.description) ? { description: v.description } : {}), tags: tagsOf(v), clientToken: token() })
      return `Infrastructure configuration ${v.name} created.`
    },
  },
  "image-pipelines": {
    title: "Create image pipeline",
    sections: [
      { title: "Pipeline details", fields: [
        { id: "name", label: "Name" },
        { id: "description", label: "Description", optional: true },
        { id: "schedule", label: "Build schedule", type: "select", default: "manual", options: [{ value: "manual", label: "Manual" }, { value: "cron(0 0 * * ? *)", label: "Daily at 00:00 UTC" }, { value: "cron(0 0 ? * sun *)", label: "Weekly on Sunday" }] },
        { id: "tests", label: "Enable image testing", type: "toggle", default: true },
      ] },
      { title: "Recipe and infrastructure", fields: [{ id: "recipe", label: "Image recipe", type: "select", source: recipeSource }, { id: "infra", label: "Infrastructure configuration", type: "select", source: infraSource }] },
      { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
    ],
    submit: async (v) => {
      await callAws(M, "CreateImagePipeline", { name: v.name, imageRecipeArn: v.recipe, infrastructureConfigurationArn: v.infra, imageTestsConfiguration: { imageTestsEnabled: Boolean(v.tests) }, ...(v.schedule !== "manual" ? { schedule: { scheduleExpression: v.schedule } } : {}), ...(sv(v.description) ? { description: v.description } : {}), tags: tagsOf(v), clientToken: token() })
      return `Image pipeline ${v.name} created.`
    },
  },
  workflows: {
    title: "Create workflow",
    sections: [
      { title: "Workflow details", fields: [{ id: "name", label: "Name" }, { id: "version", label: "Version", default: "1.0.0" }, { id: "type", label: "Type", type: "select", default: "BUILD", options: [{ value: "BUILD", label: "Build" }, { value: "TEST", label: "Test" }, { value: "DISTRIBUTION", label: "Distribution" }] }, { id: "description", label: "Description", optional: true }] },
      { title: "Definition document", fields: [{ id: "data", label: "Content (YAML)", type: "json", rows: 12, default: defaultWorkflow }] },
    ],
    submit: async (v) => { await callAws(M, "CreateWorkflow", { name: v.name, semanticVersion: v.version, type: v.type, data: v.data, ...(sv(v.description) ? { description: v.description } : {}), clientToken: token() }); return `Workflow ${v.name} created.` },
  },
}

export const ibApp: ServiceApp = {
  id: "imagebuilder",
  name: "EC2 Image Builder",
  home: "/imagebuilder",
  nav: [
    { type: "link", text: "Dashboard", href: "/imagebuilder" },
    { type: "link", text: "Image pipelines", href: "/imagebuilder/image-pipelines" },
    { type: "link", text: "Images", href: "/imagebuilder/images" },
    { type: "link", text: "Managed images", href: "/imagebuilder/managed-images" },
    { type: "section", text: "Saved configurations", items: [
      { type: "link", text: "Image recipes", href: "/imagebuilder/image-recipes" },
      { type: "link", text: "Container recipes", href: "/imagebuilder/container-recipes" },
      { type: "link", text: "Components", href: "/imagebuilder/components" },
      { type: "link", text: "Image workflows", href: "/imagebuilder/workflows" },
      { type: "link", text: "Infrastructure configurations", href: "/imagebuilder/infrastructure-configurations" },
      { type: "link", text: "Distribution settings", href: "/imagebuilder/distribution-settings" },
      { type: "link", text: "Lifecycle policies", href: "/imagebuilder/lifecycle-policies" },
    ] },
  ],
  defs: {
    "image-pipelines": pipelines,
    images,
    "managed-images": managedImages,
    "image-recipes": recipes,
    "container-recipes": stubDef("container-recipes", "Container recipes", "ListContainerRecipes"),
    components,
    workflows,
    "infrastructure-configurations": infra,
    "distribution-settings": stubDef("distribution-settings", "Distribution settings", "ListDistributionConfigurations"),
    "lifecycle-policies": stubDef("lifecycle-policies", "Lifecycle policies", "ListLifecyclePolicies"),
  },
  creates,
  dashboard: () => <CountDashboard app={ibApp} title="EC2 Image Builder" description="Automate the creation, management, and deployment of customized, secure, and up-to-date server images." sections={["image-pipelines", "images", "image-recipes", "components", "infrastructure-configurations", "workflows"]} />,
}

export function ImageBuilderApp({ path }: { path: string[] }) {
  return <ServiceRouter app={ibApp} path={path} />
}
