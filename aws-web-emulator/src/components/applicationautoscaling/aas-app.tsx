"use client"

import Box from "@cloudscape-design/components/box"
import Container from "@cloudscape-design/components/container"
import ContentLayout from "@cloudscape-design/components/content-layout"
import FormField from "@cloudscape-design/components/form-field"
import Header from "@cloudscape-design/components/header"
import KeyValuePairs from "@cloudscape-design/components/key-value-pairs"
import Select from "@cloudscape-design/components/select"
import SpaceBetween from "@cloudscape-design/components/space-between"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { col, dateCol, LinkTo, ob, ServiceLayout, ServiceRouter, Status, stateCol, stateField, SubTable, sv, textField, type FormSpec, type ServiceApp } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "applicationautoscaling"
const PLANS = "autoscalingplans"
const dimensions: Record<string, string[]> = {
  dynamodb: ["dynamodb:table:ReadCapacityUnits", "dynamodb:table:WriteCapacityUnits", "dynamodb:index:ReadCapacityUnits", "dynamodb:index:WriteCapacityUnits"],
  ecs: ["ecs:service:DesiredCount"],
  ec2: ["ec2:spot-fleet-request:TargetCapacity"],
  lambda: ["lambda:function:ProvisionedConcurrency"],
  rds: ["rds:cluster:ReadReplicaCount"],
  appstream: ["appstream:fleet:DesiredCapacity"],
  cassandra: ["cassandra:table:ReadCapacityUnits", "cassandra:table:WriteCapacityUnits"],
  comprehend: ["comprehend:document-classifier-endpoint:DesiredInferenceUnits", "comprehend:entity-recognizer-endpoint:DesiredInferenceUnits"],
  "custom-resource": ["custom-resource:ResourceType:Property"],
  elasticache: ["elasticache:replication-group:NodeGroups", "elasticache:replication-group:Replicas", "elasticache:cache-cluster:Nodes"],
  elasticmapreduce: ["elasticmapreduce:instancegroup:InstanceCount"],
  kafka: ["kafka:broker-storage:VolumeSize"],
  neptune: ["neptune:cluster:ReadReplicaCount"],
  sagemaker: ["sagemaker:variant:DesiredInstanceCount", "sagemaker:variant:DesiredProvisionedConcurrency", "sagemaker:inference-component:DesiredCopyCount"],
  workspaces: ["workspaces:workspacespool:DesiredUserSessions"],
}
const namespaceLabel: Record<string, string> = { dynamodb: "Amazon DynamoDB", ecs: "Amazon ECS", ec2: "Amazon EC2 Spot Fleet", lambda: "AWS Lambda", rds: "Amazon Aurora", appstream: "Amazon AppStream 2.0", cassandra: "Amazon Keyspaces", comprehend: "Amazon Comprehend", "custom-resource": "Custom resources", elasticache: "Amazon ElastiCache", elasticmapreduce: "Amazon EMR", kafka: "Amazon MSK", neptune: "Amazon Neptune", sagemaker: "Amazon SageMaker AI", workspaces: "Amazon WorkSpaces" }
const placeholder: Record<string, string> = { dynamodb: "table/my-table", ecs: "service/my-cluster/my-service", lambda: "function:my-function:prod", rds: "cluster:my-aurora-cluster", ec2: "spot-fleet-request/sfr-0123", elasticache: "replication-group/my-group" }
const predefined: Record<string, string> = {
  dynamodb: "DynamoDBReadCapacityUtilization",
  ecs: "ECSServiceAverageCPUUtilization",
  lambda: "LambdaProvisionedConcurrencyUtilization",
  rds: "RDSReaderAverageCPUUtilization",
  ec2: "EC2SpotFleetRequestAverageCPUUtilization",
  elasticache: "ElastiCachePrimaryEngineCPUUtilization",
  sagemaker: "SageMakerVariantInvocationsPerInstance",
  appstream: "AppStreamAverageCapacityUtilization",
  cassandra: "CassandraReadCapacityUtilization",
  comprehend: "ComprehendInferenceUtilization",
  kafka: "KafkaBrokerStorageUtilization",
  neptune: "NeptuneReaderAverageCPUUtilization",
  elasticmapreduce: "EMRInstanceGroupInstanceCount",
  workspaces: "WorkSpacesAverageUserSessionsCapacityUtilization",
}
const targetHref = (t: Item) => `/applicationautoscaling/target/${encodeURIComponent(JSON.stringify([t.ServiceNamespace, t.ResourceId, t.ScalableDimension]))}`

