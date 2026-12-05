"use client"

import Container from "@cloudscape-design/components/container"
import Header from "@cloudscape-design/components/header"
import SpaceBetween from "@cloudscape-design/components/space-between"
import ContentLayout from "@cloudscape-design/components/content-layout"
import KeyValuePairs from "@cloudscape-design/components/key-value-pairs"
import Tabs from "@cloudscape-design/components/tabs"
import Button from "@cloudscape-design/components/button"
import Alert from "@cloudscape-design/components/alert"
import StatusIndicator from "@cloudscape-design/components/status-indicator"
import { useQuery } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { useState } from "react"
import FormField from "@cloudscape-design/components/form-field"
import Input from "@cloudscape-design/components/input"
import { errorMessage, flash } from "@/components/console/flash"

import { CodeView, EditModal, pretty } from "@/components/console/sections"
import { col, copyField, CountDashboard, LinkTo, ob, ServiceLayout, ServiceRouter, Status, stateCol, stateField, SubTable, sv, tagList, TagsPanel, textField, type FormSpec, type ServiceApp, type Values } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "ecs"
const base = { tagResource: false, model: M, linkColumn: 0 } as const
const last = (arn: unknown) => String(arn ?? "").split("/").pop() ?? ""
const tagsOf = (v: Values) => { const t = tagList((v.tags as { Key: string; Value?: string }[]) ?? []).map((x) => ({ key: x.Key, value: x.Value })); return t.length ? t : undefined }
const subnetSource = { model: "ec2", operation: "DescribeSubnets", items: (p: Item) => (p.Subnets as Item[]) ?? [], value: (i: Item) => String(i.SubnetId), label: (i: Item) => String(i.SubnetId), description: (i: Item) => `${i.VpcId} · ${i.AvailabilityZone} · ${i.CidrBlock}` }
const sgSource = { model: "ec2", operation: "DescribeSecurityGroups", items: (p: Item) => (p.SecurityGroups as Item[]) ?? [], value: (i: Item) => String(i.GroupId), label: (i: Item) => String(i.GroupName), description: (i: Item) => `${i.GroupId} · ${i.VpcId}` }
const familySource = { model: M, operation: "ListTaskDefinitionFamilies", input: { status: "ACTIVE" }, items: (p: Item) => ((p.families as string[]) ?? []).map((f) => ({ f })), value: (i: Item) => String(i.f), label: (i: Item) => String(i.f) }

const tags = (arn: unknown) => (
  <TagsPanel
    id={`ecs-${arn}`}
    load={async () => (((await callAws<Item>(M, "ListTagsForResource", { resourceArn: arn })).tags as { key: string; value: string }[]) ?? []).map((t) => ({ Key: t.key, Value: t.value }))}
    save={async (add, remove) => {
      if (remove.length) await callAws(M, "UntagResource", { resourceArn: arn, tagKeys: remove })
      if (add.length) await callAws(M, "TagResource", { resourceArn: arn, tags: add.map((t) => ({ key: t.Key, value: t.Value ?? "" })) })
    }}
  />
)

const networkFields = [
  { id: "subnets", label: "Subnets", type: "multiselect" as const, source: subnetSource },
  { id: "sgs", label: "Security groups", type: "multiselect" as const, optional: true, source: sgSource },
  { id: "publicIp", label: "Public IP", type: "toggle" as const, default: true, placeholder: "Turned on" },
]
const network = (v: Values) => ({ awsvpcConfiguration: { subnets: v.subnets, ...(((v.sgs as string[]) ?? []).length ? { securityGroups: v.sgs } : {}), assignPublicIp: v.publicIp ? "ENABLED" : "DISABLED" } })

