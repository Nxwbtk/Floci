"use client"

import FormField from "@cloudscape-design/components/form-field"
import Input from "@cloudscape-design/components/input"
import SpaceBetween from "@cloudscape-design/components/space-between"
import { useState } from "react"
import { EditModal } from "@/components/console/sections"
import { col, copyField, dateCol, dateField, ob, ServiceRouter, Status, SubTable, sv, TagsPanel, textField, type FormSpec, type ServiceApp } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { ec2Nav } from "@/components/ec2/ec2-app"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "autoscaling"
const azOptions = ["ap-southeast-7a", "ap-southeast-7b", "ap-southeast-7c"].map((z) => ({ value: z, label: z }))
const ltSource = { model: "ec2", operation: "DescribeLaunchTemplates", items: (p: Item) => (p.LaunchTemplates as Item[]) ?? [], value: (i: Item) => String(i.LaunchTemplateId), label: (i: Item) => String(i.LaunchTemplateName), description: (i: Item) => `${i.LaunchTemplateId} · latest version ${i.LatestVersionNumber}` }
const tgSource = { model: "elasticloadbalancingv2", operation: "DescribeTargetGroups", items: (p: Item) => (p.TargetGroups as Item[]) ?? [], value: (i: Item) => String(i.TargetGroupArn), label: (i: Item) => String(i.TargetGroupName) }
const lt = (i: Item) => { const l = ob(i.LaunchTemplate ?? ob(ob(i.MixedInstancesPolicy).LaunchTemplate).LaunchTemplateSpecification); return l.LaunchTemplateName ? `${l.LaunchTemplateName} | Version ${l.Version ?? "Default"}` : sv(i.LaunchConfigurationName) }

function CapacityModal({ item, close, refresh }: { item: Item; close: () => void; refresh: () => Promise<unknown> }) {
  const [v, setV] = useState({ desired: String(item.DesiredCapacity ?? 0), min: String(item.MinSize ?? 0), max: String(item.MaxSize ?? 0) })
  const bad = Number(v.min) > Number(v.desired) || Number(v.desired) > Number(v.max)
  return (
    <EditModal
      visible
      title="Group size"
      onDismiss={close}
      saveDisabled={bad}
      success={`Updated group size of ${item.AutoScalingGroupName}.`}
      onSave={async () => { await callAws(M, "UpdateAutoScalingGroup", { AutoScalingGroupName: item.AutoScalingGroupName, DesiredCapacity: Number(v.desired), MinSize: Number(v.min), MaxSize: Number(v.max) }); await refresh() }}
    >
      <SpaceBetween size="l">
        <FormField label="Desired capacity" errorText={bad ? "Desired capacity must be between the minimum and maximum capacity." : undefined}><Input type="number" value={v.desired} onChange={({ detail }) => setV({ ...v, desired: detail.value })} /></FormField>
        <FormField label="Min desired capacity"><Input type="number" value={v.min} onChange={({ detail }) => setV({ ...v, min: detail.value })} /></FormField>
        <FormField label="Max desired capacity"><Input type="number" value={v.max} onChange={({ detail }) => setV({ ...v, max: detail.value })} /></FormField>
      </SpaceBetween>
    </EditModal>
  )
}