const registerForm = (ns: string): FormSpec => ({
  title: "Register scalable target",
  sections: [{ title: "Scalable target", fields: [
    { id: "resource", label: "Resource ID", placeholder: placeholder[ns] ?? "resource-id", description: "The identifier of the resource, in the format that the service uses." },
    { id: "dimension", label: "Scalable dimension", type: "select", default: dimensions[ns]?.[0], options: (dimensions[ns] ?? []).map((d) => ({ value: d, label: d })) },
    { id: "min", label: "Minimum capacity", type: "number", default: "1" },
    { id: "max", label: "Maximum capacity", type: "number", default: "10" },
  ] }],
  valid: (v) => Number(v.min) <= Number(v.max),
  submit: async (v) => {
    await callAws(M, "RegisterScalableTarget", { ServiceNamespace: ns, ResourceId: v.resource, ScalableDimension: v.dimension, MinCapacity: Number(v.min), MaxCapacity: Number(v.max) })
    return `Registered ${v.resource}.`
  },
})

function TargetsPage({ app }: { app: ServiceApp }) {
  const router = useRouter()
  const pathname = usePathname()
  const ns = useSearchParams().get("namespace") ?? "dynamodb"
  return (
    <ServiceLayout app={app} breadcrumbs={[{ text: "Scalable targets", href: "/applicationautoscaling/scalable-targets" }]}>
      <ContentLayout header={<Header variant="h1" description="Application Auto Scaling scales resources for AWS services beyond Amazon EC2. Register a scalable target, then add scaling policies or scheduled actions.">Scalable targets</Header>}>
        <SpaceBetween size="l">
          <Container>
            <FormField label="Service namespace">
              <Select
                expandToViewport
                selectedOption={{ value: ns, label: namespaceLabel[ns] ?? ns, description: ns }}
                options={Object.keys(dimensions).map((n) => ({ value: n, label: namespaceLabel[n] ?? n, description: n }))}
                onChange={({ detail }) => router.replace(`${pathname}?namespace=${detail.selectedOption.value}`)}
              />
            </FormField>
          </Container>
          <SubTable
            key={ns}
            title={`${namespaceLabel[ns] ?? ns} scalable targets`}
            model={M}
            operation="DescribeScalableTargets"
            input={{ ServiceNamespace: ns }}
            items={(p) => (p.ScalableTargets as Item[]) ?? []}
            trackBy={(t) => `${t.ResourceId}|${t.ScalableDimension}`}
            columns={[
              { id: "resource", header: "Resource ID", cell: (t) => <LinkTo href={targetHref(t)}>{String(t.ResourceId)}</LinkTo> },
              { id: "dimension", header: "Scalable dimension", cell: (t) => dash(t.ScalableDimension) },
              { id: "min", header: "Min capacity", cell: (t) => dash(t.MinCapacity) },
              { id: "max", header: "Max capacity", cell: (t) => dash(t.MaxCapacity) },
              { id: "suspended", header: "Suspended", cell: (t) => (Object.values(ob(t.SuspendedState)).some(Boolean) ? "Yes" : "No") },
              { id: "created", header: "Creation time", cell: (t) => consoleDate(sv(t.CreationTime)) },
            ]}
            create={registerForm(ns)}
            remove={{ label: "Deregister", run: (t) => callAws(M, "DeregisterScalableTarget", { ServiceNamespace: ns, ResourceId: t.ResourceId, ScalableDimension: t.ScalableDimension }) }}
          />
        </SpaceBetween>
      </ContentLayout>
    </ServiceLayout>
  )
}