const serviceForm = (cluster: string): FormSpec => ({
  title: "Create service",
  sections: [
    { title: "Environment", fields: [{ id: "launch", label: "Launch type", type: "select", default: "FARGATE", options: [{ value: "FARGATE", label: "FARGATE" }, { value: "EC2", label: "EC2" }] }] },
    { title: "Deployment configuration", fields: [
      { id: "family", label: "Task definition family", type: "select", source: familySource },
      { id: "revision", label: "Revision", optional: true, placeholder: "Latest", description: "Leave blank to use the latest ACTIVE revision." },
      { id: "name", label: "Service name" },
      { id: "desired", label: "Desired tasks", type: "number", default: "1" },
    ] },
    { title: "Networking", fields: networkFields },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  submit: async (v) => {
    await callAws(M, "CreateService", { cluster, serviceName: v.name, taskDefinition: sv(v.revision) ? `${v.family}:${v.revision}` : v.family, desiredCount: Number(v.desired), launchType: v.launch, networkConfiguration: network(v), tags: tagsOf(v) })
    return `Service ${v.name} was created successfully.`
  },
})

const runTaskForm = (cluster: string): FormSpec => ({
  title: "Run task",
  sections: [
    { title: "Deployment configuration", fields: [
      { id: "launch", label: "Launch type", type: "select", default: "FARGATE", options: [{ value: "FARGATE", label: "FARGATE" }, { value: "EC2", label: "EC2" }] },
      { id: "family", label: "Task definition family", type: "select", source: familySource },
      { id: "count", label: "Desired tasks", type: "number", default: "1" },
      { id: "group", label: "Task group", optional: true },
    ] },
    { title: "Networking", fields: networkFields },
  ],
  submit: async (v) => {
    const r = await callAws<Item>(M, "RunTask", { cluster, taskDefinition: v.family, count: Number(v.count), launchType: v.launch, networkConfiguration: network(v), ...(sv(v.group) ? { group: v.group } : {}) })
    const failures = (r.failures as Item[] | undefined) ?? []
    if (failures.length) throw new Error(failures.map((f) => `${f.arn ?? ""} ${f.reason}`).join("; "))
    return `Started ${((r.tasks as unknown[]) ?? []).length} task(s).`
  },
})

const describeServices = (cluster: string) => async (rows: Item[]) => ((await callAws<Item>(M, "DescribeServices", { cluster, services: rows.map((r) => r.arn) })).services as Item[]) ?? []
const describeTasks = (cluster: string) => async (rows: Item[]) => ((await callAws<Item>(M, "DescribeTasks", { cluster, tasks: rows.map((r) => r.arn) })).tasks as Item[]) ?? []
const taskColumns = [
  { id: "id", header: "Task", cell: (t: Item) => last(t.taskArn) },
  { id: "last", header: "Last status", cell: (t: Item) => <Status value={t.lastStatus} /> },
  { id: "desired", header: "Desired status", cell: (t: Item) => dash(t.desiredStatus) },
  { id: "def", header: "Task definition", cell: (t: Item) => last(t.taskDefinitionArn) },
  { id: "group", header: "Group", cell: (t: Item) => dash(t.group) },
  { id: "launch", header: "Launch type", cell: (t: Item) => dash(t.launchType) },
  { id: "started", header: "Started at", cell: (t: Item) => consoleDate(sv(t.startedAt ?? t.createdAt)) },
]

const clusters: ResourceDef = {
  ...base,
  path: "/ecs/clusters",
  title: "Clusters",
  singular: "cluster",
  description: "An Amazon ECS cluster groups tasks and services, and the infrastructure that they run on.",
  operation: "ListClusters",
  items: (p) => ((p.clusterArns as string[]) ?? []).map((arn) => ({ arn })),
  expand: async (i) => ({ ...ob(((await callAws<Item>(M, "DescribeClusters", { clusters: [last(i.arn)], include: ["SETTINGS", "STATISTICS", "TAGS", "CONFIGURATIONS"] })).clusters as Item[])?.[0]) }),
  key: (i) => String(i.clusterName),
  display: (i) => String(i.clusterName),
  columns: [
    col("name", "Cluster", (i) => i.clusterName),
    stateCol("status"),
    col("services", "Services", (i) => i.activeServicesCount),
    col("tasks", "Tasks", (i) => `${i.pendingTasksCount ?? 0} pending | ${i.runningTasksCount ?? 0} running`),
    col("insights", "CloudWatch monitoring", (i) => (((i.settings as Item[] | undefined) ?? []).find((s) => s.name === "containerInsights")?.value === "enabled" ? "Container Insights" : "Default")),
    col("cp", "Capacity provider", (i) => ((i.capacityProviders as string[] | undefined) ?? []).join(", ") || "No default found"),
  ],
  details: [
    textField("Cluster name", (i) => i.clusterName),
    copyField("ARN", (i) => i.clusterArn),
    stateField("Status", "status"),
    textField("Registered container instances", (i) => i.registeredContainerInstancesCount),
    textField("Services", (i) => i.activeServicesCount),
    textField("Running tasks", (i) => i.runningTasksCount),
    textField("Pending tasks", (i) => i.pendingTasksCount),
    textField("Capacity providers", (i) => i.capacityProviders),
    textField("Container Insights", (i) => ((i.settings as Item[] | undefined) ?? []).find((s) => s.name === "containerInsights")?.value),
    textField("Service Connect namespace", (i) => ob(i.serviceConnectDefaults).namespace),
  ],
  tabs: [
    {
      id: "services",
      label: "Services",
      render: (i) => (
        <SubTable
          title="Services"
          model={M}
          operation="ListServices"
          input={{ cluster: i.clusterName }}
          items={(p) => ((p.serviceArns as string[]) ?? []).map((arn) => ({ arn }))}
          expand={describeServices(String(i.clusterName))}
          trackBy={(s) => String(s.serviceArn)}
          columns={[
            { id: "name", header: "Service name", cell: (s) => <LinkTo href={`/ecs/services/${encodeURIComponent(`${i.clusterName}/${s.serviceName}`)}`}>{String(s.serviceName)}</LinkTo> },
            { id: "status", header: "Status", cell: (s) => <Status value={s.status} /> },
            { id: "type", header: "Service type", cell: (s) => dash(s.schedulingStrategy) },
            { id: "tasks", header: "Tasks", cell: (s) => `${s.runningCount ?? 0}/${s.desiredCount ?? 0} Tasks running` },
            { id: "def", header: "Task definition", cell: (s) => last(s.taskDefinition) },
            { id: "launch", header: "Launch type", cell: (s) => dash(s.launchType) },
          ]}
          create={serviceForm(String(i.clusterName))}
          remove={{ run: (s) => callAws(M, "DeleteService", { cluster: i.clusterName, service: s.serviceName, force: true }) }}
        />
      ),
    },
    {
      id: "tasks",
      label: "Tasks",
      render: (i) => (
        <SubTable
          title="Tasks"
          model={M}
          operation="ListTasks"
          input={{ cluster: i.clusterName }}
          items={(p) => ((p.taskArns as string[]) ?? []).map((arn) => ({ arn }))}
          expand={describeTasks(String(i.clusterName))}
          trackBy={(t) => String(t.taskArn)}
          columns={taskColumns}
          create={runTaskForm(String(i.clusterName))}
          remove={{ label: "Stop", run: (t) => callAws(M, "StopTask", { cluster: i.clusterName, task: t.taskArn, reason: "Stopped from the MyAWS console" }) }}
        />
      ),
    },
    {
      id: "infrastructure",
      label: "Infrastructure",
      render: (i) => (
        <SpaceBetween size="l">
          <SubTable
            title="Capacity providers"
            model={M}
            operation="DescribeCapacityProviders"
            input={{}}
            items={(p) => ((p.capacityProviders as Item[]) ?? []).filter((c) => ((i.capacityProviders as string[] | undefined) ?? []).includes(String(c.name)))}
            trackBy={(c) => String(c.name)}
            columns={[{ id: "name", header: "Capacity provider", cell: (c) => dash(c.name) }, { id: "status", header: "Status", cell: (c) => <Status value={c.status} /> }, { id: "asg", header: "Auto Scaling group", cell: (c) => last(ob(c.autoScalingGroupProvider).autoScalingGroupArn) || "–" }]}
            create={{
              title: "Update cluster capacity providers",
              sections: [{ title: "Capacity providers", fields: [{ id: "providers", label: "Capacity providers", type: "multiselect", default: (i.capacityProviders as string[] | undefined) ?? [], source: { model: M, operation: "DescribeCapacityProviders", items: (p) => (p.capacityProviders as Item[]) ?? [], value: (c) => String(c.name), label: (c) => String(c.name) } }] }],
              submit: async (v) => { await callAws(M, "PutClusterCapacityProviders", { cluster: i.clusterName, capacityProviders: v.providers, defaultCapacityProviderStrategy: ((v.providers as string[]) ?? []).slice(0, 1).map((capacityProvider) => ({ capacityProvider, weight: 1 })) }); return "Capacity providers updated." },
            }}
          />
          <SubTable
            title="Container instances"
            model={M}
            operation="ListContainerInstances"
            input={{ cluster: i.clusterName }}
            items={(p) => ((p.containerInstanceArns as string[]) ?? []).map((arn) => ({ arn }))}
            expand={async (rows) => ((await callAws<Item>(M, "DescribeContainerInstances", { cluster: i.clusterName, containerInstances: rows.map((r) => r.arn) })).containerInstances as Item[]) ?? []}
            trackBy={(c) => String(c.containerInstanceArn)}
            columns={[{ id: "id", header: "Container instance", cell: (c) => last(c.containerInstanceArn) }, { id: "ec2", header: "EC2 instance", cell: (c) => dash(c.ec2InstanceId) }, { id: "status", header: "Status", cell: (c) => <Status value={c.status} /> }, { id: "tasks", header: "Running tasks", cell: (c) => dash(c.runningTasksCount) }]}
          />
        </SpaceBetween>
      ),
    },
    { id: "tags", label: "Tags", render: (i) => tags(i.clusterArn) },
  ],
  actions: [
    { id: "insights-on", text: "Turn on Container Insights", enabled: (s) => s.length === 1, run: (s) => callAws(M, "UpdateClusterSettings", { cluster: s[0].clusterName, settings: [{ name: "containerInsights", value: "enabled" }] }), success: () => "Container Insights turned on." },
    { id: "insights-off", text: "Turn off Container Insights", enabled: (s) => s.length === 1, run: (s) => callAws(M, "UpdateClusterSettings", { cluster: s[0].clusterName, settings: [{ name: "containerInsights", value: "disabled" }] }), success: () => "Container Insights turned off." },
  ],
  create: { label: "Create cluster", href: "/ecs/clusters/create" },
  deleteAction: { operation: "DeleteCluster", input: (i) => ({ cluster: i.clusterName }), warning: "You must delete all services and stop all tasks in the cluster first." },
}


function ServicePage({ app, id }: { app: ServiceApp; id: string }) {
  const [cluster, name] = id.split("/")
  return (
    <ServiceDetail app={app} cluster={cluster} name={name} />
  )
}

function ServiceDetail({ app, cluster, name }: { app: ServiceApp; cluster: string; name: string }) {
  const router = useRouter()
  const q = useQuery({ queryKey: ["emulator", "aws", M, "service", cluster, name], queryFn: async () => ob(((await callAws<Item>(M, "DescribeServices", { cluster, services: [name], include: ["TAGS"] })).services as Item[])?.[0]) })
  const s = q.data
  const [edit, setEdit] = useState<string>()
  const act = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); flash.success(msg); await q.refetch() } catch (e) { flash.error(errorMessage(e)) } }
  return (
    <ServiceLayout app={app} breadcrumbs={[{ text: "Clusters", href: "/ecs/clusters" }, { text: cluster, href: `/ecs/clusters/${cluster}` }, { text: name, href: "#" }]}>
      <ContentLayout
        header={
          <Header
            variant="h1"
            actions={s?.serviceName ? (
              <SpaceBetween direction="horizontal" size="xs">
                <Button onClick={() => setEdit(String(s.desiredCount ?? 0))}>Update service</Button>
                <Button onClick={() => void act(() => callAws(M, "UpdateService", { cluster, service: name, forceNewDeployment: true }), "Force new deployment started.")}>Force new deployment</Button>
                <Button onClick={() => void act(async () => { await callAws(M, "DeleteService", { cluster, service: name, force: true }); router.push(`/ecs/clusters/${cluster}`) }, `Service ${name} deleted.`)}>Delete service</Button>
              </SpaceBetween>
            ) : undefined}
          >
            {name}
          </Header>
        }
      >
        {q.isPending ? <StatusIndicator type="loading">Loading</StatusIndicator> : !s?.serviceName ? <Alert type="error" header="Service not found">{name} doesn&apos;t exist in cluster {cluster}.</Alert> : (
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Service overview</Header>}>
              <KeyValuePairs columns={4} items={[
                { label: "Status", value: <Status value={s.status} /> },
                { label: "Desired tasks", value: String(s.desiredCount ?? 0) },
                { label: "Running tasks", value: String(s.runningCount ?? 0) },
                { label: "Pending tasks", value: String(s.pendingCount ?? 0) },
                { label: "Task definition", value: last(s.taskDefinition) },
                { label: "Launch type", value: dash(s.launchType) },
                { label: "Service ARN", value: dash(s.serviceArn) },
                { label: "Created", value: consoleDate(sv(s.createdAt)) },
              ]} />
            </Container>
            <Tabs tabs={[
              {
                id: "deployments",
                label: "Deployments",
                content: (
                  <SubTable title="Deployments" model={M} operation="DescribeServices" input={{ cluster, services: [name], deployments: true }} items={(p) => (ob(((p.services as Item[]) ?? [])[0]).deployments as Item[]) ?? []} trackBy={(d) => String(d.id)} columns={[
                    { id: "id", header: "Deployment ID", cell: (d) => dash(d.id) },
                    { id: "status", header: "Status", cell: (d) => <Status value={d.status} /> },
                    { id: "rollout", header: "Rollout state", cell: (d) => <Status value={d.rolloutState} /> },
                    { id: "def", header: "Task definition", cell: (d) => last(d.taskDefinition) },
                    { id: "tasks", header: "Tasks", cell: (d) => `${d.runningCount ?? 0}/${d.desiredCount ?? 0}` },
                    { id: "updated", header: "Updated", cell: (d) => consoleDate(sv(d.updatedAt)) },
                  ]} />
                ),
              },
              {
                id: "tasks",
                label: "Tasks",
                content: <SubTable title="Tasks" model={M} operation="ListTasks" input={{ cluster, serviceName: name }} items={(p) => ((p.taskArns as string[]) ?? []).map((arn) => ({ arn }))} expand={describeTasks(cluster)} trackBy={(t) => String(t.taskArn)} columns={taskColumns} remove={{ label: "Stop", run: (t) => callAws(M, "StopTask", { cluster, task: t.taskArn }) }} />,
              },
              {
                id: "events",
                label: "Events",
                content: <SubTable title="Events" model={M} operation="DescribeServices" input={{ cluster, services: [name], events: true }} items={(p) => (ob(((p.services as Item[]) ?? [])[0]).events as Item[]) ?? []} trackBy={(e) => String(e.id)} columns={[{ id: "time", header: "Started at", cell: (e) => consoleDate(sv(e.createdAt)) }, { id: "msg", header: "Message", cell: (e) => dash(e.message) }]} />,
              },
              {
                id: "networking",
                label: "Networking",
                content: (
                  <Container header={<Header variant="h2">Network configuration</Header>}>
                    <KeyValuePairs columns={3} items={[{ label: "Subnets", value: ((ob(ob(s.networkConfiguration).awsvpcConfiguration).subnets as string[] | undefined) ?? []).join(", ") || "–" }, { label: "Security groups", value: ((ob(ob(s.networkConfiguration).awsvpcConfiguration).securityGroups as string[] | undefined) ?? []).join(", ") || "–" }, { label: "Public IP", value: dash(ob(ob(s.networkConfiguration).awsvpcConfiguration).assignPublicIp) }]} />
                  </Container>
                ),
              },
              { id: "tags", label: "Tags", content: tags(s.serviceArn) },
            ]} />
          </SpaceBetween>
        )}
        <EditModal visible={edit !== undefined} title="Update service" onDismiss={() => setEdit(undefined)} success={`Service ${name} updated.`} onSave={async () => { await callAws(M, "UpdateService", { cluster, service: name, desiredCount: Number(edit) }); await q.refetch() }}>
          <FormField label="Desired tasks"><Input type="number" value={edit ?? ""} onChange={({ detail }) => setEdit(detail.value)} /></FormField>
        </EditModal>
      </ContentLayout>
    </ServiceLayout>
  )
}

