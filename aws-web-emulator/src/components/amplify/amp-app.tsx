"use client"

import { col, copyField, dateCol, dateField, MapTags, ob, ServiceRouter, Status, SubTable, sv, tagMap, textField, type FormSpec, type ServiceApp, type Values } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "amplify"
const base = { tagResource: false, model: M, linkColumn: 0 } as const
const tagsOf = (v: Values) => { const t = tagMap((v.tags as { Key: string; Value?: string }[]) ?? []); return Object.keys(t).length ? t : undefined }
const branchSource = (appId: string) => ({ model: M, operation: "ListBranches", input: { appId }, items: (p: Item) => (p.branches as Item[]) ?? [], value: (i: Item) => String(i.branchName), label: (i: Item) => String(i.branchName), description: (i: Item) => String(i.stage ?? "") })
const amplifyPolicy = (bucket: string) => JSON.stringify({ Version: "2012-10-17", Statement: [{ Sid: "AllowAmplifyToListPrefix", Effect: "Allow", Principal: { Service: "amplify.amazonaws.com" }, Action: ["s3:GetObject", "s3:ListBucket"], Resource: [`arn:aws:s3:::${bucket}`, `arn:aws:s3:::${bucket}/*`] }] })

const deployForm = (appId: string): FormSpec => ({
  title: "Deploy updates",
  description: "Deploy a ZIP of your built site from Amazon S3.",
  sections: [{ title: "Deployment", fields: [
    { id: "branch", label: "Branch", type: "select", source: branchSource(appId) },
    { id: "bucket", label: "S3 bucket", type: "select", source: { model: "s3", operation: "ListBuckets", items: (p) => (p.Buckets as Item[]) ?? [], value: (b) => String(b.Name), label: (b) => String(b.Name) } },
    { id: "key", label: "Object key", placeholder: "site.zip" },
    { id: "type", label: "Source type", type: "select", default: "ZIP", options: [{ value: "ZIP", label: "ZIP file" }, { value: "BUCKET_PREFIX", label: "Bucket prefix" }] },
    { id: "policy", label: "Grant Amplify access to the bucket", type: "toggle", default: true, placeholder: "Add a bucket policy that lets Amplify read the objects" },
  ] }],
  submit: async (v) => {
    if (v.policy) await callAws("s3", "PutBucketPolicy", { Bucket: v.bucket, Policy: amplifyPolicy(String(v.bucket)) })
    const r = await callAws<Item>(M, "StartDeployment", { appId, branchName: v.branch, sourceUrl: v.type === "ZIP" ? `s3://${v.bucket}/${v.key}` : `s3://${v.bucket}/${v.key ?? ""}`, sourceUrlType: v.type })
    return `Deployment ${ob(r.jobSummary).jobId} started.`
  },
})

