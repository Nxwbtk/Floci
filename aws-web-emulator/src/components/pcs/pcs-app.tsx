"use client"

import { col, copyField, dateCol, dateField, MapTags, ob, ServiceRouter, Status, stateCol, stateField, SubTable, sv, tagMap, textField, token, type FormSpec, type ServiceApp, type Values } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "pcs"
const base = { tagResource: false, model: M, linkColumn: 0 } as const
const tagsOf = (v: Values) => { const t = tagMap((v.tags as { Key: string; Value?: string }[]) ?? []); return Object.keys(t).length ? t : undefined }
const subnetSource = { model: "ec2", operation: "DescribeSubnets", items: (p: Item) => (p.Subnets as Item[]) ?? [], value: (i: Item) => String(i.SubnetId), label: (i: Item) => String(i.SubnetId), description: (i: Item) => `${i.VpcId} · ${i.AvailabilityZone}` }
const sgSource = { model: "ec2", operation: "DescribeSecurityGroups", items: (p: Item) => (p.SecurityGroups as Item[]) ?? [], value: (i: Item) => String(i.GroupId), label: (i: Item) => String(i.GroupName), description: (i: Item) => String(i.GroupId) }

function nodeGroups(cluster: string) {
  return (
    <SubTable
      title="Compute node groups"
      description="Compute node groups are sets of EC2 instances that run your jobs or give users login access."
      model={M}
      operation="ListComputeNodeGroups"
      input={{ clusterIdentifier: cluster }}
      items={(p) => (p.computeNodeGroups as Item[]) ?? []}
      expand={(rows) => Promise.all(rows.map(async (r) => ob((await callAws<Item>(M, "GetComputeNodeGroup", { clusterIdentifier: cluster, computeNodeGroupIdentifier: r.id })).computeNodeGroup)))}
      trackBy={(g) => String(g.id)}
      columns={[
        { id: "name", header: "Name", cell: (g) => dash(g.name) },
        { id: "id", header: "ID", cell: (g) => dash(g.id) },
        { id: "status", header: "Status", cell: (g) => <Status value={g.status} /> },
        { id: "types", header: "Instance types", cell: (g) => ((g.instanceConfigs as Item[] | undefined) ?? []).map((c) => c.instanceType).join(", ") || "–" },
        { id: "scaling", header: "Min / max", cell: (g) => `${ob(g.scalingConfiguration).minInstanceCount ?? 0} / ${ob(g.scalingConfiguration).maxInstanceCount ?? 0}` },
        { id: "purchase", header: "Purchase option", cell: (g) => dash(g.purchaseOption) },
      ]}
      create={{
        title: "Create compute node group",
        sections: [{ title: "Compute node group setup", fields: [
          { id: "name", label: "Compute node group name" },
          { id: "lt", label: "EC2 launch template", type: "select", source: { model: "ec2", operation: "DescribeLaunchTemplates", items: (p) => (p.LaunchTemplates as Item[]) ?? [], value: (i) => String(i.LaunchTemplateId), label: (i) => String(i.LaunchTemplateName) } },
          { id: "profile", label: "IAM instance profile", type: "select", source: { model: "iam", operation: "ListInstanceProfiles", items: (p) => (p.InstanceProfiles as Item[]) ?? [], value: (i) => String(i.Arn), label: (i) => String(i.InstanceProfileName) } },
          { id: "subnets", label: "Subnets", type: "multiselect", source: subnetSource },
          { id: "types", label: "Instance types", type: "multiselect", default: ["c6i.xlarge"], options: ["c6i.xlarge", "c6i.2xlarge", "hpc7a.48xlarge", "m6i.xlarge", "t3.medium"].map((t) => ({ value: t, label: t })) },
          { id: "min", label: "Minimum instances", type: "number", default: "0" },
          { id: "max", label: "Maximum instances", type: "number", default: "4" },
          { id: "purchase", label: "Purchase option", type: "select", default: "ONDEMAND", options: [{ value: "ONDEMAND", label: "On-Demand" }, { value: "SPOT", label: "Spot" }] },
        ] }],
        submit: async (v) => {
          await callAws(M, "CreateComputeNodeGroup", { clusterIdentifier: cluster, computeNodeGroupName: v.name, customLaunchTemplate: { id: v.lt, version: "$Latest" }, iamInstanceProfileArn: v.profile, subnetIds: v.subnets, instanceConfigs: ((v.types as string[]) ?? []).map((instanceType) => ({ instanceType })), scalingConfiguration: { minInstanceCount: Number(v.min), maxInstanceCount: Number(v.max) }, purchaseOption: v.purchase, clientToken: token() })
          return `Compute node group ${v.name} is being created.`
        },
      }}
      remove={{ run: (g) => callAws(M, "DeleteComputeNodeGroup", { clusterIdentifier: cluster, computeNodeGroupIdentifier: g.id }) }}
    />
  )
}