const taskDefinitions: ResourceDef = {
  ...base,
  path: "/ecs/task-definitions",
  title: "Task definitions",
  singular: "task definition",
  description: "A task definition is a blueprint for your application: the containers, images, CPU, memory, and networking that a task uses.",
  operation: "ListTaskDefinitionFamilies",
  input: { status: "ACTIVE" },
  items: (p) => ((p.families as string[]) ?? []).map((family) => ({ family })),
  expand: async (i) => {
    const arns = ((await callAws<Item>(M, "ListTaskDefinitions", { familyPrefix: i.family, sort: "DESC" })).taskDefinitionArns as string[]) ?? []
    return { ...i, latest: arns[0], revisions: arns.length }
  },
  key: (i) => String(i.family),
  display: (i) => String(i.family),
  columns: [col("family", "Task definition", (i) => i.family), col("latest", "Latest revision", (i) => last(i.latest)), col("revisions", "Active revisions", (i) => i.revisions)],
  details: [textField("Family", (i) => i.family), copyField("Latest revision", (i) => i.latest), textField("Active revisions", (i) => i.revisions)],
  tabs: [
    {
      id: "revisions",
      label: "Revisions",
      render: (i) => (
        <SubTable
          title="Revisions"
          model={M}
          operation="ListTaskDefinitions"
          input={{ familyPrefix: i.family, sort: "DESC", status: "ACTIVE" }}
          items={(p) => ((p.taskDefinitionArns as string[]) ?? []).map((arn) => ({ arn }))}
          expand={async (rows) => Promise.all(rows.map(async (r) => ob((await callAws<Item>(M, "DescribeTaskDefinition", { taskDefinition: r.arn })).taskDefinition)))}
          trackBy={(t) => String(t.taskDefinitionArn)}
          columns={[
            { id: "rev", header: "Revision", cell: (t) => <LinkTo href={`/ecs/revision/${encodeURIComponent(String(t.taskDefinitionArn))}`}>{`${t.family}:${t.revision}`}</LinkTo> },
            { id: "status", header: "Status", cell: (t) => <Status value={t.status} /> },
            { id: "compat", header: "Compatibilities", cell: (t) => ((t.requiresCompatibilities as string[] | undefined) ?? []).join(", ") || "–" },
            { id: "size", header: "Task size", cell: (t) => `${t.cpu ?? "–"} CPU, ${t.memory ?? "–"} MiB` },
            { id: "containers", header: "Containers", cell: (t) => ((t.containerDefinitions as Item[] | undefined) ?? []).map((c) => c.name).join(", ") },
            { id: "registered", header: "Registered at", cell: (t) => consoleDate(sv(t.registeredAt)) },
          ]}
          remove={{ label: "Deregister", run: (t) => callAws(M, "DeregisterTaskDefinition", { taskDefinition: t.taskDefinitionArn }) }}
        />
      ),
    },
  ],
  create: { label: "Create new task definition", href: "/ecs/task-definitions/create" },
}

