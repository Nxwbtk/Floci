"use client"

import Container from "@cloudscape-design/components/container"
import ContentLayout from "@cloudscape-design/components/content-layout"
import FormField from "@cloudscape-design/components/form-field"
import Header from "@cloudscape-design/components/header"
import KeyValuePairs from "@cloudscape-design/components/key-value-pairs"
import SegmentedControl from "@cloudscape-design/components/segmented-control"
import Select from "@cloudscape-design/components/select"
import SpaceBetween from "@cloudscape-design/components/space-between"
import StatusIndicator from "@cloudscape-design/components/status-indicator"
import { useQuery } from "@tanstack/react-query"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { CodeView, pretty } from "@/components/console/sections"
import { col, copyField, CountDashboard, dateCol, LinkTo, MapTags, ob, ServiceLayout, ServiceRouter, Status, stateCol, stateField, SubTable, sv, tagMap, textField, type FormSpec, type ServiceApp, type Values } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "batch"
const base = { tagResource: false, model: M, linkColumn: 0 } as const
const tagsOf = (v: Values) => { const t = tagMap((v.tags as { Key: string; Value?: string }[]) ?? []); return Object.keys(t).length ? t : undefined }
const tags = (arn: unknown) => <MapTags model={M} arn={String(arn)} />
const subnetSource = { model: "ec2", operation: "DescribeSubnets", items: (p: Item) => (p.Subnets as Item[]) ?? [], value: (i: Item) => String(i.SubnetId), label: (i: Item) => String(i.SubnetId), description: (i: Item) => `${i.VpcId} · ${i.AvailabilityZone}` }
const sgSource = { model: "ec2", operation: "DescribeSecurityGroups", items: (p: Item) => (p.SecurityGroups as Item[]) ?? [], value: (i: Item) => String(i.GroupId), label: (i: Item) => String(i.GroupName), description: (i: Item) => String(i.GroupId) }
const ceSource = { model: M, operation: "DescribeComputeEnvironments", items: (p: Item) => (p.computeEnvironments as Item[]) ?? [], value: (i: Item) => String(i.computeEnvironmentArn), label: (i: Item) => String(i.computeEnvironmentName), description: (i: Item) => `${ob(i.computeResources).type ?? i.type} · ${i.state}` }
const queueSource = { model: M, operation: "DescribeJobQueues", items: (p: Item) => (p.jobQueues as Item[]) ?? [], value: (i: Item) => String(i.jobQueueName), label: (i: Item) => String(i.jobQueueName) }
const jdSource = { model: M, operation: "DescribeJobDefinitions", input: { status: "ACTIVE" }, items: (p: Item) => (p.jobDefinitions as Item[]) ?? [], value: (i: Item) => String(i.jobDefinitionArn), label: (i: Item) => `${i.jobDefinitionName}:${i.revision}`, description: (i: Item) => ((i.platformCapabilities as string[] | undefined) ?? []).join(", ") }
const statuses = ["SUBMITTED", "PENDING", "RUNNABLE", "STARTING", "RUNNING", "SUCCEEDED", "FAILED"]