function TargetPage({ app, id }: { app: ServiceApp; id: string }) {
  let ns = "", rid = "", dim = ""
  try { [ns, rid, dim] = JSON.parse(id) as string[] } catch { /* invalid link */ }
  const scope = { ServiceNamespace: ns, ResourceId: rid, ScalableDimension: dim }
  return (
    <ServiceLayout app={app} breadcrumbs={[{ text: "Scalable targets", href: `/applicationautoscaling/scalable-targets?namespace=${ns}` }, { text: rid || "Target", href: "#" }]}>
      <ContentLayout header={<Header variant="h1" description={dim}>{rid}</Header>}>
        <SpaceBetween size="l">
          <SubTable
            title="Scalable target"
            model={M}
            operation="DescribeScalableTargets"
            input={{ ServiceNamespace: ns, ResourceIds: [rid], ScalableDimension: dim }}
            items={(p) => (p.ScalableTargets as Item[]) ?? []}
            trackBy={() => "target"}
            columns={[
              { id: "min", header: "Min capacity", cell: (t) => dash(t.MinCapacity) },
              { id: "max", header: "Max capacity", cell: (t) => dash(t.MaxCapacity) },
              { id: "role", header: "Role", cell: (t) => dash(t.RoleARN) },
              { id: "suspended", header: "Suspended activities", cell: (t) => Object.entries(ob(t.SuspendedState)).filter(([, v]) => v).map(([k]) => k).join(", ") || "None" },
            ]}
            actions={[
              { label: "Suspend scaling", run: () => callAws(M, "RegisterScalableTarget", { ...scope, SuspendedState: { DynamicScalingInSuspended: true, DynamicScalingOutSuspended: true, ScheduledScalingSuspended: true } }) },
              { label: "Resume scaling", run: () => callAws(M, "RegisterScalableTarget", { ...scope, SuspendedState: { DynamicScalingInSuspended: false, DynamicScalingOutSuspended: false, ScheduledScalingSuspended: false } }) },
            ]}
          />
          <SubTable
            title="Scaling policies"
            model={M}
            operation="DescribeScalingPolicies"
            input={{ ServiceNamespace: ns, ResourceId: rid, ScalableDimension: dim }}
            items={(p) => (p.ScalingPolicies as Item[]) ?? []}
            trackBy={(p) => String(p.PolicyARN)}
            columns={[
              { id: "name", header: "Policy name", cell: (p) => dash(p.PolicyName) },
              { id: "type", header: "Policy type", cell: (p) => dash(p.PolicyType) },
              { id: "detail", header: "Details", cell: (p) => { const t = ob(p.TargetTrackingScalingPolicyConfiguration); return t.TargetValue !== undefined ? `${ob(t.PredefinedMetricSpecification).PredefinedMetricType ?? "Custom metric"} at ${t.TargetValue}` : `Step adjustments: ${((ob(p.StepScalingPolicyConfiguration).StepAdjustments as Item[] | undefined) ?? []).map((s) => s.ScalingAdjustment).join(", ")}` } },
              { id: "created", header: "Created", cell: (p) => consoleDate(sv(p.CreationTime)) },
            ]}
            create={{
              title: "Add scaling policy",
              sections: [{ title: "Policy", fields: [
                { id: "name", label: "Policy name" },
                { id: "type", label: "Policy type", type: "select", default: "TargetTrackingScaling", options: [{ value: "TargetTrackingScaling", label: "Target tracking" }, { value: "StepScaling", label: "Step scaling" }] },
                { id: "metric", label: "Predefined metric", default: predefined[ns] ?? "", show: (v) => v.type === "TargetTrackingScaling" },
                { id: "target", label: "Target value", type: "number", default: "70", show: (v) => v.type === "TargetTrackingScaling" },
                { id: "adjust", label: "Scaling adjustment", type: "number", default: "1", show: (v) => v.type === "StepScaling" },
                { id: "cooldown", label: "Cooldown (seconds)", type: "number", default: "60" },
              ] }],
              submit: async (v) => {
                await callAws(M, "PutScalingPolicy", {
                  ...scope,
                  PolicyName: v.name,
                  PolicyType: v.type,
                  ...(v.type === "TargetTrackingScaling"
                    ? { TargetTrackingScalingPolicyConfiguration: { TargetValue: Number(v.target), PredefinedMetricSpecification: { PredefinedMetricType: v.metric }, ScaleInCooldown: Number(v.cooldown), ScaleOutCooldown: Number(v.cooldown) } }
                    : { StepScalingPolicyConfiguration: { AdjustmentType: "ChangeInCapacity", Cooldown: Number(v.cooldown), StepAdjustments: [{ MetricIntervalLowerBound: 0, ScalingAdjustment: Number(v.adjust) }] } }),
                })
                return `Scaling policy ${v.name} added.`
              },
            }}
            remove={{ run: (p) => callAws(M, "DeleteScalingPolicy", { ...scope, PolicyName: p.PolicyName }) }}
          />
          <SubTable
            title="Scheduled actions"
            model={M}
            operation="DescribeScheduledActions"
            input={{ ServiceNamespace: ns, ResourceId: rid, ScalableDimension: dim }}
            items={(p) => (p.ScheduledActions as Item[]) ?? []}
            trackBy={(a) => String(a.ScheduledActionName)}
            columns={[
              { id: "name", header: "Name", cell: (a) => dash(a.ScheduledActionName) },
              { id: "schedule", header: "Schedule", cell: (a) => dash(a.Schedule) },
              { id: "min", header: "Min", cell: (a) => dash(ob(a.ScalableTargetAction).MinCapacity) },
              { id: "max", header: "Max", cell: (a) => dash(ob(a.ScalableTargetAction).MaxCapacity) },
              { id: "tz", header: "Time zone", cell: (a) => dash(a.Timezone ?? "UTC") },
            ]}
            create={{
              title: "Create scheduled action",
              sections: [{ title: "Scheduled action", fields: [
                { id: "name", label: "Name" },
                { id: "schedule", label: "Schedule", placeholder: "cron(0 9 * * ? *)", description: "at(yyyy-mm-ddThh:mm:ss), rate(value unit), or cron(fields)." },
                { id: "min", label: "Minimum capacity", type: "number", optional: true },
                { id: "max", label: "Maximum capacity", type: "number", optional: true },
                { id: "tz", label: "Time zone", optional: true, placeholder: "Asia/Bangkok" },
              ] }],
              valid: (v) => Boolean(sv(v.min) ?? sv(v.max)),
              submit: async (v) => {
                await callAws(M, "PutScheduledAction", { ...scope, ScheduledActionName: v.name, Schedule: v.schedule, ...(sv(v.tz) ? { Timezone: v.tz } : {}), ScalableTargetAction: { ...(sv(v.min) ? { MinCapacity: Number(v.min) } : {}), ...(sv(v.max) ? { MaxCapacity: Number(v.max) } : {}) } })
                return `Scheduled action ${v.name} created.`
              },
            }}
            remove={{ run: (a) => callAws(M, "DeleteScheduledAction", { ...scope, ScheduledActionName: a.ScheduledActionName }) }}
          />
          <SubTable
            title="Scaling activities"
            model={M}
            operation="DescribeScalingActivities"
            input={{ ServiceNamespace: ns, ResourceId: rid, ScalableDimension: dim }}
            items={(p) => (p.ScalingActivities as Item[]) ?? []}
            trackBy={(a) => String(a.ActivityId)}
            columns={[
              { id: "status", header: "Status", cell: (a) => <Status value={a.StatusCode} /> },
              { id: "desc", header: "Description", cell: (a) => dash(a.Description) },
              { id: "cause", header: "Cause", cell: (a) => dash(a.Cause) },
              { id: "start", header: "Start time", cell: (a) => consoleDate(sv(a.StartTime)) },
            ]}
          />
        </SpaceBetween>
      </ContentLayout>
    </ServiceLayout>
  )
}