const apps: ResourceDef = {
  ...base,
  path: "/amplify/apps",
  title: "All apps",
  singular: "app",
  description: "Amplify Hosting builds, deploys, and hosts web apps.",
  operation: "ListApps",
  items: (p) => (p.apps as Item[]) ?? [],
  key: (i) => String(i.appId),
  display: (i) => String(i.name),
  columns: [col("name", "Name", (i) => i.name), col("id", "App ID", (i) => i.appId), col("platform", "Platform", (i) => i.platform), col("domain", "Default domain", (i) => i.defaultDomain), col("repo", "Repository", (i) => i.repository || "Manual deployment"), dateCol("updated", "Last updated", "updateTime")],
  details: [
    textField("Name", (i) => i.name),
    copyField("App ID", (i) => i.appId),
    copyField("App ARN", (i) => i.appArn),
    textField("Platform", (i) => i.platform),
    copyField("Default domain", (i) => i.defaultDomain),
    textField("Repository", (i) => i.repository || "Manual deployment"),
    textField("Description", (i) => i.description),
    textField("Branch auto-build", (i) => (i.enableBranchAutoBuild ? "Enabled" : "Disabled")),
    textField("Service role", (i) => i.iamServiceRoleArn),
    dateField("Created", "createTime"),
  ],
  tabs: [
    {
      id: "branches",
      label: "Branches",
      render: (i) => (
        <SubTable
          title="Branches"
          model={M}
          operation="ListBranches"
          input={{ appId: i.appId }}
          items={(p) => (p.branches as Item[]) ?? []}
          trackBy={(b) => String(b.branchName)}
          columns={[
            { id: "name", header: "Branch", cell: (b) => dash(b.branchName) },
            { id: "stage", header: "Stage", cell: (b) => dash(b.stage) },
            { id: "url", header: "Domain", cell: (b) => (i.defaultDomain ? `https://${String(b.branchName).replace(/\//g, "-")}.${i.defaultDomain}` : "–") },
            { id: "framework", header: "Framework", cell: (b) => dash(b.framework) },
            { id: "job", header: "Last deployment", cell: (b) => dash(b.activeJobId) },
            { id: "updated", header: "Last updated", cell: (b) => consoleDate(sv(b.updateTime)) },
          ]}
          create={{
            title: "Create branch",
            sections: [{ title: "Branch", fields: [
              { id: "name", label: "Branch name" },
              { id: "stage", label: "Stage", type: "select", default: "PRODUCTION", options: ["PRODUCTION", "BETA", "DEVELOPMENT", "EXPERIMENTAL", "PULL_REQUEST"].map((s) => ({ value: s, label: s.charAt(0) + s.slice(1).toLowerCase().replace("_", " ") })) },
              { id: "framework", label: "Framework", optional: true, placeholder: "React" },
              { id: "description", label: "Description", optional: true },
            ] }],
            submit: async (v) => { await callAws(M, "CreateBranch", { appId: i.appId, branchName: v.name, stage: v.stage, ...(sv(v.framework) ? { framework: v.framework } : {}), ...(sv(v.description) ? { description: v.description } : {}) }); return `Branch ${v.name} created.` },
          }}
          actions={[
            { label: "Turn on performance mode", run: (b) => callAws(M, "UpdateBranch", { appId: i.appId, branchName: b.branchName, enablePerformanceMode: true }) },
          ]}
          remove={{ run: (b) => callAws(M, "DeleteBranch", { appId: i.appId, branchName: b.branchName }) }}
        />
      ),
    },
    {
      id: "deployments",
      label: "Deployments",
      render: (i) => (
        <SubTable
          title="Deployments"
          model={M}
          operation="ListBranches"
          input={{ appId: i.appId, view: "jobs" }}
          items={(p) => (p.branches as Item[]) ?? []}
          expand={async (branches) => (await Promise.all(branches.map(async (b) => (((await callAws<Item>(M, "ListJobs", { appId: i.appId, branchName: b.branchName })).jobSummaries as Item[]) ?? []).map((j) => ({ ...j, branch: b.branchName }))))).flat()}
          trackBy={(j) => String(j.jobArn)}
          columns={[
            { id: "branch", header: "Branch", cell: (j) => dash(j.branch) },
            { id: "id", header: "Deployment", cell: (j) => dash(j.jobId) },
            { id: "status", header: "Status", cell: (j) => <Status value={j.status} /> },
            { id: "source", header: "Source", cell: (j) => dash(j.sourceUrl ?? j.commitId) },
            { id: "start", header: "Started", cell: (j) => consoleDate(sv(j.startTime)) },
            { id: "end", header: "Ended", cell: (j) => consoleDate(sv(j.endTime)) },
          ]}
          create={deployForm(String(i.appId))}
          actions={[{ label: "Stop", enabled: (j) => ["PENDING", "PROVISIONING", "RUNNING"].includes(String(j.status)), run: (j) => callAws(M, "StopJob", { appId: i.appId, branchName: j.branch, jobId: j.jobId }) }]}
          remove={{ run: (j) => callAws(M, "DeleteJob", { appId: i.appId, branchName: j.branch, jobId: j.jobId }) }}
        />
      ),
    },
    {
      id: "domains",
      label: "Custom domains",
      render: (i) => (
        <SubTable
          title="Custom domains"
          model={M}
          operation="ListDomainAssociations"
          input={{ appId: i.appId }}
          items={(p) => (p.domainAssociations as Item[]) ?? []}
          trackBy={(d) => String(d.domainName)}
          columns={[
            { id: "domain", header: "Domain", cell: (d) => dash(d.domainName) },
            { id: "status", header: "Status", cell: (d) => <Status value={d.domainStatus} /> },
            { id: "subs", header: "Subdomains", cell: (d) => ((d.subDomains as Item[] | undefined) ?? []).map((s) => `${ob(s.subDomainSetting).prefix || "(root)"} → ${ob(s.subDomainSetting).branchName}`).join(", ") || "–" },
            { id: "verify", header: "Verification record", cell: (d) => dash(d.certificateVerificationDNSRecord) },
          ]}
          create={{
            title: "Add domain",
            sections: [{ title: "Domain", fields: [
              { id: "domain", label: "Domain", placeholder: "example.com" },
              { id: "branch", label: "Branch for the root domain", type: "select", source: branchSource(String(i.appId)) },
              { id: "www", label: "Redirect www to the root domain", type: "toggle", default: true },
            ] }],
            submit: async (v) => { await callAws(M, "CreateDomainAssociation", { appId: i.appId, domainName: v.domain, subDomainSettings: [{ prefix: "", branchName: v.branch }, ...(v.www ? [{ prefix: "www", branchName: v.branch }] : [])] }); return `Domain ${v.domain} added.` },
          }}
          remove={{ run: (d) => callAws(M, "DeleteDomainAssociation", { appId: i.appId, domainName: d.domainName }) }}
        />
      ),
    },
    {
      id: "env",
      label: "Environment variables",
      render: (i) => (
        <SubTable
          title="Environment variables"
          model={M}
          operation="GetApp"
          input={{ appId: i.appId }}
          items={(p) => Object.entries(ob(ob(p.app).environmentVariables)).map(([name, value]) => ({ name, value }))}
          trackBy={(e) => String(e.name)}
          columns={[{ id: "name", header: "Variable", cell: (e) => dash(e.name) }, { id: "value", header: "Value", cell: (e) => dash(e.value) }]}
          create={{
            title: "Add environment variable",
            sections: [{ title: "Variable", fields: [{ id: "name", label: "Variable" }, { id: "value", label: "Value" }] }],
            submit: async (v) => { const cur = ob(ob((await callAws<Item>(M, "GetApp", { appId: i.appId })).app).environmentVariables); await callAws(M, "UpdateApp", { appId: i.appId, environmentVariables: { ...cur, [String(v.name)]: v.value } }); return `Variable ${v.name} saved.` },
          }}
          remove={{ run: async (e) => { const cur = { ...ob(ob((await callAws<Item>(M, "GetApp", { appId: i.appId })).app).environmentVariables) }; delete cur[String(e.name)]; await callAws(M, "UpdateApp", { appId: i.appId, environmentVariables: cur }) } }}
        />
      ),
    },
    {
      id: "webhooks",
      label: "Webhooks",
      render: (i) => (
        <SubTable
          title="Incoming webhooks"
          model={M}
          operation="ListWebhooks"
          input={{ appId: i.appId }}
          items={(p) => (p.webhooks as Item[]) ?? []}
          trackBy={(w) => String(w.webhookId)}
          columns={[{ id: "branch", header: "Branch", cell: (w) => dash(w.branchName) }, { id: "desc", header: "Description", cell: (w) => dash(w.description) }, { id: "url", header: "Webhook URL", cell: (w) => <span style={{ wordBreak: "break-all" }}>{String(w.webhookUrl ?? "–")}</span> }]}
          create={{
            title: "Create webhook",
            sections: [{ title: "Webhook", fields: [{ id: "branch", label: "Branch to build", type: "select", source: branchSource(String(i.appId)) }, { id: "desc", label: "Webhook name", optional: true }] }],
            submit: async (v) => { await callAws(M, "CreateWebhook", { appId: i.appId, branchName: v.branch, ...(sv(v.desc) ? { description: v.desc } : {}) }); return "Webhook created." },
          }}
          remove={{ run: (w) => callAws(M, "DeleteWebhook", { webhookId: w.webhookId }) }}
        />
      ),
    },
    {
      id: "backend",
      label: "Backend environments",
      render: (i) => (
        <SubTable
          title="Backend environments"
          model={M}
          operation="ListBackendEnvironments"
          input={{ appId: i.appId }}
          items={(p) => (p.backendEnvironments as Item[]) ?? []}
          trackBy={(b) => String(b.environmentName)}
          columns={[{ id: "name", header: "Environment", cell: (b) => dash(b.environmentName) }, { id: "stack", header: "Stack name", cell: (b) => dash(b.stackName) }, { id: "bucket", header: "Deployment artifacts", cell: (b) => dash(b.deploymentArtifacts) }, { id: "created", header: "Created", cell: (b) => consoleDate(sv(b.createTime)) }]}
          create={{
            title: "Create backend environment",
            sections: [{ title: "Backend environment", fields: [{ id: "name", label: "Environment name", placeholder: "staging" }] }],
            submit: async (v) => { await callAws(M, "CreateBackendEnvironment", { appId: i.appId, environmentName: v.name }); return `Backend environment ${v.name} created.` },
          }}
          remove={{ run: (b) => callAws(M, "DeleteBackendEnvironment", { appId: i.appId, environmentName: b.environmentName }) }}
        />
      ),
    },
    { id: "tags", label: "Tags", render: (i) => <MapTags model={M} arn={String(i.appArn)} /> },
  ],
  actions: [
    { id: "autobuild-on", text: "Turn on branch auto-build", enabled: (s) => s.length === 1 && !s[0].enableBranchAutoBuild, run: (s) => callAws(M, "UpdateApp", { appId: s[0].appId, enableBranchAutoBuild: true }), success: () => "Branch auto-build turned on." },
    { id: "autobuild-off", text: "Turn off branch auto-build", enabled: (s) => s.length === 1 && Boolean(s[0].enableBranchAutoBuild), run: (s) => callAws(M, "UpdateApp", { appId: s[0].appId, enableBranchAutoBuild: false }), success: () => "Branch auto-build turned off." },
  ],
  create: { label: "Create new app", href: "/amplify/apps/create" },
  deleteAction: { operation: "DeleteApp", input: (i) => ({ appId: i.appId }) },
}

