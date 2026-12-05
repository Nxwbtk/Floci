"use client"

import FormField from "@cloudscape-design/components/form-field"
import Select from "@cloudscape-design/components/select"
import { useState } from "react"
import { EditModal } from "@/components/console/sections"
import { col, copyField, CountDashboard, dateCol, dateField, LinkTo, ob, ServiceRouter, Status, stateCol, stateField, SubTable, sv, TagsPanel, textField, type FormSpec, type ServiceApp } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws, useAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "elasticbeanstalk"
const base = { tagResource: false, model: M, linkColumn: 0 } as const
const health: Record<string, string> = { Green: "Ok", Yellow: "Warning", Red: "Severe", Grey: "No data" }
const appSource = { model: M, operation: "DescribeApplications", items: (p: Item) => (p.Applications as Item[]) ?? [], value: (i: Item) => String(i.ApplicationName), label: (i: Item) => String(i.ApplicationName) }
const stackSource = { model: M, operation: "ListAvailableSolutionStacks", items: (p: Item) => ((p.SolutionStacks as string[]) ?? []).map((s) => ({ s })), value: (i: Item) => String(i.s), label: (i: Item) => String(i.s) }

const tags = (arn: unknown) => (
  <TagsPanel
    id={`eb-${arn}`}
    load={async () => ((await callAws<{ ResourceTags?: { Key: string; Value: string }[] }>(M, "ListTagsForResource", { ResourceArn: arn })).ResourceTags ?? [])}
    save={async (add, remove) => { await callAws(M, "UpdateTagsForResource", { ResourceArn: arn, ...(add.length ? { TagsToAdd: add.map((t) => ({ Key: t.Key, Value: t.Value ?? "" })) } : {}), ...(remove.length ? { TagsToRemove: remove } : {}) }) }}
  />
)

function DeployModal({ item, close, refresh }: { item: Item; close: () => void; refresh: () => Promise<unknown> }) {
  const versions = useAws<{ ApplicationVersions?: Item[] }>(M, "DescribeApplicationVersions", { ApplicationName: item.ApplicationName })
  const [label, setLabel] = useState(String(item.VersionLabel ?? ""))
  const options = (versions.data?.ApplicationVersions ?? []).map((v) => ({ value: String(v.VersionLabel), label: String(v.VersionLabel), description: String(v.Description ?? "") }))
  return (
    <EditModal visible title="Upload and deploy" saveLabel="Deploy" saveDisabled={!label} onDismiss={close} success={`Deploying version ${label} to ${item.EnvironmentName}.`} onSave={async () => { await callAws(M, "UpdateEnvironment", { EnvironmentName: item.EnvironmentName, VersionLabel: label }); await refresh() }}>
      <FormField label="Application version"><Select expandToViewport selectedOption={options.find((o) => o.value === label) ?? null} placeholder="Choose a version" statusType={versions.isPending ? "loading" : "finished"} empty="No application versions" options={options} onChange={({ detail }) => setLabel(detail.selectedOption.value ?? "")} /></FormField>
    </EditModal>
  )
}