const policyForm = (asg: string): FormSpec => ({
  title: "Create dynamic scaling policy",
  sections: [{ title: "Policy", fields: [
    { id: "type", label: "Policy type", type: "select", default: "TargetTrackingScaling", options: [{ value: "TargetTrackingScaling", label: "Target tracking scaling" }, { value: "SimpleScaling", label: "Simple scaling" }, { value: "StepScaling", label: "Step scaling" }] },
    { id: "name", label: "Scaling policy name", default: "Target Tracking Policy" },
    { id: "metric", label: "Metric type", type: "select", default: "ASGAverageCPUUtilization", show: (v) => v.type === "TargetTrackingScaling", options: [{ value: "ASGAverageCPUUtilization", label: "Average CPU utilization" }, { value: "ASGAverageNetworkIn", label: "Average network in (bytes)" }, { value: "ASGAverageNetworkOut", label: "Average network out (bytes)" }, { value: "ALBRequestCountPerTarget", label: "Application Load Balancer request count per target" }] },
    { id: "target", label: "Target value", type: "number", default: "50", show: (v) => v.type === "TargetTrackingScaling" },
    { id: "adjustment", label: "Take the action: add (or remove with a negative number) capacity units", type: "number", default: "1", show: (v) => v.type !== "TargetTrackingScaling" },
    { id: "warmup", label: "Instance warmup (seconds)", type: "number", default: "300" },
    { id: "disableScaleIn", label: "Disable scale in", type: "toggle", show: (v) => v.type === "TargetTrackingScaling" },
  ] }],
  submit: async (v) => {
    const base = { AutoScalingGroupName: asg, PolicyName: v.name, PolicyType: v.type }
    if (v.type === "TargetTrackingScaling")
      await callAws(M, "PutScalingPolicy", { ...base, EstimatedInstanceWarmup: Number(v.warmup), TargetTrackingConfiguration: { PredefinedMetricSpecification: { PredefinedMetricType: v.metric }, TargetValue: Number(v.target), DisableScaleIn: Boolean(v.disableScaleIn) } })
    else if (v.type === "SimpleScaling")
      await callAws(M, "PutScalingPolicy", { ...base, AdjustmentType: "ChangeInCapacity", ScalingAdjustment: Number(v.adjustment), Cooldown: Number(v.warmup) })
    else
      await callAws(M, "PutScalingPolicy", { ...base, AdjustmentType: "ChangeInCapacity", EstimatedInstanceWarmup: Number(v.warmup), StepAdjustments: [{ MetricIntervalLowerBound: 0, ScalingAdjustment: Number(v.adjustment) }] })
    return `Scaling policy ${v.name} created.`
  },
})

const scheduledForm = (asg: string): FormSpec => ({
  title: "Create scheduled action",
  sections: [{ title: "Scheduled action", fields: [
    { id: "name", label: "Name" },
    { id: "desired", label: "Desired capacity", type: "number", optional: true },
    { id: "min", label: "Min", type: "number", optional: true },
    { id: "max", label: "Max", type: "number", optional: true },
    { id: "recurrence", label: "Recurrence (cron)", optional: true, placeholder: "0 9 * * 1-5" },
    { id: "start", label: "Start time (UTC, ISO 8601)", optional: true, placeholder: "2026-12-31T09:00:00Z" },
  ] }],
  valid: (v) => Boolean(sv(v.desired) ?? sv(v.min) ?? sv(v.max)) && Boolean(sv(v.recurrence) ?? sv(v.start)),
  submit: async (v) => {
    await callAws(M, "PutScheduledUpdateGroupAction", { AutoScalingGroupName: asg, ScheduledActionName: v.name, ...(sv(v.desired) ? { DesiredCapacity: Number(v.desired) } : {}), ...(sv(v.min) ? { MinSize: Number(v.min) } : {}), ...(sv(v.max) ? { MaxSize: Number(v.max) } : {}), ...(sv(v.recurrence) ? { Recurrence: v.recurrence } : {}), ...(sv(v.start) ? { StartTime: v.start } : {}) })
    return `Scheduled action ${v.name} created.`
  },
})