function queues(cluster: string) {
  return (
    <SubTable
      title="Queues"
      description="Queues receive jobs and send them to compute node groups."
      model={M}
      operation="ListQueues"
      input={{ clusterIdentifier: cluster }}
      items={(p) => (p.queues as Item[]) ?? []}
      expand={(rows) => Promise.all(rows.map(async (r) => ob((await callAws<Item>(M, "GetQueue", { clusterIdentifier: cluster, queueIdentifier: r.id })).queue)))}
      trackBy={(q) => String(q.id)}
      columns={[
        { id: "name", header: "Name", cell: (q) => dash(q.name) },
        { id: "id", header: "ID", cell: (q) => dash(q.id) },
        { id: "status", header: "Status", cell: (q) => <Status value={q.status} /> },
        { id: "groups", header: "Compute node groups", cell: (q) => ((q.computeNodeGroupConfigurations as Item[] | undefined) ?? []).map((c) => c.computeNodeGroupId).join(", ") || "–" },
        { id: "created", header: "Created", cell: (q) => consoleDate(sv(q.createdAt)) },
      ]}
      create={{
        title: "Create queue",
        sections: [{ title: "Queue setup", fields: [
          { id: "name", label: "Queue name" },
          { id: "groups", label: "Compute node groups", type: "multiselect", source: { model: M, operation: "ListComputeNodeGroups", input: { clusterIdentifier: cluster }, items: (p) => (p.computeNodeGroups as Item[]) ?? [], value: (g) => String(g.id), label: (g) => String(g.name) } },
        ] }],
        submit: async (v) => { await callAws(M, "CreateQueue", { clusterIdentifier: cluster, queueName: v.name, computeNodeGroupConfigurations: ((v.groups as string[]) ?? []).map((computeNodeGroupId) => ({ computeNodeGroupId })), clientToken: token() }); return `Queue ${v.name} is being created.` },
      }}
      remove={{ run: (q) => callAws(M, "DeleteQueue", { clusterIdentifier: cluster, queueIdentifier: q.id }) }}
    />
  )
}

const clusters: ResourceDef = {
  ...base,
  path: "/pcs/clusters",
  title: "Clusters",
  singular: "cluster",
  description: "AWS Parallel Computing Service clusters run Slurm to schedule and orchestrate HPC workloads.",
  operation: "ListClusters",
  items: (p) => (p.clusters as Item[]) ?? [],
  expand: async (i) => ob((await callAws<Item>(M, "GetCluster", { clusterIdentifier: i.id })).cluster),
  key: (i) => String(i.name),
  display: (i) => String(i.name),
  columns: [col("name", "Name", (i) => i.name), col("id", "ID", (i) => i.id), stateCol("status"), col("scheduler", "Scheduler", (i) => `${ob(i.scheduler).type ?? ""} ${ob(i.scheduler).version ?? ""}`), col("size", "Size", (i) => i.size), dateCol("created", "Created", "createdAt")],
  details: [
    textField("Name", (i) => i.name),
    copyField("Cluster ID", (i) => i.id),
    copyField("ARN", (i) => i.arn),
    stateField("Status", "status"),
    textField("Scheduler", (i) => `${ob(i.scheduler).type ?? ""} ${ob(i.scheduler).version ?? ""}`),
    textField("Size", (i) => i.size),
    textField("Subnets", (i) => ob(i.networking).subnetIds),
    textField("Security groups", (i) => ob(i.networking).securityGroupIds),
    textField("Endpoints", (i) => ((i.endpoints as Item[] | undefined) ?? []).map((e) => `${e.type} ${e.privateIpAddress}:${e.port}`)),
    textField("Slurm configuration", (i) => ((ob(i.slurmConfiguration).slurmCustomSettings as Item[] | undefined) ?? []).map((s) => `${s.parameterName}=${s.parameterValue}`)),
    dateField("Created", "createdAt"),
    dateField("Modified", "modifiedAt"),
  ],
  tabs: [
    { id: "nodegroups", label: "Compute node groups", render: (i) => nodeGroups(String(i.id)) },
    { id: "queues", label: "Queues", render: (i) => queues(String(i.id)) },
    { id: "tags", label: "Tags", render: (i) => <MapTags model={M} arn={String(i.arn)} /> },
  ],
  create: { label: "Create cluster", href: "/pcs/clusters/create" },
  deleteAction: { operation: "DeleteCluster", input: (i) => ({ clusterIdentifier: i.id }), warning: "Delete the cluster's queues and compute node groups first." },
}

const createCluster: FormSpec = {
  title: "Create cluster",
  sections: [
    { title: "Cluster setup", fields: [
      { id: "name", label: "Cluster name" },
      { id: "version", label: "Slurm version", type: "select", default: "24.11", options: ["25.05", "24.11", "24.05"].map((v) => ({ value: v, label: `Slurm ${v}` })) },
      { id: "size", label: "Controller size", type: "select", default: "SMALL", options: [{ value: "SMALL", label: "Small (up to 32 instances, 256 jobs)" }, { value: "MEDIUM", label: "Medium (up to 512 instances, 8,192 jobs)" }, { value: "LARGE", label: "Large (up to 2,048 instances, 16,384 jobs)" }] },
    ] },
    { title: "Networking", fields: [{ id: "subnets", label: "Subnet", type: "multiselect", source: subnetSource }, { id: "sgs", label: "Security groups", type: "multiselect", source: sgSource }] },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  submit: async (v) => {
    await callAws(M, "CreateCluster", { clusterName: v.name, scheduler: { type: "SLURM", version: v.version }, size: v.size, networking: { subnetIds: v.subnets, securityGroupIds: v.sgs }, tags: tagsOf(v), clientToken: token() })
    return `Cluster ${v.name} is being created.`
  },
}

export const pcsApp: ServiceApp = {
  id: "pcs",
  name: "AWS Parallel Computing Service",
  home: "/pcs/clusters",
  nav: [{ type: "link", text: "Clusters", href: "/pcs/clusters" }],
  defs: { clusters },
  creates: { clusters: createCluster },
}

export function PcsApp({ path }: { path: string[] }) {
  return <ServiceRouter app={pcsApp} path={path.length ? path : ["clusters"]} />
}