const environments: ResourceDef = {
  ...base,
  path: "/elasticbeanstalk/environments",
  title: "Environments",
  singular: "environment",
  description: "An environment is a collection of AWS resources running an application version.",
  operation: "DescribeEnvironments",
  input: { IncludeDeleted: false },
  items: (p) => (p.Environments as Item[]) ?? [],
  key: (i) => String(i.EnvironmentName),
  display: (i) => String(i.EnvironmentName),
  columns: [
    col("name", "Environment name", (i) => i.EnvironmentName),
    { id: "health", label: "Health", value: (i: Item) => <Status value={health[String(i.Health)] ?? i.Health} /> },
    col("app", "Application name", (i) => i.ApplicationName),
    col("platform", "Platform", (i) => i.SolutionStackName),
    col("domain", "Domain", (i) => i.CNAME),
    col("version", "Running version", (i) => i.VersionLabel),
    col("tier", "Tier name", (i) => ob(i.Tier).Name),
    dateCol("created", "Date created", "DateCreated"),
  ],
  details: [
    textField("Environment name", (i) => i.EnvironmentName),
    textField("Environment ID", (i) => i.EnvironmentId),
    copyField("Domain", (i) => i.CNAME),
    textField("Application name", (i) => i.ApplicationName),
    stateField("Status", "Status"),
    textField("Health", (i) => `${health[String(i.Health)] ?? i.Health ?? "–"}${i.HealthStatus ? ` (${i.HealthStatus})` : ""}`),
    textField("Platform", (i) => i.SolutionStackName),
    copyField("Platform ARN", (i) => i.PlatformArn),
    textField("Running version", (i) => i.VersionLabel),
    textField("Tier", (i) => `${ob(i.Tier).Name ?? ""} ${ob(i.Tier).Type ?? ""}`),
    copyField("Environment ARN", (i) => i.EnvironmentArn),
    dateField("Date created", "DateCreated"),
    dateField("Last updated", "DateUpdated"),
  ],
  tabs: [
    {
      id: "events",
      label: "Events",
      render: (i) => (
        <SubTable title="Events" model={M} operation="DescribeEvents" input={{ EnvironmentName: i.EnvironmentName }} items={(p) => (p.Events as Item[]) ?? []} trackBy={(e) => `${e.EventDate}-${e.Message}`} columns={[
          { id: "time", header: "Time", cell: (e) => consoleDate(sv(e.EventDate)) },
          { id: "type", header: "Type", cell: (e) => dash(e.Severity) },
          { id: "details", header: "Details", cell: (e) => dash(e.Message) },
        ]} />
      ),
    },
    {
      id: "health",
      label: "Health",
      render: (i) => (
        <SubTable title="Instances" model={M} operation="DescribeInstancesHealth" input={{ EnvironmentName: i.EnvironmentName, AttributeNames: ["All"] }} items={(p) => (p.InstanceHealthList as Item[]) ?? []} trackBy={(h) => String(h.InstanceId)} columns={[
          { id: "id", header: "Instance ID", cell: (h) => dash(h.InstanceId) },
          { id: "status", header: "Status", cell: (h) => <Status value={h.HealthStatus} /> },
          { id: "color", header: "Health", cell: (h) => dash(health[String(h.Color)] ?? h.Color) },
          { id: "type", header: "Instance type", cell: (h) => dash(h.InstanceType) },
          { id: "az", header: "Availability Zone", cell: (h) => dash(h.AvailabilityZone) },
          { id: "launched", header: "Launched", cell: (h) => consoleDate(sv(h.LaunchedAt)) },
        ]} />
      ),
    },
    {
      id: "configuration",
      label: "Configuration",
      render: (i) => (
        <SubTable title="Configuration settings" model={M} operation="DescribeConfigurationSettings" input={{ ApplicationName: i.ApplicationName, EnvironmentName: i.EnvironmentName }} items={(p) => (ob(((p.ConfigurationSettings as Item[]) ?? [])[0]).OptionSettings as Item[]) ?? []} trackBy={(o) => `${o.Namespace}:${o.OptionName}`} columns={[
          { id: "ns", header: "Namespace", cell: (o) => dash(o.Namespace) },
          { id: "name", header: "Option", cell: (o) => dash(o.OptionName) },
          { id: "value", header: "Value", cell: (o) => dash(o.Value) },
        ]} />
      ),
    },
    {
      id: "resources",
      label: "Resources",
      render: (i) => (
        <SubTable title="Environment resources" model={M} operation="DescribeEnvironmentResources" input={{ EnvironmentName: i.EnvironmentName }} items={(p) => { const r = ob(p.EnvironmentResources); return (["Instances", "AutoScalingGroups", "LoadBalancers", "LaunchConfigurations", "LaunchTemplates", "Queues", "Triggers"] as const).flatMap((k) => ((r[k] as Item[] | undefined) ?? []).map((x) => ({ type: k, id: x.Id ?? x.Name ?? x.URL }))) }} trackBy={(r) => `${r.type}-${r.id}`} columns={[{ id: "type", header: "Resource type", cell: (r) => dash(r.type) }, { id: "id", header: "Identifier", cell: (r) => dash(r.id) }]} />
      ),
    },
    {
      id: "managed",
      label: "Managed updates",
      render: (i) => (
        <SubTable title="Managed action history" model={M} operation="DescribeEnvironmentManagedActionHistory" input={{ EnvironmentName: i.EnvironmentName }} items={(p) => (p.ManagedActionHistoryItems as Item[]) ?? []} trackBy={(a) => String(a.ActionId)} columns={[{ id: "desc", header: "Description", cell: (a) => dash(a.ActionDescription) }, { id: "status", header: "Status", cell: (a) => <Status value={a.Status} /> }, { id: "type", header: "Type", cell: (a) => dash(a.ActionType) }, { id: "finished", header: "Finished", cell: (a) => consoleDate(sv(a.FinishedTime)) }]} />
      ),
    },
    { id: "tags", label: "Tags", render: (i) => tags(i.EnvironmentArn) },
  ],
  actions: [
    { id: "deploy", text: "Upload and deploy", enabled: (s) => s.length === 1, modal: ({ items, close, ctx }) => <DeployModal item={items[0]} close={close} refresh={ctx.refresh} /> },
    { id: "restart", text: "Restart app server(s)", enabled: (s) => s.length === 1, run: (s) => callAws(M, "RestartAppServer", { EnvironmentName: s[0].EnvironmentName }), success: () => "Restarting app servers." },
    { id: "rebuild", text: "Rebuild environment", enabled: (s) => s.length === 1, run: (s) => callAws(M, "RebuildEnvironment", { EnvironmentName: s[0].EnvironmentName }), success: () => "Rebuilding environment." },
    { id: "swap", text: "Swap environment domain", enabled: (s) => s.length === 2, run: (s) => callAws(M, "SwapEnvironmentCNAMEs", { SourceEnvironmentName: s[0].EnvironmentName, DestinationEnvironmentName: s[1].EnvironmentName }), success: () => "Swapping environment domains." },
    { id: "logs", text: "Request logs (last 100 lines)", enabled: (s) => s.length === 1, run: (s) => callAws(M, "RequestEnvironmentInfo", { EnvironmentName: s[0].EnvironmentName, InfoType: "tail" }), success: () => "Log request sent." },
  ],
  create: { label: "Create environment", href: "/elasticbeanstalk/environments/create" },
  deleteAction: { operation: "TerminateEnvironment", input: (i) => ({ EnvironmentName: i.EnvironmentName }), warning: "Terminating an environment deletes all of its AWS resources." },
}