const computeEnvironments: ResourceDef = {
  ...base,
  path: "/batch/compute-environments",
  title: "Compute environments",
  singular: "compute environment",
  description: "Compute environments contain the Amazon ECS container instances or Fargate capacity that run your jobs.",
  operation: "DescribeComputeEnvironments",
  items: (p) => (p.computeEnvironments as Item[]) ?? [],
  key: (i) => String(i.computeEnvironmentName),
  display: (i) => String(i.computeEnvironmentName),
  columns: [col("name", "Name", (i) => i.computeEnvironmentName), stateCol("status"), col("state", "State", (i) => i.state), col("type", "Type", (i) => i.type), col("provisioning", "Provisioning model", (i) => ob(i.computeResources).type), col("max", "Maximum vCPUs", (i) => ob(i.computeResources).maxvCpus)],
  details: [
    textField("Name", (i) => i.computeEnvironmentName),
    copyField("ARN", (i) => i.computeEnvironmentArn),
    stateField("Status", "status"),
    textField("Status reason", (i) => i.statusReason),
    textField("State", (i) => i.state),
    textField("Type", (i) => i.type),
    textField("Provisioning model", (i) => ob(i.computeResources).type),
    textField("Minimum vCPUs", (i) => ob(i.computeResources).minvCpus),
    textField("Maximum vCPUs", (i) => ob(i.computeResources).maxvCpus),
    textField("Instance types", (i) => ob(i.computeResources).instanceTypes),
    textField("Subnets", (i) => ob(i.computeResources).subnets),
    textField("Security groups", (i) => ob(i.computeResources).securityGroupIds),
    copyField("ECS cluster", (i) => i.ecsClusterArn),
    textField("Service role", (i) => i.serviceRole),
  ],
  tabs: [{ id: "tags", label: "Tags", render: (i) => tags(i.computeEnvironmentArn) }],
  actions: [
    { id: "disable", text: "Disable", enabled: (s) => s.length === 1 && s[0].state === "ENABLED", run: (s) => callAws(M, "UpdateComputeEnvironment", { computeEnvironment: s[0].computeEnvironmentName, state: "DISABLED" }), success: () => "Compute environment disabled." },
    { id: "enable", text: "Enable", enabled: (s) => s.length === 1 && s[0].state === "DISABLED", run: (s) => callAws(M, "UpdateComputeEnvironment", { computeEnvironment: s[0].computeEnvironmentName, state: "ENABLED" }), success: () => "Compute environment enabled." },
  ],
  create: { label: "Create", href: "/batch/compute-environments/create" },
  deleteAction: { operation: "DeleteComputeEnvironment", input: (i) => ({ computeEnvironment: i.computeEnvironmentName }), warning: "Disable the compute environment and remove it from its job queues first." },
}

const jobQueues: ResourceDef = {
  ...base,
  path: "/batch/job-queues",
  title: "Job queues",
  singular: "job queue",
  description: "Jobs are submitted to a job queue, where they wait until they're scheduled onto a compute environment.",
  operation: "DescribeJobQueues",
  items: (p) => (p.jobQueues as Item[]) ?? [],
  key: (i) => String(i.jobQueueName),
  display: (i) => String(i.jobQueueName),
  columns: [col("name", "Name", (i) => i.jobQueueName), stateCol("status"), col("state", "State", (i) => i.state), col("priority", "Priority", (i) => i.priority), col("ce", "Compute environments", (i) => ((i.computeEnvironmentOrder as Item[] | undefined) ?? []).map((c) => String(c.computeEnvironment).split("/").pop()).join(", ")), col("policy", "Scheduling policy", (i) => String(i.schedulingPolicyArn ?? "").split("/").pop() || "–")],
  details: [textField("Name", (i) => i.jobQueueName), copyField("ARN", (i) => i.jobQueueArn), stateField("Status", "status"), textField("State", (i) => i.state), textField("Priority", (i) => i.priority), textField("Compute environments", (i) => ((i.computeEnvironmentOrder as Item[] | undefined) ?? []).map((c) => `${c.order}: ${String(c.computeEnvironment).split("/").pop()}`)), copyField("Scheduling policy", (i) => i.schedulingPolicyArn)],
  tabs: [
    {
      id: "jobs",
      label: "Jobs",
      render: (i) => (
        <SubTable
          title="Jobs"
          model={M}
          operation="ListJobs"
          input={{ jobQueue: i.jobQueueName, filters: [{ name: "AFTER_CREATED_AT", values: ["0"] }] }}
          items={(p) => (p.jobSummaryList as Item[]) ?? []}
          trackBy={(j) => String(j.jobId)}
          columns={jobColumns}
          create={submitJob(String(i.jobQueueName))}
          remove={{ label: "Terminate", run: (j) => callAws(M, "TerminateJob", { jobId: j.jobId, reason: "Terminated from the MyAWS console" }) }}
        />
      ),
    },
    {
      id: "snapshot",
      label: "Queue snapshot",
      render: (i) => (
        <SubTable title="Front of queue" description="The first jobs waiting in the queue." model={M} operation="GetJobQueueSnapshot" input={{ jobQueue: i.jobQueueName }} items={(p) => (ob(p.frontOfQueue).jobs as Item[]) ?? []} trackBy={(j) => String(j.jobArn)} columns={[{ id: "arn", header: "Job ARN", cell: (j) => dash(j.jobArn) }, { id: "eligible", header: "Earliest time at position", cell: (j) => consoleDate(sv(j.earliestTimeAtPosition)) }]} />
      ),
    },
    { id: "tags", label: "Tags", render: (i) => tags(i.jobQueueArn) },
  ],
  actions: [
    { id: "disable", text: "Disable", enabled: (s) => s.length === 1 && s[0].state === "ENABLED", run: (s) => callAws(M, "UpdateJobQueue", { jobQueue: s[0].jobQueueName, state: "DISABLED" }), success: () => "Job queue disabled." },
    { id: "enable", text: "Enable", enabled: (s) => s.length === 1 && s[0].state === "DISABLED", run: (s) => callAws(M, "UpdateJobQueue", { jobQueue: s[0].jobQueueName, state: "ENABLED" }), success: () => "Job queue enabled." },
  ],
  create: { label: "Create", href: "/batch/job-queues/create" },
  deleteAction: { operation: "DeleteJobQueue", input: (i) => ({ jobQueue: i.jobQueueName }), warning: "Disable the job queue first." },
}