const groups: ResourceDef = {
  tagResource: false,
  path: "/autoscaling/groups",
  title: "Auto Scaling groups",
  singular: "Auto Scaling group",
  description: "An Auto Scaling group is a collection of EC2 instances treated as a logical grouping for automatic scaling and management.",
  model: M,
  operation: "DescribeAutoScalingGroups",
  items: (p) => (p.AutoScalingGroups as Item[]) ?? [],
  key: (i) => String(i.AutoScalingGroupName),
  display: (i) => String(i.AutoScalingGroupName),
  linkColumn: 0,
  columns: [
    col("name", "Name", (i) => i.AutoScalingGroupName),
    col("lt", "Launch template/configuration", lt),
    col("instances", "Instances", (i) => ((i.Instances as unknown[] | undefined) ?? []).length),
    { id: "status", label: "Status", value: (i: Item) => (i.Status ? <Status value={i.Status} /> : "–") },
    col("desired", "Desired capacity", (i) => i.DesiredCapacity),
    col("min", "Min", (i) => i.MinSize),
    col("max", "Max", (i) => i.MaxSize),
    col("azs", "Availability Zones", (i) => ((i.AvailabilityZones as string[] | undefined) ?? []).join(", ")),
    dateCol("created", "Creation time", "CreatedTime"),
  ],
  details: [
    textField("Auto Scaling group name", (i) => i.AutoScalingGroupName),
    copyField("ARN", (i) => i.AutoScalingGroupARN),
    textField("Desired capacity", (i) => i.DesiredCapacity),
    textField("Minimum capacity", (i) => i.MinSize),
    textField("Maximum capacity", (i) => i.MaxSize),
    textField("Launch template", lt),
    textField("Availability Zones", (i) => i.AvailabilityZones),
    textField("Subnets", (i) => sv(i.VPCZoneIdentifier)?.split(",")),
    textField("Health check type", (i) => i.HealthCheckType),
    textField("Health check grace period", (i) => `${i.HealthCheckGracePeriod ?? 0} seconds`),
    textField("Default cooldown", (i) => `${i.DefaultCooldown ?? 300} seconds`),
    textField("Termination policies", (i) => i.TerminationPolicies),
    textField("Target groups", (i) => ((i.TargetGroupARNs as string[] | undefined) ?? []).map((a) => a.split("/")[1])),
    textField("Scale-in protection", (i) => (i.NewInstancesProtectedFromScaleIn ? "Enabled" : "Disabled")),
    textField("Suspended processes", (i) => ((i.SuspendedProcesses as Item[] | undefined) ?? []).map((p) => p.ProcessName)),
    copyField("Service-linked role", (i) => i.ServiceLinkedRoleARN),
    dateField("Date created", "CreatedTime"),
  ],
  tabs: [
    {
      id: "activity",
      label: "Activity",
      render: (i) => (
        <SubTable
          title="Activity history"
          model={M}
          operation="DescribeScalingActivities"
          input={{ AutoScalingGroupName: i.AutoScalingGroupName }}
          items={(p) => (p.Activities as Item[]) ?? []}
          trackBy={(a) => String(a.ActivityId)}
          columns={[
            { id: "status", header: "Status", cell: (a) => <Status value={a.StatusCode} /> },
            { id: "desc", header: "Description", cell: (a) => dash(a.Description) },
            { id: "cause", header: "Cause", cell: (a) => dash(a.Cause) },
            { id: "start", header: "Start time", cell: (a) => consoleDate(sv(a.StartTime)) },
            { id: "end", header: "End time", cell: (a) => consoleDate(sv(a.EndTime)) },
          ]}
        />
      ),
    },
    {
      id: "scaling",
      label: "Automatic scaling",
      render: (i) => (
        <SpaceBetween size="l">
          <SubTable
            title="Dynamic scaling policies"
            model={M}
            operation="DescribePolicies"
            input={{ AutoScalingGroupName: i.AutoScalingGroupName }}
            items={(p) => (p.ScalingPolicies as Item[]) ?? []}
            trackBy={(p) => String(p.PolicyARN)}
            columns={[
              { id: "name", header: "Name", cell: (p) => dash(p.PolicyName) },
              { id: "type", header: "Policy type", cell: (p) => dash(p.PolicyType) },
              { id: "enabled", header: "Enabled", cell: (p) => (p.Enabled === false ? "No" : "Yes") },
              { id: "detail", header: "Details", cell: (p) => { const t = ob(p.TargetTrackingConfiguration); return t.TargetValue !== undefined ? `${ob(t.PredefinedMetricSpecification).PredefinedMetricType ?? "Custom metric"} at ${t.TargetValue}` : `Adjust capacity by ${p.ScalingAdjustment ?? ((p.StepAdjustments as Item[] | undefined) ?? [])[0]?.ScalingAdjustment ?? "?"}` } },
            ]}
            create={policyForm(String(i.AutoScalingGroupName))}
            actions={[{ label: "Execute policy", enabled: (p) => p.PolicyType !== "TargetTrackingScaling", run: (p) => callAws(M, "ExecutePolicy", { AutoScalingGroupName: i.AutoScalingGroupName, PolicyName: p.PolicyName }) }]}
            remove={{ run: (p) => callAws(M, "DeletePolicy", { AutoScalingGroupName: i.AutoScalingGroupName, PolicyName: p.PolicyName }) }}
          />
          <SubTable
            title="Scheduled actions"
            model={M}
            operation="DescribeScheduledActions"
            input={{ AutoScalingGroupName: i.AutoScalingGroupName }}
            items={(p) => (p.ScheduledUpdateGroupActions as Item[]) ?? []}
            trackBy={(a) => String(a.ScheduledActionName)}
            columns={[
              { id: "name", header: "Name", cell: (a) => dash(a.ScheduledActionName) },
              { id: "desired", header: "Desired", cell: (a) => dash(a.DesiredCapacity) },
              { id: "min", header: "Min", cell: (a) => dash(a.MinSize) },
              { id: "max", header: "Max", cell: (a) => dash(a.MaxSize) },
              { id: "rec", header: "Recurrence", cell: (a) => dash(a.Recurrence) },
              { id: "start", header: "Start time", cell: (a) => consoleDate(sv(a.StartTime)) },
            ]}
            create={scheduledForm(String(i.AutoScalingGroupName))}
          />
        </SpaceBetween>
      ),
    },
    {
      id: "instances",
      label: "Instance management",
      render: (i) => (
        <SpaceBetween size="l">
          <SubTable
            title="Instances"
            model={M}
            operation="DescribeAutoScalingGroups"
            input={{ AutoScalingGroupNames: [i.AutoScalingGroupName] }}
            items={(p) => (((p.AutoScalingGroups as Item[]) ?? [])[0]?.Instances as Item[]) ?? []}
            trackBy={(x) => String(x.InstanceId)}
            columns={[
              { id: "id", header: "Instance ID", cell: (x) => dash(x.InstanceId) },
              { id: "life", header: "Lifecycle", cell: (x) => dash(x.LifecycleState) },
              { id: "type", header: "Instance type", cell: (x) => dash(x.InstanceType) },
              { id: "health", header: "Health status", cell: (x) => <Status value={x.HealthStatus} /> },
              { id: "az", header: "Availability Zone", cell: (x) => dash(x.AvailabilityZone) },
              { id: "protect", header: "Protected from scale in", cell: (x) => (x.ProtectedFromScaleIn ? "Yes" : "No") },
            ]}
            actions={[
              { label: "Set to Standby", enabled: (x) => x.LifecycleState === "InService", run: (x) => callAws(M, "EnterStandby", { AutoScalingGroupName: i.AutoScalingGroupName, InstanceIds: [x.InstanceId], ShouldDecrementDesiredCapacity: true }) },
              { label: "Set to InService", enabled: (x) => x.LifecycleState === "Standby", run: (x) => callAws(M, "ExitStandby", { AutoScalingGroupName: i.AutoScalingGroupName, InstanceIds: [x.InstanceId] }) },
              { label: "Detach", run: (x) => callAws(M, "DetachInstances", { AutoScalingGroupName: i.AutoScalingGroupName, InstanceIds: [x.InstanceId], ShouldDecrementDesiredCapacity: true }) },
            ]}
          />
          <SubTable
            title="Lifecycle hooks"
            model={M}
            operation="DescribeLifecycleHooks"
            input={{ AutoScalingGroupName: i.AutoScalingGroupName }}
            items={(p) => (p.LifecycleHooks as Item[]) ?? []}
            trackBy={(h) => String(h.LifecycleHookName)}
            columns={[
              { id: "name", header: "Name", cell: (h) => dash(h.LifecycleHookName) },
              { id: "transition", header: "Lifecycle transition", cell: (h) => dash(h.LifecycleTransition) },
              { id: "default", header: "Default result", cell: (h) => dash(h.DefaultResult) },
              { id: "timeout", header: "Heartbeat timeout", cell: (h) => `${h.HeartbeatTimeout ?? 3600} seconds` },
            ]}
            create={{
              title: "Create lifecycle hook",
              sections: [{ title: "Lifecycle hook", fields: [
                { id: "name", label: "Lifecycle hook name" },
                { id: "transition", label: "Lifecycle transition", type: "select", default: "autoscaling:EC2_INSTANCE_LAUNCHING", options: [{ value: "autoscaling:EC2_INSTANCE_LAUNCHING", label: "Instance launch" }, { value: "autoscaling:EC2_INSTANCE_TERMINATING", label: "Instance terminate" }] },
                { id: "timeout", label: "Heartbeat timeout (seconds)", type: "number", default: "3600" },
                { id: "result", label: "Default result", type: "select", default: "ABANDON", options: [{ value: "ABANDON", label: "ABANDON" }, { value: "CONTINUE", label: "CONTINUE" }] },
                { id: "metadata", label: "Notification metadata", optional: true },
              ] }],
              submit: async (v) => { await callAws(M, "PutLifecycleHook", { AutoScalingGroupName: i.AutoScalingGroupName, LifecycleHookName: v.name, LifecycleTransition: v.transition, HeartbeatTimeout: Number(v.timeout), DefaultResult: v.result, ...(sv(v.metadata) ? { NotificationMetadata: v.metadata } : {}) }); return `Lifecycle hook ${v.name} created.` },
            }}
            remove={{ run: (h) => callAws(M, "DeleteLifecycleHook", { AutoScalingGroupName: i.AutoScalingGroupName, LifecycleHookName: h.LifecycleHookName }) }}
          />
          <SubTable
            title="Warm pool"
            model={M}
            operation="DescribeWarmPool"
            input={{ AutoScalingGroupName: i.AutoScalingGroupName }}
            items={(p) => (p.WarmPoolConfiguration ? [ob(p.WarmPoolConfiguration)] : [])}
            trackBy={() => "warm-pool"}
            columns={[
              { id: "state", header: "Pool state", cell: (w) => dash(w.PoolState) },
              { id: "min", header: "Minimum warm pool size", cell: (w) => dash(w.MinSize ?? 0) },
              { id: "max", header: "Max prepared capacity", cell: (w) => dash(w.MaxGroupPreparedCapacity ?? "Equal to the group's maximum capacity") },
              { id: "reuse", header: "Reuse on scale in", cell: (w) => (ob(w.InstanceReusePolicy).ReuseOnScaleIn ? "Yes" : "No") },
              { id: "status", header: "Status", cell: (w) => <Status value={w.Status ?? "Active"} /> },
            ]}
            create={{
              title: "Create warm pool",
              sections: [{ title: "Warm pool", fields: [
                { id: "state", label: "Warmed instance state", type: "select", default: "Stopped", options: [{ value: "Stopped", label: "Stopped" }, { value: "Running", label: "Running" }, { value: "Hibernated", label: "Hibernated" }] },
                { id: "min", label: "Minimum warm pool size", type: "number", default: "0" },
                { id: "reuse", label: "Reuse on scale in", type: "toggle" },
              ] }],
              submit: async (v) => { await callAws(M, "PutWarmPool", { AutoScalingGroupName: i.AutoScalingGroupName, PoolState: v.state, MinSize: Number(v.min), InstanceReusePolicy: { ReuseOnScaleIn: Boolean(v.reuse) } }); return "Warm pool created." },
            }}
          />
        </SpaceBetween>
      ),
    },
    {
      id: "refresh",
      label: "Instance refresh",
      render: (i) => (
        <SubTable
          title="Instance refreshes"
          description="Replace the instances in the group, for example after you update the launch template."
          model={M}
          operation="DescribeInstanceRefreshes"
          input={{ AutoScalingGroupName: i.AutoScalingGroupName }}
          items={(p) => (p.InstanceRefreshes as Item[]) ?? []}
          trackBy={(r) => String(r.InstanceRefreshId)}
          columns={[
            { id: "id", header: "Instance refresh ID", cell: (r) => dash(r.InstanceRefreshId) },
            { id: "status", header: "Status", cell: (r) => <Status value={r.Status} /> },
            { id: "pct", header: "Percentage complete", cell: (r) => `${r.PercentageComplete ?? 0}%` },
            { id: "start", header: "Start time", cell: (r) => consoleDate(sv(r.StartTime)) },
            { id: "end", header: "End time", cell: (r) => consoleDate(sv(r.EndTime)) },
          ]}
          create={{
            title: "Start instance refresh",
            sections: [{ title: "Instance refresh settings", fields: [
              { id: "min", label: "Minimum healthy percentage", type: "number", default: "90" },
              { id: "warmup", label: "Instance warmup (seconds)", type: "number", optional: true },
              { id: "skip", label: "Skip matching", type: "toggle", placeholder: "Skip instances that already have the desired configuration" },
            ] }],
            submit: async (v) => { const r = await callAws<Item>(M, "StartInstanceRefresh", { AutoScalingGroupName: i.AutoScalingGroupName, Preferences: { MinHealthyPercentage: Number(v.min), SkipMatching: Boolean(v.skip), ...(sv(v.warmup) ? { InstanceWarmup: Number(v.warmup) } : {}) } }); return `Instance refresh ${r.InstanceRefreshId} started.` },
          }}
          actions={[
            { label: "Cancel instance refresh", enabled: (r) => r.Status === "InProgress" || r.Status === "Pending", run: () => callAws(M, "CancelInstanceRefresh", { AutoScalingGroupName: i.AutoScalingGroupName }) },
            { label: "Roll back", enabled: (r) => r.Status === "InProgress", run: () => callAws(M, "RollbackInstanceRefresh", { AutoScalingGroupName: i.AutoScalingGroupName }) },
          ]}
        />
      ),
    },
    {
      id: "tags",
      label: "Tags",
      render: (i) => (
        <TagsPanel
          id={`asg-${i.AutoScalingGroupName}`}
          load={async () => (((await callAws<Item>(M, "DescribeTags", { Filters: [{ Name: "auto-scaling-group", Values: [i.AutoScalingGroupName] }] })).Tags as { Key: string; Value: string }[]) ?? [])}
          save={async (add, remove) => {
            const ref = { ResourceId: i.AutoScalingGroupName, ResourceType: "auto-scaling-group" }
            if (remove.length) await callAws(M, "DeleteTags", { Tags: remove.map((Key) => ({ ...ref, Key })) })
            if (add.length) await callAws(M, "CreateOrUpdateTags", { Tags: add.map((t) => ({ ...ref, Key: t.Key, Value: t.Value ?? "", PropagateAtLaunch: true })) })
          }}
        />
      ),
    },
  ],
  actions: [
    { id: "capacity", text: "Edit group size", enabled: (s) => s.length === 1, modal: ({ items, close, ctx }) => <CapacityModal item={items[0]} close={close} refresh={ctx.refresh} /> },
    { id: "suspend", text: "Suspend all processes", enabled: (s) => s.length === 1 && !((s[0].SuspendedProcesses as unknown[] | undefined) ?? []).length, run: (s) => callAws(M, "SuspendProcesses", { AutoScalingGroupName: s[0].AutoScalingGroupName }), success: () => "Processes suspended." },
    { id: "resume", text: "Resume all processes", enabled: (s) => s.length === 1 && ((s[0].SuspendedProcesses as unknown[] | undefined) ?? []).length > 0, run: (s) => callAws(M, "ResumeProcesses", { AutoScalingGroupName: s[0].AutoScalingGroupName }), success: () => "Processes resumed." },
  ],
  create: { label: "Create Auto Scaling group", href: "/autoscaling/groups/create" },
  deleteAction: { operation: "DeleteAutoScalingGroup", input: (i) => ({ AutoScalingGroupName: i.AutoScalingGroupName, ForceDelete: true }), warning: "Deleting the group also terminates its instances." },
}