const plans: ResourceDef = {
  tagResource: false,
  path: "/applicationautoscaling/scaling-plans",
  title: "Scaling plans",
  singular: "scaling plan",
  description: "AWS Auto Scaling scaling plans configure scaling for multiple resources in an application at once.",
  model: PLANS,
  operation: "DescribeScalingPlans",
  items: (p) => (p.ScalingPlans as Item[]) ?? [],
  key: (i) => `${i.ScalingPlanName}`,
  display: (i) => String(i.ScalingPlanName),
  linkColumn: 0,
  columns: [col("name", "Name", (i) => i.ScalingPlanName), col("version", "Version", (i) => i.ScalingPlanVersion), stateCol("StatusCode"), col("resources", "Scaling instructions", (i) => ((i.ScalingInstructions as unknown[] | undefined) ?? []).length), dateCol("created", "Created", "CreationTime")],
  details: [
    textField("Name", (i) => i.ScalingPlanName),
    textField("Version", (i) => i.ScalingPlanVersion),
    stateField("Status", "StatusCode"),
    textField("Status message", (i) => i.StatusMessage),
    textField("Application source", (i) => sv(ob(i.ApplicationSource).CloudFormationStackARN) ?? ((ob(i.ApplicationSource).TagFilters as Item[] | undefined) ?? []).map((t) => `${t.Key}=${((t.Values as string[] | undefined) ?? []).join("|")}`)),
  ],
  tabs: [
    {
      id: "resources",
      label: "Scaling plan resources",
      render: (i) => (
        <SubTable
          title="Resources"
          model={PLANS}
          operation="DescribeScalingPlanResources"
          input={{ ScalingPlanName: i.ScalingPlanName, ScalingPlanVersion: i.ScalingPlanVersion }}
          items={(p) => (p.ScalingPlanResources as Item[]) ?? []}
          trackBy={(r) => `${r.ResourceId}|${r.ScalableDimension}`}
          columns={[
            { id: "rid", header: "Resource ID", cell: (r) => dash(r.ResourceId) },
            { id: "dim", header: "Scalable dimension", cell: (r) => dash(r.ScalableDimension) },
            { id: "status", header: "Scaling status", cell: (r) => <Status value={r.ScalingStatusCode} /> },
            { id: "msg", header: "Message", cell: (r) => dash(r.ScalingStatusMessage) },
          ]}
        />
      ),
    },
    {
      id: "instructions",
      label: "Scaling instructions",
      render: (i) => (
        <Container header={<Header variant="h2">Scaling instructions</Header>}>
          {((i.ScalingInstructions as Item[] | undefined) ?? []).length ? (
            <SpaceBetween size="m">
              {((i.ScalingInstructions as Item[]) ?? []).map((s, n) => (
                <KeyValuePairs key={n} columns={4} items={[{ label: "Resource", value: dash(s.ResourceId) }, { label: "Dimension", value: dash(s.ScalableDimension) }, { label: "Min / Max", value: `${s.MinCapacity} / ${s.MaxCapacity}` }, { label: "Target", value: ((s.TargetTrackingConfigurations as Item[] | undefined) ?? []).map((t) => `${ob(t.PredefinedScalingMetricSpecification).PredefinedScalingMetricType ?? "custom"} at ${t.TargetValue}`).join(", ") || "–" }]} />
              ))}
            </SpaceBetween>
          ) : (
            <Box color="text-body-secondary">No scaling instructions.</Box>
          )}
        </Container>
      ),
    },
  ],
  create: { label: "Create scaling plan", href: "/applicationautoscaling/scaling-plans/create" },
  deleteAction: { operation: "DeleteScalingPlan", input: (i) => ({ ScalingPlanName: i.ScalingPlanName, ScalingPlanVersion: i.ScalingPlanVersion }) },
}