const jobColumns = [
  { id: "name", header: "Job name", cell: (j: Item) => <LinkTo href={`/batch/job/${j.jobId}`}>{String(j.jobName)}</LinkTo> },
  { id: "id", header: "Job ID", cell: (j: Item) => dash(j.jobId) },
  { id: "status", header: "Status", cell: (j: Item) => <Status value={j.status} /> },
  { id: "reason", header: "Status reason", cell: (j: Item) => dash(j.statusReason) },
  { id: "created", header: "Created at", cell: (j: Item) => consoleDate(j.createdAt ? new Date(Number(j.createdAt)).toISOString() : undefined) },
]

const submitJob = (queue?: string): FormSpec => ({
  title: "Submit new job",
  sections: [{ title: "Job configuration", fields: [
    { id: "name", label: "Name" },
    { id: "definition", label: "Job definition", type: "select", source: jdSource },
    ...(queue ? [] : [{ id: "queue", label: "Job queue", type: "select" as const, source: queueSource }]),
    { id: "command", label: "Command override", optional: true, placeholder: "echo hello world", description: "Separate arguments with spaces." },
    { id: "array", label: "Array size", type: "number", optional: true, description: "2 to 10,000 for an array job." },
    { id: "attempts", label: "Job attempts", type: "number", optional: true },
    { id: "timeout", label: "Execution timeout (seconds)", type: "number", optional: true },
  ] }],
  submit: async (v) => {
    const r = await callAws<Item>(M, "SubmitJob", { jobName: v.name, jobQueue: queue ?? v.queue, jobDefinition: v.definition, ...(sv(v.command) ? { containerOverrides: { command: String(v.command).split(" ").filter(Boolean) } } : {}), ...(sv(v.array) ? { arrayProperties: { size: Number(v.array) } } : {}), ...(sv(v.attempts) ? { retryStrategy: { attempts: Number(v.attempts) } } : {}), ...(sv(v.timeout) ? { timeout: { attemptDurationSeconds: Number(v.timeout) } } : {}) })
    return `Job ${r.jobName} submitted with ID ${r.jobId}.`
  },
})