const applications: ResourceDef = {
  ...base,
  path: "/elasticbeanstalk/applications",
  title: "Applications",
  singular: "application",
  description: "An application is a logical collection of environments, versions, and saved configurations.",
  operation: "DescribeApplications",
  items: (p) => (p.Applications as Item[]) ?? [],
  key: (i) => String(i.ApplicationName),
  display: (i) => String(i.ApplicationName),
  columns: [col("name", "Application name", (i) => i.ApplicationName), col("versions", "Versions", (i) => ((i.Versions as unknown[] | undefined) ?? []).length), col("desc", "Description", (i) => i.Description), dateCol("created", "Date created", "DateCreated"), dateCol("updated", "Last modified", "DateUpdated")],
  details: [textField("Application name", (i) => i.ApplicationName), copyField("ARN", (i) => i.ApplicationArn), textField("Description", (i) => i.Description), textField("Saved configurations", (i) => i.ConfigurationTemplates), textField("Version lifecycle", (i) => (ob(ob(ob(i.ResourceLifecycleConfig).VersionLifecycleConfig).MaxCountRule).Enabled ? `Keep ${ob(ob(ob(i.ResourceLifecycleConfig).VersionLifecycleConfig).MaxCountRule).MaxCount} versions` : "Off")), dateField("Date created", "DateCreated")],
  tabs: [
    {
      id: "environments",
      label: "Environments",
      render: (i) => <SubTable title="Environments" model={M} operation="DescribeEnvironments" input={{ ApplicationName: i.ApplicationName, IncludeDeleted: false }} items={(p) => (p.Environments as Item[]) ?? []} trackBy={(e) => String(e.EnvironmentId)} columns={[{ id: "name", header: "Environment name", cell: (e) => <LinkTo href={`/elasticbeanstalk/environments/${e.EnvironmentName}`}>{String(e.EnvironmentName)}</LinkTo> }, { id: "health", header: "Health", cell: (e) => <Status value={health[String(e.Health)] ?? e.Health} /> }, { id: "version", header: "Running version", cell: (e) => dash(e.VersionLabel) }]} />,
    },
    {
      id: "versions",
      label: "Application versions",
      render: (i) => (
        <SubTable
          title="Application versions"
          model={M}
          operation="DescribeApplicationVersions"
          input={{ ApplicationName: i.ApplicationName }}
          items={(p) => (p.ApplicationVersions as Item[]) ?? []}
          trackBy={(v) => String(v.VersionLabel)}
          columns={[
            { id: "label", header: "Version label", cell: (v) => dash(v.VersionLabel) },
            { id: "desc", header: "Description", cell: (v) => dash(v.Description) },
            { id: "source", header: "Source", cell: (v) => (ob(v.SourceBundle).S3Bucket ? `s3://${ob(v.SourceBundle).S3Bucket}/${ob(v.SourceBundle).S3Key}` : "Sample application") },
            { id: "status", header: "Status", cell: (v) => <Status value={v.Status} /> },
            { id: "created", header: "Date created", cell: (v) => consoleDate(sv(v.DateCreated)) },
          ]}
          create={{
            title: "Upload application version",
            sections: [{ title: "Version", fields: [
              { id: "label", label: "Version label" },
              { id: "desc", label: "Description", optional: true },
              { id: "bucket", label: "S3 bucket", type: "select", optional: true, source: { model: "s3", operation: "ListBuckets", items: (p) => (p.Buckets as Item[]) ?? [], value: (b) => String(b.Name), label: (b) => String(b.Name) }, description: "Leave empty to use the sample application." },
              { id: "key", label: "S3 key", optional: true, placeholder: "app.zip", show: (v) => Boolean(sv(v.bucket)) },
            ] }],
            submit: async (v) => { await callAws(M, "CreateApplicationVersion", { ApplicationName: i.ApplicationName, VersionLabel: v.label, ...(sv(v.desc) ? { Description: v.desc } : {}), ...(sv(v.bucket) ? { SourceBundle: { S3Bucket: v.bucket, S3Key: v.key } } : {}), Process: false }); return `Application version ${v.label} created.` },
          }}
          remove={{ run: (v) => callAws(M, "DeleteApplicationVersion", { ApplicationName: i.ApplicationName, VersionLabel: v.VersionLabel }) }}
        />
      ),
    },
    {
      id: "saved",
      label: "Saved configurations",
      render: (i) => (
        <SubTable
          title="Saved configurations"
          model={M}
          operation="DescribeApplications"
          input={{ ApplicationNames: [i.ApplicationName] }}
          items={(p) => ((ob(((p.Applications as Item[]) ?? [])[0]).ConfigurationTemplates as string[]) ?? []).map((name) => ({ name }))}
          trackBy={(t) => String(t.name)}
          columns={[{ id: "name", header: "Configuration name", cell: (t) => dash(t.name) }]}
          create={{
            title: "Save configuration",
            sections: [{ title: "Saved configuration", fields: [
              { id: "name", label: "Configuration name" },
              { id: "env", label: "Environment", type: "select", source: { model: M, operation: "DescribeEnvironments", input: { ApplicationName: i.ApplicationName, IncludeDeleted: false }, items: (p) => (p.Environments as Item[]) ?? [], value: (e) => String(e.EnvironmentId), label: (e) => String(e.EnvironmentName) } },
              { id: "desc", label: "Description", optional: true },
            ] }],
            submit: async (v) => { await callAws(M, "CreateConfigurationTemplate", { ApplicationName: i.ApplicationName, TemplateName: v.name, EnvironmentId: v.env, ...(sv(v.desc) ? { Description: v.desc } : {}) }); return `Saved configuration ${v.name}.` },
          }}
          remove={{ run: (t) => callAws(M, "DeleteConfigurationTemplate", { ApplicationName: i.ApplicationName, TemplateName: t.name }) }}
        />
      ),
    },
    { id: "tags", label: "Tags", render: (i) => tags(i.ApplicationArn) },
  ],
  actions: [
    { id: "lifecycle", text: "Turn on version lifecycle (keep 200)", enabled: (s) => s.length === 1, run: (s) => callAws(M, "UpdateApplicationResourceLifecycle", { ApplicationName: s[0].ApplicationName, ResourceLifecycleConfig: { VersionLifecycleConfig: { MaxCountRule: { Enabled: true, MaxCount: 200, DeleteSourceFromS3: false } } } }), success: () => "Version lifecycle updated." },
  ],
  create: { label: "Create application", href: "/elasticbeanstalk/applications/create" },
  deleteAction: { operation: "DeleteApplication", input: (i) => ({ ApplicationName: i.ApplicationName, TerminateEnvByForce: true }), warning: "Deleting the application also terminates its environments." },
}