const createPlan: FormSpec = {
  title: "Create scaling plan",
  description: "Find scalable resources by tag, then set a target utilization for one of them.",
  sections: [
    { title: "Find scalable resources", fields: [
      { id: "name", label: "Scaling plan name" },
      { id: "tagKey", label: "Tag key", placeholder: "app" },
      { id: "tagValue", label: "Tag value", placeholder: "web" },
    ] },
    { title: "Scaling instruction", fields: [
      { id: "ns", label: "Service namespace", type: "select", default: "autoscaling", options: [{ value: "autoscaling", label: "EC2 Auto Scaling group" }, { value: "ecs", label: "ECS service" }, { value: "dynamodb", label: "DynamoDB table" }, { value: "rds", label: "Aurora cluster" }, { value: "ec2", label: "Spot Fleet request" }] },
      { id: "resource", label: "Resource ID", placeholder: "autoScalingGroup/my-asg" },
      { id: "dimension", label: "Scalable dimension", type: "select", default: "autoscaling:autoScalingGroup:DesiredCapacity", options: ["autoscaling:autoScalingGroup:DesiredCapacity", "ecs:service:DesiredCount", "dynamodb:table:ReadCapacityUnits", "dynamodb:table:WriteCapacityUnits", "rds:cluster:ReadReplicaCount", "ec2:spot-fleet-request:TargetCapacity"].map((d) => ({ value: d, label: d })) },
      { id: "metric", label: "Scaling metric", type: "select", default: "ASGAverageCPUUtilization", options: ["ASGAverageCPUUtilization", "ECSServiceAverageCPUUtilization", "DynamoDBReadCapacityUtilization", "DynamoDBWriteCapacityUtilization", "RDSReaderAverageCPUUtilization", "EC2SpotFleetRequestAverageCPUUtilization"].map((d) => ({ value: d, label: d })) },
      { id: "target", label: "Target value", type: "number", default: "50" },
      { id: "min", label: "Minimum capacity", type: "number", default: "1" },
      { id: "max", label: "Maximum capacity", type: "number", default: "4" },
    ] },
  ],
  submit: async (v) => {
    await callAws(PLANS, "CreateScalingPlan", {
      ScalingPlanName: v.name,
      ApplicationSource: { TagFilters: [{ Key: v.tagKey, Values: [v.tagValue] }] },
      ScalingInstructions: [{ ServiceNamespace: v.ns, ResourceId: v.resource, ScalableDimension: v.dimension, MinCapacity: Number(v.min), MaxCapacity: Number(v.max), TargetTrackingConfigurations: [{ PredefinedScalingMetricSpecification: { PredefinedScalingMetricType: v.metric }, TargetValue: Number(v.target) }] }],
    })
    return `Scaling plan ${v.name} created.`
  },
}

export const aasApp: ServiceApp = {
  id: "applicationautoscaling",
  name: "Application Auto Scaling",
  home: "/applicationautoscaling/scalable-targets",
  nav: [
    { type: "link", text: "Scalable targets", href: "/applicationautoscaling/scalable-targets" },
    { type: "section", text: "AWS Auto Scaling", items: [{ type: "link", text: "Scaling plans", href: "/applicationautoscaling/scaling-plans" }] },
    { type: "divider" },
    { type: "link", text: "EC2 Auto Scaling groups", href: "/autoscaling" },
  ],
  activeHref: (parts) => (parts[1] === "target" ? "/applicationautoscaling/scalable-targets" : `/${parts[0]}/${parts[1] ?? "scalable-targets"}`),
  defs: { "scaling-plans": plans },
  creates: { "scaling-plans": createPlan },
  pages: { "scalable-targets": () => <TargetsPage app={aasApp} />, target: (id) => <TargetPage app={aasApp} id={id ?? ""} /> },
}

export function ApplicationAutoScalingApp({ path }: { path: string[] }) {
  return <ServiceRouter app={aasApp} path={path.length ? path : ["scalable-targets"]} />
}