function JobsPage({ app }: { app: ServiceApp }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const queues = useQuery({ queryKey: ["emulator", "aws", M, "DescribeJobQueues", "jobs-page"], queryFn: async () => ((await callAws<Item>(M, "DescribeJobQueues", {})).jobQueues as Item[]) ?? [] })
  const queue = params.get("queue") ?? String(queues.data?.[0]?.jobQueueName ?? "")
  const status = params.get("status") ?? "all"
  const go = (q: string, s: string) => router.replace(`${pathname}?queue=${encodeURIComponent(q)}&status=${s}`)
  return (
    <ServiceLayout app={app} breadcrumbs={[{ text: "Jobs", href: "/batch/jobs" }]}>
      <ContentLayout header={<Header variant="h1" description="Jobs are units of work that run as containerized applications in a compute environment.">Jobs</Header>}>
        <SpaceBetween size="l">
          <Container>
            <SpaceBetween size="m">
              <FormField label="Job queue">
                <Select expandToViewport selectedOption={queue ? { value: queue, label: queue } : null} placeholder="Choose a job queue" statusType={queues.isPending ? "loading" : "finished"} empty="No job queues" options={(queues.data ?? []).map((q) => ({ value: String(q.jobQueueName), label: String(q.jobQueueName) }))} onChange={({ detail }) => go(detail.selectedOption.value ?? "", status)} />
              </FormField>
              <SegmentedControl selectedId={status} onChange={({ detail }) => go(queue, detail.selectedId)} options={[{ id: "all", text: "All" }, ...statuses.map((s) => ({ id: s, text: s.charAt(0) + s.slice(1).toLowerCase() }))]} />
            </SpaceBetween>
          </Container>
          {queue ? (
            <SubTable
              key={`${queue}-${status}`}
              title="Jobs"
              model={M}
              operation="ListJobs"
              input={status === "all" ? { jobQueue: queue, filters: [{ name: "AFTER_CREATED_AT", values: ["0"] }] } : { jobQueue: queue, jobStatus: status }}
              items={(p) => (p.jobSummaryList as Item[]) ?? []}
              trackBy={(j) => String(j.jobId)}
              columns={jobColumns}
              create={submitJob(queue)}
              actions={[{ label: "Cancel", enabled: (j) => ["SUBMITTED", "PENDING", "RUNNABLE"].includes(String(j.status)), run: (j) => callAws(M, "CancelJob", { jobId: j.jobId, reason: "Canceled from the MyAWS console" }) }]}
              remove={{ label: "Terminate", run: (j) => callAws(M, "TerminateJob", { jobId: j.jobId, reason: "Terminated from the MyAWS console" }) }}
            />
          ) : (
            <StatusIndicator type="info">Create a job queue to submit jobs.</StatusIndicator>
          )}
        </SpaceBetween>
      </ContentLayout>
    </ServiceLayout>
  )
}

function JobPage({ app, id }: { app: ServiceApp; id: string }) {
  const q = useQuery({ queryKey: ["emulator", "aws", M, "DescribeJobs", id], queryFn: async () => ob(((await callAws<Item>(M, "DescribeJobs", { jobs: [id] })).jobs as Item[])?.[0]) })
  const j = q.data ?? {}
  const c = ob(j.container)
  const ms = (v: unknown) => (v ? consoleDate(new Date(Number(v)).toISOString()) : "–")
  return (
    <ServiceLayout app={app} breadcrumbs={[{ text: "Jobs", href: "/batch/jobs" }, { text: String(j.jobName ?? id), href: "#" }]}>
      <ContentLayout header={<Header variant="h1" description={id}>{String(j.jobName ?? id)}</Header>}>
        {q.isPending ? <StatusIndicator type="loading">Loading</StatusIndicator> : (
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Details</Header>}>
              <KeyValuePairs columns={4} items={[
                { label: "Status", value: <Status value={j.status} /> },
                { label: "Status reason", value: dash(j.statusReason) },
                { label: "Job queue", value: String(j.jobQueue ?? "").split("/").pop() || "–" },
                { label: "Job definition", value: String(j.jobDefinition ?? "").split("/").pop() || "–" },
                { label: "Created at", value: ms(j.createdAt) },
                { label: "Started at", value: ms(j.startedAt) },
                { label: "Stopped at", value: ms(j.stoppedAt) },
                { label: "Attempts", value: String(((j.attempts as unknown[]) ?? []).length) },
                { label: "Image", value: dash(c.image) },
                { label: "Command", value: ((c.command as string[] | undefined) ?? []).join(" ") || "–" },
                { label: "Exit code", value: dash(c.exitCode) },
                { label: "Log stream", value: dash(c.logStreamName) },
              ]} />
            </Container>
            <Container header={<Header variant="h2">JSON</Header>}><CodeView value={pretty(j)} /></Container>
          </SpaceBetween>
        )}
      </ContentLayout>
    </ServiceLayout>
  )
}