function RevisionPage({ app, arn }: { app: ServiceApp; arn: string }) {
  const q = useQuery({ queryKey: ["emulator", "aws", M, "DescribeTaskDefinition", arn], queryFn: () => callAws<Item>(M, "DescribeTaskDefinition", { taskDefinition: arn, include: ["TAGS"] }) })
  const t = ob(q.data?.taskDefinition)
  return (
    <ServiceLayout app={app} breadcrumbs={[{ text: "Task definitions", href: "/ecs/task-definitions" }, { text: `${t.family ?? ""}:${t.revision ?? ""}`, href: "#" }]}>
      <ContentLayout header={<Header variant="h1">{`${t.family ?? last(arn)}:${t.revision ?? ""}`}</Header>}>
        {q.isPending ? <StatusIndicator type="loading">Loading</StatusIndicator> : (
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Overview</Header>}>
              <KeyValuePairs columns={4} items={[
                { label: "ARN", value: dash(t.taskDefinitionArn) },
                { label: "Status", value: <Status value={t.status} /> },
                { label: "Launch type", value: ((t.requiresCompatibilities as string[] | undefined) ?? []).join(", ") || "–" },
                { label: "Network mode", value: dash(t.networkMode) },
                { label: "Task size", value: `${t.cpu ?? "–"} CPU, ${t.memory ?? "–"} MiB` },
                { label: "Task role", value: dash(t.taskRoleArn) },
                { label: "Task execution role", value: dash(t.executionRoleArn) },
                { label: "Operating system", value: dash(ob(t.runtimePlatform).operatingSystemFamily ?? "LINUX") },
              ]} />
            </Container>
            <SubTable title="Containers" model={M} operation="DescribeTaskDefinition" input={{ taskDefinition: arn }} items={(p) => (ob(p.taskDefinition).containerDefinitions as Item[]) ?? []} trackBy={(c) => String(c.name)} columns={[
              { id: "name", header: "Container name", cell: (c) => dash(c.name) },
              { id: "image", header: "Image", cell: (c) => dash(c.image) },
              { id: "essential", header: "Essential", cell: (c) => (c.essential === false ? "No" : "Yes") },
              { id: "ports", header: "Port mappings", cell: (c) => ((c.portMappings as Item[] | undefined) ?? []).map((m) => `${m.containerPort}/${m.protocol ?? "tcp"}`).join(", ") || "–" },
              { id: "cpu", header: "CPU", cell: (c) => dash(c.cpu) },
              { id: "mem", header: "Memory", cell: (c) => dash(c.memory ?? c.memoryReservation) },
            ]} />
            <Container header={<Header variant="h2">JSON</Header>}><CodeView value={pretty(t)} /></Container>
          </SpaceBetween>
        )}
      </ContentLayout>
    </ServiceLayout>
  )
}

