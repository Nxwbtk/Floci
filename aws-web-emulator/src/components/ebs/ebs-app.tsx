"use client"

import { col, copyField, CountDashboard, dateCol, dateField, MapTags, ob, ServiceRouter, stateCol, stateField, SubTable, sv, tagList, tagMap, TagsPanel, textField, type FormSpec, type ServiceApp, type Values } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { DirectApisPage } from "@/components/ebs/direct-apis"

const DLM = "dlm"
const RBIN = "rbin"
const tagsOf = (v: Values) => { const t = tagMap((v.tags as { Key: string; Value?: string }[]) ?? []); return Object.keys(t).length ? t : undefined }
const policyType: Record<string, string> = { EBS_SNAPSHOT_MANAGEMENT: "EBS snapshot policy", IMAGE_MANAGEMENT: "EBS-backed AMI policy", EVENT_BASED_POLICY: "Cross-account copy event policy" }
const schedules = (i: Item) => ((ob(i.PolicyDetails).Schedules as Item[] | undefined) ?? [])
const scheduleText = (s: Item) => { const c = ob(s.CreateRule); return c.CronExpression ? String(c.CronExpression) : `Every ${c.Interval ?? "?"} ${String(c.IntervalUnit ?? "").toLowerCase()}${(c.Times as string[] | undefined)?.length ? ` at ${(c.Times as string[]).join(", ")} UTC` : ""}` }

const policies: ResourceDef = {
  tagResource: false,
  path: "/ebs/lifecycle-policies",
  title: "Lifecycle policies",
  singular: "lifecycle policy",
  description: "Amazon Data Lifecycle Manager automates the creation, retention, and deletion of EBS snapshots and EBS-backed AMIs.",
  model: DLM,
  operation: "GetLifecyclePolicies",
  items: (p) => (p.Policies as Item[]) ?? [],
  expand: async (i) => ({ ...i, ...ob((await callAws<Item>(DLM, "GetLifecyclePolicy", { PolicyId: i.PolicyId })).Policy) }),
  key: (i) => String(i.PolicyId),
  display: (i) => String(i.PolicyId),
  linkColumn: 0,
  columns: [col("id", "Policy ID", (i) => i.PolicyId), col("type", "Policy type", (i) => policyType[String(i.PolicyType)] ?? i.PolicyType), col("desc", "Description", (i) => i.Description), stateCol("State", "State"), col("default", "Default policy", (i) => (i.DefaultPolicy ? "Yes" : "No")), dateCol("modified", "Last modified", "DateModified")],
  details: [
    copyField("Policy ID", (i) => i.PolicyId),
    copyField("Policy ARN", (i) => i.PolicyArn),
    textField("Policy type", (i) => policyType[String(ob(i.PolicyDetails).PolicyType ?? i.PolicyType)] ?? i.PolicyType),
    textField("Description", (i) => i.Description),
    stateField("Policy state", "State"),
    textField("Status message", (i) => i.StatusMessage),
    copyField("IAM role", (i) => i.ExecutionRoleArn),
    textField("Target resource types", (i) => ob(i.PolicyDetails).ResourceTypes),
    textField("Target resource tags", (i) => ((ob(i.PolicyDetails).TargetTags as Item[] | undefined) ?? []).map((t) => `${t.Key}=${t.Value}`)),
    dateField("Date created", "DateCreated"),
    dateField("Last modified", "DateModified"),
  ],
  tabs: [
    {
      id: "schedules",
      label: "Schedules",
      render: (i) => (
        <SubTable
          title="Schedules"
          model={DLM}
          operation="GetLifecyclePolicy"
          input={{ PolicyId: i.PolicyId }}
          items={(p) => schedules(ob(p.Policy))}
          trackBy={(s) => String(s.Name)}
          columns={[
            { id: "name", header: "Schedule name", cell: (s) => dash(s.Name) },
            { id: "freq", header: "Frequency", cell: (s) => scheduleText(s) },
            { id: "retain", header: "Retention", cell: (s) => { const r = ob(s.RetainRule); return r.Count ? `${r.Count} snapshots` : r.Interval ? `${r.Interval} ${String(r.IntervalUnit).toLowerCase()}` : "–" } },
            { id: "copy", header: "Copy tags", cell: (s) => (s.CopyTags ? "Yes" : "No") },
            { id: "fsr", header: "Fast snapshot restore", cell: (s) => (s.FastRestoreRule ? "Enabled" : "Disabled") },
          ]}
        />
      ),
    },
    { id: "tags", label: "Tags", render: (i) => <MapTags model={DLM} arn={String(i.PolicyArn)} arnKey="ResourceArn" tagsKey="Tags" keysKey="TagKeys" /> },
  ],
  actions: [
    { id: "enable", text: "Enable policy", enabled: (s) => s.length === 1 && s[0].State === "DISABLED", run: (s) => callAws(DLM, "UpdateLifecyclePolicy", { PolicyId: s[0].PolicyId, State: "ENABLED" }), success: () => "Policy enabled." },
    { id: "disable", text: "Disable policy", enabled: (s) => s.length === 1 && s[0].State === "ENABLED", run: (s) => callAws(DLM, "UpdateLifecyclePolicy", { PolicyId: s[0].PolicyId, State: "DISABLED" }), success: () => "Policy disabled." },
  ],
  create: { label: "Create lifecycle policy", href: "/ebs/lifecycle-policies/create" },
  deleteAction: { operation: "DeleteLifecyclePolicy", input: (i) => ({ PolicyId: i.PolicyId }) },
}