const jobDefinitions: ResourceDef = {
  ...base,
  path: "/batch/job-definitions",
  title: "Job definitions",
  singular: "job definition",
  description: "Job definitions specify how jobs run: the container image, resources, command, and retry behavior.",
  operation: "DescribeJobDefinitions",
  input: { status: "ACTIVE" },
  items: (p) => (p.jobDefinitions as Item[]) ?? [],
  key: (i) => `${i.jobDefinitionName}:${i.revision}`,
  display: (i) => `${i.jobDefinitionName}:${i.revision}`,
  columns: [col("name", "Name", (i) => `${i.jobDefinitionName}:${i.revision}`), stateCol("status"), col("type", "Type", (i) => i.type), col("platform", "Platform", (i) => ((i.platformCapabilities as string[] | undefined) ?? []).join(", ")), col("image", "Image", (i) => ob(i.containerProperties).image)],
  details: [textField("Name", (i) => i.jobDefinitionName), textField("Revision", (i) => i.revision), copyField("ARN", (i) => i.jobDefinitionArn), stateField("Status", "status"), textField("Type", (i) => i.type), textField("Platform", (i) => i.platformCapabilities), textField("Image", (i) => ob(i.containerProperties).image), textField("Command", (i) => ((ob(i.containerProperties).command as string[] | undefined) ?? []).join(" ")), textField("Resources", (i) => ((ob(i.containerProperties).resourceRequirements as Item[] | undefined) ?? []).map((r) => `${r.type}=${r.value}`)), textField("Execution role", (i) => ob(i.containerProperties).executionRoleArn), textField("Retry attempts", (i) => ob(i.retryStrategy).attempts), textField("Timeout", (i) => ob(i.timeout).attemptDurationSeconds)],
  tabs: [
    { id: "json", label: "JSON", render: (i) => <Container header={<Header variant="h2">Job definition</Header>}><CodeView value={pretty(i)} /></Container> },
    { id: "tags", label: "Tags", render: (i) => tags(i.jobDefinitionArn) },
  ],
  create: { label: "Create", href: "/batch/job-definitions/create" },
  deleteAction: { operation: "DeregisterJobDefinition", input: (i) => ({ jobDefinition: i.jobDefinitionArn }), warning: "Deregistering marks this revision INACTIVE." },
}

const schedulingPolicies: ResourceDef = {
  ...base,
  path: "/batch/scheduling-policies",
  title: "Scheduling policies",
  singular: "scheduling policy",
  description: "Fair-share scheduling policies divide compute capacity between share identifiers.",
  operation: "ListSchedulingPolicies",
  items: (p) => (p.schedulingPolicies as Item[]) ?? [],
  expand: async (i) => ob(((await callAws<Item>(M, "DescribeSchedulingPolicies", { arns: [i.arn] })).schedulingPolicies as Item[])?.[0]),
  key: (i) => String(i.name),
  display: (i) => String(i.name),
  columns: [col("name", "Name", (i) => i.name), col("decay", "Share decay (seconds)", (i) => ob(i.fairsharePolicy).shareDecaySeconds), col("reserve", "Compute reservation", (i) => ob(i.fairsharePolicy).computeReservation), col("shares", "Share distribution", (i) => ((ob(i.fairsharePolicy).shareDistribution as Item[] | undefined) ?? []).map((s) => `${s.shareIdentifier}:${s.weightFactor ?? 1}`).join(", "))],
  details: [textField("Name", (i) => i.name), copyField("ARN", (i) => i.arn), textField("Share decay (seconds)", (i) => ob(i.fairsharePolicy).shareDecaySeconds), textField("Compute reservation", (i) => ob(i.fairsharePolicy).computeReservation), textField("Share distribution", (i) => ((ob(i.fairsharePolicy).shareDistribution as Item[] | undefined) ?? []).map((s) => `${s.shareIdentifier}:${s.weightFactor ?? 1}`))],
  tabs: [{ id: "tags", label: "Tags", render: (i) => tags(i.arn) }],
  create: { label: "Create", href: "/batch/scheduling-policies/create" },
  deleteAction: { operation: "DeleteSchedulingPolicy", input: (i) => ({ arn: i.arn }) },
}