const platforms: ResourceDef = {
  ...base,
  path: "/elasticbeanstalk/platforms",
  title: "Platforms",
  singular: "platform",
  description: "Platform versions that Elastic Beanstalk supports in this Region.",
  operation: "ListPlatformVersions",
  items: (p) => (p.PlatformSummaryList as Item[]) ?? [],
  key: (i) => String(i.PlatformArn),
  noDetailPage: true,
  columns: [col("branch", "Platform branch", (i) => i.PlatformBranchName), col("version", "Version", (i) => i.PlatformVersion), col("os", "Operating system", (i) => `${i.OperatingSystemName ?? ""} ${i.OperatingSystemVersion ?? ""}`), stateCol("PlatformStatus"), col("lifecycle", "Lifecycle", (i) => i.PlatformLifecycleState ?? "Supported"), col("owner", "Owner", (i) => i.PlatformOwner)],
  details: [],
}

const creates: Record<string, FormSpec> = {
  applications: {
    title: "Create application",
    sections: [{ title: "Application information", fields: [{ id: "name", label: "Application name" }, { id: "desc", label: "Description", optional: true }, { id: "tags", label: "Tags", type: "tags" }] }],
    submit: async (v) => { await callAws(M, "CreateApplication", { ApplicationName: v.name, ...(sv(v.desc) ? { Description: v.desc } : {}), Tags: ((v.tags as { Key: string; Value?: string }[]) ?? []).filter((t) => t.Key).map((t) => ({ Key: t.Key, Value: t.Value ?? "" })) }); return `Application ${v.name} created.` },
  },
  environments: {
    title: "Create environment",
    sections: [
      { title: "Environment tier", fields: [{ id: "tier", label: "Environment tier", type: "select", default: "WebServer", options: [{ value: "WebServer", label: "Web server environment", description: "Run a website, web application, or web API that serves HTTP requests." }, { value: "Worker", label: "Worker environment", description: "Run a worker application that processes long-running workloads on demand or on a schedule." }] }] },
      { title: "Application information", fields: [{ id: "app", label: "Application name", type: "select", source: appSource }] },
      { title: "Environment information", fields: [
        { id: "name", label: "Environment name", constraint: "4 to 40 characters: letters, numbers, and hyphens." },
        { id: "cname", label: "Domain", optional: true, description: "Leave blank for an autogenerated value." },
        { id: "desc", label: "Environment description", optional: true },
      ] },
      { title: "Platform", fields: [{ id: "stack", label: "Platform", type: "select", source: stackSource }] },
      { title: "Application code", fields: [{ id: "version", label: "Existing version", type: "select", optional: true, source: (v) => (sv(v.app) ? { model: M, operation: "DescribeApplicationVersions", input: { ApplicationName: v.app }, items: (p) => (p.ApplicationVersions as Item[]) ?? [], value: (x) => String(x.VersionLabel), label: (x) => String(x.VersionLabel) } : undefined), description: "Leave empty to deploy the sample application." }] },
      { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
    ],
    valid: (v) => /^[A-Za-z0-9][A-Za-z0-9-]{2,38}[A-Za-z0-9]$/.test(String(v.name)),
    submit: async (v) => {
      await callAws(M, "CreateEnvironment", { ApplicationName: v.app, EnvironmentName: v.name, SolutionStackName: v.stack, Tier: v.tier === "Worker" ? { Name: "Worker", Type: "SQS/HTTP" } : { Name: "WebServer", Type: "Standard" }, ...(sv(v.cname) ? { CNAMEPrefix: v.cname } : {}), ...(sv(v.desc) ? { Description: v.desc } : {}), ...(sv(v.version) ? { VersionLabel: v.version } : {}), Tags: ((v.tags as { Key: string; Value?: string }[]) ?? []).filter((t) => t.Key).map((t) => ({ Key: t.Key, Value: t.Value ?? "" })) })
      return `Environment ${v.name} is launching.`
    },
  },
}

export const ebApp: ServiceApp = {
  id: "elasticbeanstalk",
  name: "Elastic Beanstalk",
  home: "/elasticbeanstalk",
  nav: [
    { type: "link", text: "Dashboard", href: "/elasticbeanstalk" },
    { type: "link", text: "Environments", href: "/elasticbeanstalk/environments" },
    { type: "link", text: "Applications", href: "/elasticbeanstalk/applications" },
    { type: "link", text: "Platforms", href: "/elasticbeanstalk/platforms" },
  ],
  defs: { environments, applications, platforms },
  creates,
  dashboard: () => <CountDashboard app={ebApp} title="AWS Elastic Beanstalk" description="Deploy and scale web applications without managing the infrastructure." sections={["environments", "applications"]} />,
}

export function ElasticBeanstalkApp({ path }: { path: string[] }) {
  return <ServiceRouter app={ebApp} path={path} />
}