const createCluster: FormSpec = {
  title: "Create cluster",
  sections: [
    { title: "Cluster configuration", fields: [{ id: "name", label: "Cluster name", constraint: "Up to 255 letters, numbers, hyphens, and underscores." }] },
    { title: "Infrastructure", fields: [{ id: "fargate", label: "AWS Fargate (serverless)", type: "toggle", default: true, placeholder: "Use Fargate and Fargate Spot capacity providers" }] },
    { title: "Monitoring", fields: [{ id: "insights", label: "Container Insights", type: "select", default: "disabled", options: [{ value: "disabled", label: "Turned off" }, { value: "enabled", label: "Container Insights" }, { value: "enhanced", label: "Container Insights with enhanced observability" }] }] },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  valid: (v) => /^[A-Za-z0-9_-]{1,255}$/.test(String(v.name)),
  submit: async (v) => {
    await callAws(M, "CreateCluster", { clusterName: v.name, settings: [{ name: "containerInsights", value: v.insights }], ...(v.fargate ? { capacityProviders: ["FARGATE", "FARGATE_SPOT"], defaultCapacityProviderStrategy: [{ capacityProvider: "FARGATE", weight: 1 }] } : {}), tags: tagsOf(v) })
    return `Cluster ${v.name} has been created successfully.`
  },
}

const createTaskDefinition: FormSpec = {
  title: "Create new task definition",
  sections: [
    { title: "Task definition configuration", fields: [{ id: "family", label: "Task definition family", constraint: "Up to 255 letters, numbers, hyphens, and underscores." }] },
    { title: "Infrastructure requirements", fields: [
      { id: "launch", label: "Launch type", type: "select", default: "FARGATE", options: [{ value: "FARGATE", label: "AWS Fargate" }, { value: "EC2", label: "Amazon EC2 instances" }] },
      { id: "os", label: "Operating system/Architecture", type: "select", default: "LINUX/X86_64", options: [{ value: "LINUX/X86_64", label: "Linux/X86_64" }, { value: "LINUX/ARM64", label: "Linux/ARM64" }] },
      { id: "cpu", label: "CPU", type: "select", default: "512", options: [{ value: "256", label: ".25 vCPU" }, { value: "512", label: ".5 vCPU" }, { value: "1024", label: "1 vCPU" }, { value: "2048", label: "2 vCPU" }, { value: "4096", label: "4 vCPU" }] },
      { id: "memory", label: "Memory", type: "select", default: "1024", options: ["512", "1024", "2048", "3072", "4096", "8192"].map((m) => ({ value: m, label: `${Number(m) / 1024} GB` })) },
      { id: "taskRole", label: "Task role", type: "select", optional: true, source: { model: "iam", operation: "ListRoles", items: (p) => (p.Roles as Item[]) ?? [], value: (i) => String(i.Arn), label: (i) => String(i.RoleName) } },
      { id: "execRole", label: "Task execution role", type: "select", optional: true, source: { model: "iam", operation: "ListRoles", items: (p) => (p.Roles as Item[]) ?? [], value: (i) => String(i.Arn), label: (i) => String(i.RoleName) } },
    ] },
    { title: "Container - 1", fields: [
      { id: "name", label: "Name" },
      { id: "image", label: "Image URI", placeholder: "public.ecr.aws/nginx/nginx:latest" },
      { id: "port", label: "Container port", type: "number", optional: true, default: "80" },
      { id: "env", label: "Environment variables", type: "tags" },
    ] },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  submit: async (v) => {
    const [os, arch] = String(v.os).split("/")
    const r = await callAws<Item>(M, "RegisterTaskDefinition", {
      family: v.family,
      requiresCompatibilities: [v.launch],
      networkMode: v.launch === "FARGATE" ? "awsvpc" : "bridge",
      cpu: v.cpu,
      memory: v.memory,
      runtimePlatform: { operatingSystemFamily: os, cpuArchitecture: arch },
      ...(sv(v.taskRole) ? { taskRoleArn: v.taskRole } : {}),
      ...(sv(v.execRole) ? { executionRoleArn: v.execRole } : {}),
      containerDefinitions: [{ name: v.name, image: v.image, essential: true, ...(sv(v.port) ? { portMappings: [{ containerPort: Number(v.port), protocol: "tcp" }] } : {}), environment: ((v.env as { Key: string; Value?: string }[]) ?? []).filter((e) => e.Key).map((e) => ({ name: e.Key, value: e.Value ?? "" })) }],
      tags: tagsOf(v),
    })
    return `Task definition ${ob(r.taskDefinition).family}:${ob(r.taskDefinition).revision} has been successfully created.`
  },
}

const accountSettings: ResourceDef = {
  ...base,
  path: "/ecs/account-settings",
  title: "Account settings",
  singular: "account setting",
  description: "Account settings control opt-in features for this account and Region.",
  operation: "ListAccountSettings",
  input: { effectiveSettings: true },
  items: (p) => (p.settings as Item[]) ?? [],
  key: (i) => String(i.name),
  noDetailPage: true,
  columns: [col("name", "Setting", (i) => i.name), col("value", "Value", (i) => i.value), col("type", "Type", (i) => i.type)],
  details: [],
  actions: [
    { id: "enable", text: "Turn on", enabled: (s) => s.length === 1, run: (s) => callAws(M, "PutAccountSetting", { name: s[0].name, value: "enabled" }), success: () => "Setting turned on." },
    { id: "disable", text: "Turn off", enabled: (s) => s.length === 1, run: (s) => callAws(M, "PutAccountSetting", { name: s[0].name, value: "disabled" }), success: () => "Setting turned off." },
  ],
}

export const ecsApp: ServiceApp = {
  id: "ecs",
  name: "Amazon Elastic Container Service",
  home: "/ecs/clusters",
  nav: [
    { type: "link", text: "Clusters", href: "/ecs/clusters" },
    { type: "link", text: "Namespaces", href: "/servicediscovery/namespaces" },
    { type: "link", text: "Task definitions", href: "/ecs/task-definitions" },
    { type: "link", text: "Account settings", href: "/ecs/account-settings" },
    { type: "divider" },
    { type: "link", text: "Amazon ECR", href: "/ecr" },
    { type: "link", text: "AWS Batch", href: "/batch" },
  ],
  activeHref: (parts) => (parts[1] === "services" ? "/ecs/clusters" : parts[1] === "revision" ? "/ecs/task-definitions" : `/ecs/${parts[1] ?? "clusters"}`),
  defs: { clusters, "task-definitions": taskDefinitions, "account-settings": accountSettings },
  creates: { clusters: createCluster, "task-definitions": createTaskDefinition },
  pages: { services: (id) => <ServicePage app={ecsApp} id={id ?? ""} />, revision: (id) => <RevisionPage app={ecsApp} arn={id ?? ""} /> },
  dashboard: () => <CountDashboard app={ecsApp} title="Amazon ECS" description="Run containers on AWS." sections={["clusters", "task-definitions"]} />,
}

export function EcsApp({ path }: { path: string[] }) {
  return <ServiceRouter app={ecsApp} path={path.length ? path : ["clusters"]} />
}