const consumable: ResourceDef = {
  ...base,
  path: "/batch/consumable-resources",
  title: "Consumable resources",
  singular: "consumable resource",
  description: "Consumable resources, such as third-party licenses, limit how many jobs run at the same time.",
  operation: "ListConsumableResources",
  items: (p) => (p.consumableResources as Item[]) ?? [],
  key: (i) => String(i.consumableResourceName),
  display: (i) => String(i.consumableResourceName),
  columns: [col("name", "Name", (i) => i.consumableResourceName), col("type", "Resource type", (i) => i.resourceType), col("total", "Total quantity", (i) => i.totalQuantity), col("inUse", "In use", (i) => i.inUseQuantity), dateCol("created", "Created", "createdAt")],
  details: [textField("Name", (i) => i.consumableResourceName), copyField("ARN", (i) => i.consumableResourceArn), textField("Resource type", (i) => i.resourceType), textField("Total quantity", (i) => i.totalQuantity), textField("In use", (i) => i.inUseQuantity)],
  tabs: [
    { id: "jobs", label: "Jobs", render: (i) => <SubTable title="Jobs using this resource" model={M} operation="ListJobsByConsumableResource" input={{ consumableResource: i.consumableResourceName }} items={(p) => (p.jobs as Item[]) ?? []} trackBy={(j) => String(j.jobArn)} columns={[{ id: "name", header: "Job name", cell: (j) => dash(j.jobName) }, { id: "status", header: "Status", cell: (j) => <Status value={j.jobStatus} /> }, { id: "qty", header: "Quantity", cell: (j) => dash(j.quantity) }]} /> },
    { id: "tags", label: "Tags", render: (i) => tags(i.consumableResourceArn) },
  ],
  create: { label: "Create", href: "/batch/consumable-resources/create" },
  deleteAction: { operation: "DeleteConsumableResource", input: (i) => ({ consumableResource: i.consumableResourceName }) },
}