const createPolicy: FormSpec = {
  title: "Create lifecycle policy",
  description: "Create an EBS snapshot policy or an EBS-backed AMI policy.",
  sections: [
    { title: "Policy type", fields: [{ id: "type", label: "Policy type", type: "select", default: "EBS_SNAPSHOT_MANAGEMENT", options: [{ value: "EBS_SNAPSHOT_MANAGEMENT", label: "EBS snapshot policy", description: "Automate the creation, retention, and deletion of EBS snapshots." }, { value: "IMAGE_MANAGEMENT", label: "EBS-backed AMI policy", description: "Automate the creation, retention, and deregistration of EBS-backed AMIs." }] }] },
    { title: "Specify settings", fields: [
      { id: "resource", label: "Target resource types", type: "select", default: "VOLUME", options: [{ value: "VOLUME", label: "Volume" }, { value: "INSTANCE", label: "Instance" }], show: (v) => v.type === "EBS_SNAPSHOT_MANAGEMENT" },
      { id: "tagKey", label: "Target resource tag key", placeholder: "backup" },
      { id: "tagValue", label: "Target resource tag value", placeholder: "true" },
      { id: "description", label: "Description" },
      { id: "role", label: "IAM role", type: "select", source: { model: "iam", operation: "ListRoles", items: (p) => (p.Roles as Item[]) ?? [], value: (i) => String(i.Arn), label: (i) => String(i.RoleName) }, description: "Choose AWSDataLifecycleManagerDefaultRole or a role that DLM can assume." },
      { id: "state", label: "Policy status", type: "select", default: "ENABLED", options: [{ value: "ENABLED", label: "Enabled" }, { value: "DISABLED", label: "Disabled" }] },
    ] },
    { title: "Schedule 1", fields: [
      { id: "name", label: "Schedule name", default: "Schedule 1" },
      { id: "interval", label: "Frequency", type: "select", default: "24", options: [{ value: "1", label: "Every hour" }, { value: "2", label: "Every 2 hours" }, { value: "12", label: "Every 12 hours" }, { value: "24", label: "Daily" }] },
      { id: "time", label: "Starting at (UTC)", default: "09:00", placeholder: "09:00" },
      { id: "count", label: "Retain (count)", type: "number", default: "7" },
      { id: "copyTags", label: "Copy tags from source", type: "toggle", default: true },
    ] },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  valid: (v) => /^\d{2}:\d{2}$/.test(String(v.time)),
  submit: async (v) => {
    const r = await callAws<Item>(DLM, "CreateLifecyclePolicy", {
      ExecutionRoleArn: v.role,
      Description: v.description,
      State: v.state,
      Tags: tagsOf(v),
      PolicyDetails: {
        PolicyType: v.type,
        ResourceTypes: [v.type === "IMAGE_MANAGEMENT" ? "INSTANCE" : v.resource],
        TargetTags: [{ Key: v.tagKey, Value: v.tagValue }],
        Schedules: [{ Name: v.name, CopyTags: Boolean(v.copyTags), CreateRule: { Interval: Number(v.interval), IntervalUnit: "HOURS", Times: [v.time] }, RetainRule: { Count: Number(v.count) } }],
      },
    })
    return `Lifecycle policy ${r.PolicyId} created.`
  },
}

const ruleDef = (type: "EBS_SNAPSHOT" | "EC2_IMAGE"): ResourceDef => ({
  tagResource: false,
  path: `/ebs/${type === "EBS_SNAPSHOT" ? "snapshot-rules" : "ami-rules"}`,
  title: type === "EBS_SNAPSHOT" ? "Retention rules: snapshots" : "Retention rules: AMIs",
  singular: "retention rule",
  description: "Retention rules keep deleted resources in the Recycle Bin for a set period so that you can recover them.",
  model: RBIN,
  operation: "ListRules",
  input: { ResourceType: type },
  items: (p) => (p.Rules as Item[]) ?? [],
  expand: async (i) => ({ ...i, ...(await callAws<Item>(RBIN, "GetRule", { Identifier: i.Identifier })) }),
  key: (i) => String(i.Identifier),
  display: (i) => String(i.Description || i.Identifier),
  linkColumn: 0,
  columns: [col("id", "Rule ID", (i) => i.Identifier), col("desc", "Description", (i) => i.Description), col("period", "Retention period", (i) => `${ob(i.RetentionPeriod).RetentionPeriodValue} ${String(ob(i.RetentionPeriod).RetentionPeriodUnit ?? "").toLowerCase()}`), col("scope", "Rule type", (i) => (((i.ResourceTags as unknown[] | undefined) ?? []).length ? "Tag-level" : "Region-level")), stateCol("Status"), col("lock", "Lock state", (i) => i.LockState ?? "Unlocked")],
  details: [
    copyField("Rule ID", (i) => i.Identifier),
    copyField("Rule ARN", (i) => i.RuleArn),
    textField("Description", (i) => i.Description),
    textField("Resource type", (i) => (i.ResourceType === "EC2_IMAGE" ? "Amazon Machine Images" : "EBS snapshots")),
    textField("Retention period", (i) => `${ob(i.RetentionPeriod).RetentionPeriodValue} ${String(ob(i.RetentionPeriod).RetentionPeriodUnit ?? "").toLowerCase()}`),
    textField("Resource tags", (i) => ((i.ResourceTags as Item[] | undefined) ?? []).map((t) => `${t.ResourceTagKey}=${t.ResourceTagValue ?? ""}`)),
    stateField("Status", "Status"),
    textField("Lock state", (i) => i.LockState ?? "Unlocked"),
    dateField("Lock end time", "LockEndTime"),
  ],
  tabs: [{ id: "tags", label: "Tags", render: (i) => (
    <TagsPanel
      id={String(i.RuleArn)}
      load={async () => ((await callAws<{ Tags?: { Key: string; Value: string }[] }>(RBIN, "ListTagsForResource", { ResourceArn: i.RuleArn })).Tags ?? [])}
      save={async (add, remove) => { if (remove.length) await callAws(RBIN, "UntagResource", { ResourceArn: i.RuleArn, TagKeys: remove }); if (add.length) await callAws(RBIN, "TagResource", { ResourceArn: i.RuleArn, Tags: tagList(add) }) }}
    />
  ) }],
  actions: [
    { id: "lock", text: "Lock rule (7 days)", enabled: (s) => s.length === 1 && s[0].LockState !== "locked", run: (s) => callAws(RBIN, "LockRule", { Identifier: s[0].Identifier, LockConfiguration: { UnlockDelay: { UnlockDelayValue: 7, UnlockDelayUnit: "DAYS" } } }), success: () => "Rule locked." },
    { id: "unlock", text: "Unlock rule", enabled: (s) => s.length === 1 && s[0].LockState === "locked", run: (s) => callAws(RBIN, "UnlockRule", { Identifier: s[0].Identifier }), success: () => "Unlock delay started." },
  ],
  create: { label: "Create retention rule", href: `/ebs/${type === "EBS_SNAPSHOT" ? "snapshot-rules" : "ami-rules"}/create` },
  deleteAction: { operation: "DeleteRule", input: (i) => ({ Identifier: i.Identifier }), warning: "You can't delete a locked rule." },
})

const createRule = (type: "EBS_SNAPSHOT" | "EC2_IMAGE"): FormSpec => ({
  title: "Create retention rule",
  sections: [
    { title: "Rule details", fields: [{ id: "description", label: "Retention rule description", optional: true }] },
    { title: "Rule settings", fields: [
      { id: "scope", label: "Retention settings", type: "select", default: "region", options: [{ value: "region", label: "Apply to all resources", description: "Retain all deleted resources of this type in the Region." }, { value: "tag", label: "Apply to resources with tags" }] },
      { id: "tagKey", label: "Resource tag key", show: (v) => v.scope === "tag" },
      { id: "tagValue", label: "Resource tag value", optional: true, show: (v) => v.scope === "tag" },
      { id: "days", label: "Retention period (days)", type: "number", default: "7", constraint: "1 to 365 days." },
    ] },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  submit: async (v) => {
    await callAws(RBIN, "CreateRule", {
      ResourceType: type,
      Description: sv(v.description),
      RetentionPeriod: { RetentionPeriodValue: Number(v.days), RetentionPeriodUnit: "DAYS" },
      ...(v.scope === "tag" ? { ResourceTags: [{ ResourceTagKey: v.tagKey, ...(sv(v.tagValue) ? { ResourceTagValue: v.tagValue } : {}) }] } : {}),
      Tags: tagList((v.tags as { Key: string; Value?: string }[]) ?? []),
    })
    return "Retention rule created."
  },
})

const binSnapshots: ResourceDef = {
  tagResource: false,
  path: "/ebs/recycle-bin-snapshots",
  title: "Resources: snapshots",
  singular: "snapshot",
  description: "EBS snapshots in the Recycle Bin. Recover a snapshot before its retention period ends.",
  model: "ec2",
  operation: "ListSnapshotsInRecycleBin",
  items: (p) => (p.Snapshots as Item[]) ?? [],
  key: (i) => String(i.SnapshotId),
  noDetailPage: true,
  linkColumn: 0,
  columns: [col("id", "Snapshot ID", (i) => i.SnapshotId), col("volume", "Volume ID", (i) => i.VolumeId), col("desc", "Description", (i) => i.Description), dateCol("bin", "Date sent to Recycle Bin", "RecycleBinEnterTime"), dateCol("exit", "Retention ends", "RecycleBinExitTime")],
  details: [],
  actions: [{ id: "recover", text: "Recover", enabled: (s) => s.length > 0, run: async (s) => { for (const x of s) await callAws("ec2", "RestoreSnapshotFromRecycleBin", { SnapshotId: x.SnapshotId }) }, success: () => "Snapshots recovered." }],
}

const binAmis: ResourceDef = { ...binSnapshots, path: "/ebs/recycle-bin-amis", title: "Resources: AMIs", singular: "AMI", description: "AMIs in the Recycle Bin.", operation: "ListImagesInRecycleBin", items: (p) => (p.Images as Item[]) ?? [], key: (i) => String(i.ImageId), columns: [col("id", "AMI ID", (i) => i.ImageId), col("name", "Name", (i) => i.Name)], actions: [] }

export const ebsApp: ServiceApp = {
  id: "ebs",
  name: "Elastic Block Store",
  home: "/ebs",
  nav: [
    { type: "link", text: "Dashboard", href: "/ebs" },
    { type: "section", text: "Elastic Block Store", items: [
      { type: "link", text: "Volumes", href: "/ec2/volumes" },
      { type: "link", text: "Snapshots", href: "/ec2/snapshots" },
      { type: "link", text: "Lifecycle Manager", href: "/ebs/lifecycle-policies" },
      { type: "link", text: "EBS direct APIs", href: "/ebs/direct-apis" },
    ] },
    { type: "section", text: "Recycle Bin", items: [
      { type: "link", text: "Retention rules: snapshots", href: "/ebs/snapshot-rules" },
      { type: "link", text: "Retention rules: AMIs", href: "/ebs/ami-rules" },
      { type: "link", text: "Resources: snapshots", href: "/ebs/recycle-bin-snapshots" },
      { type: "link", text: "Resources: AMIs", href: "/ebs/recycle-bin-amis" },
    ] },
  ],
  defs: { "lifecycle-policies": policies, "snapshot-rules": ruleDef("EBS_SNAPSHOT"), "ami-rules": ruleDef("EC2_IMAGE"), "recycle-bin-snapshots": binSnapshots, "recycle-bin-amis": binAmis },
  pages: { "direct-apis": () => <DirectApisPage app={ebsApp} /> },
  creates: { "lifecycle-policies": createPolicy, "snapshot-rules": createRule("EBS_SNAPSHOT"), "ami-rules": createRule("EC2_IMAGE") },
  dashboard: () => <CountDashboard app={ebsApp} title="Amazon Elastic Block Store" description="Easy to use, high performance block storage for Amazon EC2. Manage volumes and snapshots in the EC2 console, and automate backups with Data Lifecycle Manager and Recycle Bin." sections={["lifecycle-policies", "snapshot-rules", "ami-rules", "recycle-bin-snapshots"]} />,
}

export function EbsApp({ path }: { path: string[] }) {
  return <ServiceRouter app={ebsApp} path={path} />
}