const createGroup: FormSpec = {
  title: "Create Auto Scaling group",
  sections: [
    { title: "Choose launch template", fields: [
      { id: "name", label: "Auto Scaling group name", constraint: "Must be unique to this account in the current Region and no more than 255 characters." },
      { id: "lt", label: "Launch template", type: "select", source: ltSource, description: "Create a launch template on the Launch Templates page first." },
      { id: "version", label: "Version", type: "select", default: "$Default", options: [{ value: "$Default", label: "Default" }, { value: "$Latest", label: "Latest" }] },
    ] },
    { title: "Network", fields: [{ id: "azs", label: "Availability Zones", type: "multiselect", options: azOptions, default: ["ap-southeast-7a"] }] },
    { title: "Load balancing and health checks", fields: [
      { id: "tgs", label: "Existing load balancer target groups", type: "multiselect", optional: true, source: tgSource },
      { id: "elbHealth", label: "Turn on Elastic Load Balancing health checks", type: "toggle" },
      { id: "grace", label: "Health check grace period (seconds)", type: "number", default: "300" },
    ] },
    { title: "Group size", fields: [
      { id: "desired", label: "Desired capacity", type: "number", default: "1" },
      { id: "min", label: "Min desired capacity", type: "number", default: "1" },
      { id: "max", label: "Max desired capacity", type: "number", default: "1" },
    ] },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  valid: (v) => Number(v.min) <= Number(v.desired) && Number(v.desired) <= Number(v.max),
  submit: async (v) => {
    await callAws(M, "CreateAutoScalingGroup", {
      AutoScalingGroupName: v.name,
      LaunchTemplate: { LaunchTemplateId: v.lt, Version: v.version },
      AvailabilityZones: v.azs,
      MinSize: Number(v.min),
      MaxSize: Number(v.max),
      DesiredCapacity: Number(v.desired),
      HealthCheckType: v.elbHealth ? "ELB" : "EC2",
      HealthCheckGracePeriod: Number(v.grace),
      ...(((v.tgs as string[]) ?? []).length ? { TargetGroupARNs: v.tgs } : {}),
      Tags: ((v.tags as { Key: string; Value?: string }[]) ?? []).filter((t) => t.Key).map((t) => ({ Key: t.Key, Value: t.Value ?? "", PropagateAtLaunch: true })),
    })
    return `Auto Scaling group ${v.name} created.`
  },
  after: (v) => `/autoscaling/groups/${encodeURIComponent(String(v.name))}`,
}

export const asgApp: ServiceApp = {
  id: "autoscaling",
  name: "EC2",
  home: "/ec2",
  nav: ec2Nav,
  activeHref: () => "/autoscaling",
  defs: { groups },
  creates: { groups: createGroup },
}

export function AutoScalingApp({ path }: { path: string[] }) {
  return <ServiceRouter app={asgApp} path={path.length ? path : ["groups"]} />
}