const creates: Record<string, FormSpec> = {
  "compute-environments": {
    title: "Create compute environment",
    sections: [
      { title: "Compute environment configuration", fields: [
        { id: "platform", label: "Platform", type: "select", default: "FARGATE", options: [{ value: "FARGATE", label: "Fargate" }, { value: "FARGATE_SPOT", label: "Fargate Spot" }, { value: "EC2", label: "Amazon EC2" }, { value: "SPOT", label: "Amazon EC2 Spot" }] },
        { id: "name", label: "Name" },
        { id: "role", label: "Service role", type: "select", optional: true, source: { model: "iam", operation: "ListRoles", items: (p) => (p.Roles as Item[]) ?? [], value: (i) => String(i.Arn), label: (i) => String(i.RoleName) } },
      ] },
      { title: "Instance configuration", fields: [
        { id: "max", label: "Maximum vCPUs", type: "number", default: "256" },
        { id: "min", label: "Minimum vCPUs", type: "number", default: "0", show: (v) => v.platform === "EC2" || v.platform === "SPOT" },
        { id: "types", label: "Allowed instance types", type: "multiselect", default: ["optimal"], options: ["optimal", "m5", "c5", "r5", "m5.large", "c5.xlarge"].map((t) => ({ value: t, label: t })), show: (v) => v.platform === "EC2" || v.platform === "SPOT" },
        { id: "instanceRole", label: "Instance role", optional: true, show: (v) => v.platform === "EC2" || v.platform === "SPOT", placeholder: "ecsInstanceRole" },
      ] },
      { title: "Network configuration", fields: [{ id: "subnets", label: "Subnets", type: "multiselect", source: subnetSource }, { id: "sgs", label: "Security groups", type: "multiselect", source: sgSource }] },
      { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
    ],
    submit: async (v) => {
      const ec2 = v.platform === "EC2" || v.platform === "SPOT"
      await callAws(M, "CreateComputeEnvironment", { computeEnvironmentName: v.name, type: "MANAGED", state: "ENABLED", ...(sv(v.role) ? { serviceRole: v.role } : {}), computeResources: { type: v.platform, maxvCpus: Number(v.max), subnets: v.subnets, securityGroupIds: v.sgs, ...(ec2 ? { minvCpus: Number(v.min), instanceTypes: v.types, allocationStrategy: "BEST_FIT_PROGRESSIVE", ...(sv(v.instanceRole) ? { instanceRole: v.instanceRole } : {}) } : {}) }, tags: tagsOf(v) })
      return `Compute environment ${v.name} is being created.`
    },
  },
  "job-queues": {
    title: "Create job queue",
    sections: [
      { title: "Job queue configuration", fields: [
        { id: "name", label: "Name" },
        { id: "priority", label: "Priority", type: "number", default: "1", description: "Job queues with a higher priority are evaluated first." },
        { id: "ces", label: "Connected compute environments", type: "multiselect", source: ceSource },
        { id: "policy", label: "Scheduling policy", type: "select", optional: true, source: { model: M, operation: "ListSchedulingPolicies", items: (p) => (p.schedulingPolicies as Item[]) ?? [], value: (i) => String(i.arn), label: (i) => String(i.arn).split("/").pop() ?? "" } },
      ] },
      { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
    ],
    submit: async (v) => {
      await callAws(M, "CreateJobQueue", { jobQueueName: v.name, priority: Number(v.priority), state: "ENABLED", computeEnvironmentOrder: ((v.ces as string[]) ?? []).map((computeEnvironment, n) => ({ order: n + 1, computeEnvironment })), ...(sv(v.policy) ? { schedulingPolicyArn: v.policy } : {}), tags: tagsOf(v) })
      return `Job queue ${v.name} is being created.`
    },
  },
  "job-definitions": {
    title: "Create job definition",
    sections: [
      { title: "Job definition configuration", fields: [
        { id: "platform", label: "Orchestration type", type: "select", default: "FARGATE", options: [{ value: "FARGATE", label: "Fargate" }, { value: "EC2", label: "Amazon EC2" }] },
        { id: "name", label: "Name" },
        { id: "timeout", label: "Execution timeout (seconds)", type: "number", optional: true },
        { id: "attempts", label: "Job attempts", type: "number", default: "1" },
      ] },
      { title: "Container configuration", fields: [
        { id: "image", label: "Image", default: "public.ecr.aws/amazonlinux/amazonlinux:latest" },
        { id: "command", label: "Command", default: "echo hello world", description: "Separate arguments with spaces." },
        { id: "vcpus", label: "vCPUs", default: "1" },
        { id: "memory", label: "Memory (MiB)", default: "2048" },
        { id: "execRole", label: "Execution role", type: "select", optional: true, description: "Required for Fargate jobs.", source: { model: "iam", operation: "ListRoles", items: (p) => (p.Roles as Item[]) ?? [], value: (i) => String(i.Arn), label: (i) => String(i.RoleName) } },
        { id: "env", label: "Environment variables", type: "tags" },
      ] },
      { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
    ],
    valid: (v) => v.platform !== "FARGATE" || Boolean(sv(v.execRole)),
    submit: async (v) => {
      const r = await callAws<Item>(M, "RegisterJobDefinition", {
        jobDefinitionName: v.name,
        type: "container",
        platformCapabilities: [v.platform],
        retryStrategy: { attempts: Number(v.attempts) },
        ...(sv(v.timeout) ? { timeout: { attemptDurationSeconds: Number(v.timeout) } } : {}),
        containerProperties: {
          image: v.image,
          command: String(v.command).split(" ").filter(Boolean),
          resourceRequirements: [{ type: "VCPU", value: String(v.vcpus) }, { type: "MEMORY", value: String(v.memory) }],
          environment: ((v.env as { Key: string; Value?: string }[]) ?? []).filter((e) => e.Key).map((e) => ({ name: e.Key, value: e.Value ?? "" })),
          ...(sv(v.execRole) ? { executionRoleArn: v.execRole } : {}),
          ...(v.platform === "FARGATE" ? { networkConfiguration: { assignPublicIp: "ENABLED" }, fargatePlatformConfiguration: { platformVersion: "LATEST" } } : {}),
        },
        tags: tagsOf(v),
      })
      return `Job definition ${r.jobDefinitionName}:${r.revision} registered.`
    },
  },
  "scheduling-policies": {
    title: "Create scheduling policy",
    sections: [{ title: "Fair share policy", fields: [
      { id: "name", label: "Name" },
      { id: "decay", label: "Share decay seconds", type: "number", default: "3600" },
      { id: "reserve", label: "Compute reservation", type: "number", default: "0" },
      { id: "shares", label: "Share attributes", type: "tags", description: "Key: share identifier. Value: weight factor." },
    ] }],
    submit: async (v) => {
      await callAws(M, "CreateSchedulingPolicy", { name: v.name, fairsharePolicy: { shareDecaySeconds: Number(v.decay), computeReservation: Number(v.reserve), shareDistribution: ((v.shares as { Key: string; Value?: string }[]) ?? []).filter((s) => s.Key).map((s) => ({ shareIdentifier: s.Key, weightFactor: Number(s.Value || 1) })) } })
      return `Scheduling policy ${v.name} created.`
    },
  },
  "consumable-resources": {
    title: "Create consumable resource",
    sections: [{ title: "Consumable resource", fields: [
      { id: "name", label: "Name" },
      { id: "type", label: "Resource type", type: "select", default: "REPLENISHABLE", options: [{ value: "REPLENISHABLE", label: "Replenishable" }, { value: "NON_REPLENISHABLE", label: "Non-replenishable" }] },
      { id: "total", label: "Total quantity", type: "number", default: "10" },
    ] }],
    submit: async (v) => { await callAws(M, "CreateConsumableResource", { consumableResourceName: v.name, resourceType: v.type, totalQuantity: Number(v.total) }); return `Consumable resource ${v.name} created.` },
  },
}

export const batchApp: ServiceApp = {
  id: "batch",
  name: "AWS Batch",
  home: "/batch",
  nav: [
    { type: "link", text: "Dashboard", href: "/batch" },
    { type: "link", text: "Jobs", href: "/batch/jobs" },
    { type: "link", text: "Job queues", href: "/batch/job-queues" },
    { type: "link", text: "Job definitions", href: "/batch/job-definitions" },
    { type: "link", text: "Compute environments", href: "/batch/compute-environments" },
    { type: "link", text: "Scheduling policies", href: "/batch/scheduling-policies" },
    { type: "link", text: "Consumable resources", href: "/batch/consumable-resources" },
  ],
  activeHref: (parts) => (parts[1] === "job" ? "/batch/jobs" : parts[1] ? `/batch/${parts[1]}` : "/batch"),
  defs: { "compute-environments": computeEnvironments, "job-queues": jobQueues, "job-definitions": jobDefinitions, "scheduling-policies": schedulingPolicies, "consumable-resources": consumable },
  creates,
  pages: { jobs: () => <JobsPage app={batchApp} />, job: (id) => <JobPage app={batchApp} id={id ?? ""} /> },
  dashboard: () => <CountDashboard app={batchApp} title="AWS Batch" description="Run batch computing workloads on AWS." sections={["job-queues", "compute-environments", "job-definitions", "scheduling-policies"]} />,
}

export function BatchApp({ path }: { path: string[] }) {
  return <ServiceRouter app={batchApp} path={path} />
}