const createApp: FormSpec = {
  title: "Deploy an app without Git",
  description: "Create an app, then deploy a ZIP of your built site from Amazon S3 on the Deployments tab.",
  sections: [
    { title: "App settings", fields: [
      { id: "name", label: "App name" },
      { id: "branch", label: "Branch name", default: "staging" },
      { id: "platform", label: "Platform", type: "select", default: "WEB", options: [{ value: "WEB", label: "Static (WEB)" }, { value: "WEB_COMPUTE", label: "Server-side rendering (WEB_COMPUTE)" }] },
      { id: "description", label: "Description", optional: true },
    ] },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  submit: async (v) => {
    const r = await callAws<Item>(M, "CreateApp", { name: v.name, platform: v.platform, ...(sv(v.description) ? { description: v.description } : {}), tags: tagsOf(v) })
    const appId = ob(r.app).appId
    if (sv(v.branch)) await callAws(M, "CreateBranch", { appId, branchName: v.branch })
    return `App ${v.name} created.`
  },
}

export const ampApp: ServiceApp = {
  id: "amplify",
  name: "AWS Amplify",
  home: "/amplify/apps",
  nav: [{ type: "link", text: "All apps", href: "/amplify/apps" }, { type: "divider" }, { type: "link", text: "Documentation", href: "https://docs.amplify.aws", external: true }],
  defs: { apps },
  creates: { apps: createApp },
}

export function AmplifyApp({ path }: { path: string[] }) {
  return <ServiceRouter app={ampApp} path={path.length ? path : ["apps"]} />
}
