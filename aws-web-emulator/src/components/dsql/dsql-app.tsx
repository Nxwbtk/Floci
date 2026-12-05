"use client"

import { col, copyField, dateCol, dateField, JsonDocPanel, MapTags, ob, ServiceRouter, Status, stateCol, stateField, SubTable, sv, tagMap, textField, token, type FormSpec, type ServiceApp, type Values } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "dsql"
const base = { tagResource: false, model: M, linkColumn: 0 } as const
const tagsOf = (v: Values) => tagMap((v.tags as { Key: string; Value?: string }[]) ?? [])
const nameOf = (i: Item) => String(ob(i.tags).Name ?? i.identifier)

const clusters: ResourceDef = {
  ...base,
  path: "/dsql/clusters",
  title: "Clusters",
  singular: "cluster",
  description: "Aurora DSQL is a serverless, distributed SQL database with active-active high availability.",
  operation: "ListClusters",
  items: (p) => (p.clusters as Item[]) ?? [],
  expand: async (i) => {
    const c = await callAws<Item>(M, "GetCluster", { identifier: i.identifier })
    const t = await callAws<Item>(M, "ListTagsForResource", { resourceArn: i.arn }).catch(() => ({}) as Item)
    return { ...c, tags: t.tags }
  },
  key: (i) => String(i.identifier),
  display: nameOf,
  columns: [col("name", "Name", nameOf), col("id", "Cluster ID", (i) => i.identifier), stateCol("status"), col("endpoint", "Endpoint", (i) => i.endpoint), col("region", "Peered Regions", (i) => ((ob(i.multiRegionProperties).clusters as string[] | undefined) ?? []).length || "Single-Region"), dateCol("created", "Created", "creationTime")],
  details: [
    textField("Name", nameOf),
    copyField("Cluster ID", (i) => i.identifier),
    copyField("ARN", (i) => i.arn),
    stateField("Status", "status"),
    copyField("Endpoint", (i) => i.endpoint),
    textField("Deletion protection", (i) => (i.deletionProtectionEnabled ? "Enabled" : "Disabled")),
    textField("Encryption", (i) => `${ob(i.encryptionDetails).encryptionType ?? "–"} (${ob(i.encryptionDetails).encryptionStatus ?? "–"})`),
    textField("Witness Region", (i) => ob(i.multiRegionProperties).witnessRegion),
    textField("Peered clusters", (i) => ob(i.multiRegionProperties).clusters),
    dateField("Created", "creationTime"),
  ],
  tabs: [
    {
      id: "connect",
      label: "Connect",
      render: (i) => (
        <SubTable title="Connection details" model={M} operation="GetVpcEndpointServiceName" input={{ identifier: i.identifier }} items={(p) => [{ endpoint: i.endpoint, service: p.serviceName, user: "admin", db: "postgres" }]} trackBy={() => "conn"} columns={[{ id: "endpoint", header: "Endpoint (host)", cell: (c) => dash(c.endpoint) }, { id: "db", header: "Database", cell: (c) => dash(c.db) }, { id: "user", header: "User", cell: (c) => dash(c.user) }, { id: "service", header: "PrivateLink service name", cell: (c) => dash(c.service) }]} />
      ),
    },
    {
      id: "streams",
      label: "Change data streams",
      render: (i) => (
        <SubTable
          title="Streams"
          description="Send change data from the cluster to an Amazon Kinesis data stream."
          model={M}
          operation="ListStreams"
          input={{ clusterIdentifier: i.identifier }}
          items={(p) => (p.streams as Item[]) ?? []}
          expand={(rows) => Promise.all(rows.map(async (r) => ({ ...r, ...(await callAws<Item>(M, "GetStream", { clusterIdentifier: i.identifier, streamIdentifier: r.identifier ?? r.streamIdentifier })) })))}
          trackBy={(s) => String(s.identifier ?? s.streamIdentifier)}
          columns={[
            { id: "id", header: "Stream ID", cell: (s) => dash(s.identifier ?? s.streamIdentifier) },
            { id: "status", header: "Status", cell: (s) => <Status value={s.status} /> },
            { id: "target", header: "Kinesis stream", cell: (s) => dash(ob(ob(s.targetDefinition).kinesis).streamArn) },
            { id: "format", header: "Format", cell: (s) => dash(s.format) },
            { id: "ordering", header: "Ordering", cell: (s) => dash(s.ordering) },
            { id: "created", header: "Created", cell: (s) => consoleDate(sv(s.creationTime)) },
          ]}
          create={{
            title: "Create stream",
            sections: [{ title: "Stream", fields: [
              { id: "stream", label: "Kinesis data stream ARN", placeholder: "arn:aws:kinesis:ap-southeast-7:000000000000:stream/my-stream" },
              { id: "role", label: "IAM role", type: "select", source: { model: "iam", operation: "ListRoles", items: (p) => (p.Roles as Item[]) ?? [], value: (r) => String(r.Arn), label: (r) => String(r.RoleName) } },
              { id: "ordering", label: "Ordering", type: "select", default: "ORDERED", options: [{ value: "ORDERED", label: "Ordered" }, { value: "UNORDERED", label: "Unordered" }] },
            ] }],
            submit: async (v) => { await callAws(M, "CreateStream", { clusterIdentifier: i.identifier, targetDefinition: { kinesis: { streamArn: v.stream, roleArn: v.role } }, ordering: v.ordering, format: "JSON", clientToken: token() }); return "Stream is being created." },
          }}
          remove={{ run: (s) => callAws(M, "DeleteStream", { clusterIdentifier: i.identifier, streamIdentifier: s.identifier ?? s.streamIdentifier }) }}
        />
      ),
    },
    {
      id: "policy",
      label: "Resource-based policy",
      render: (i) => (
        <JsonDocPanel
          title="Cluster policy"
          description="A resource-based policy controls access to the cluster, for example to restrict connections to a VPC endpoint."
          id={`dsql-policy-${i.identifier}`}
          load={async () => sv((await callAws<Item>(M, "GetClusterPolicy", { identifier: i.identifier }).catch(() => ({}) as Item)).policy)}
          save={(policy) => callAws(M, "PutClusterPolicy", { identifier: i.identifier, policy })}
          remove={() => callAws(M, "DeleteClusterPolicy", { identifier: i.identifier })}
        />
      ),
    },
    { id: "tags", label: "Tags", render: (i) => <MapTags model={M} arn={String(i.arn)} /> },
  ],
  actions: [
    { id: "protect", text: "Turn on deletion protection", enabled: (s) => s.length === 1 && !s[0].deletionProtectionEnabled, run: (s) => callAws(M, "UpdateCluster", { identifier: s[0].identifier, deletionProtectionEnabled: true }), success: () => "Deletion protection turned on." },
    { id: "unprotect", text: "Turn off deletion protection", enabled: (s) => s.length === 1 && Boolean(s[0].deletionProtectionEnabled), run: (s) => callAws(M, "UpdateCluster", { identifier: s[0].identifier, deletionProtectionEnabled: false }), success: () => "Deletion protection turned off." },
  ],
  create: { label: "Create cluster", href: "/dsql/clusters/create" },
  deleteAction: { operation: "DeleteCluster", input: (i) => ({ identifier: i.identifier }), warning: "Turn off deletion protection before you delete the cluster." },
}

const createCluster: FormSpec = {
  title: "Create cluster",
  sections: [
    { title: "Cluster settings", fields: [
      { id: "name", label: "Name", optional: true, description: "Added as the Name tag." },
      { id: "type", label: "Configuration", type: "select", default: "single", options: [{ value: "single", label: "Single-Region" }, { value: "multi", label: "Multi-Region", description: "Peer with clusters in other Regions and a witness Region." }] },
      { id: "witness", label: "Witness Region", type: "select", default: "ap-southeast-1", show: (v) => v.type === "multi", options: ["ap-southeast-1", "ap-northeast-1", "us-east-1", "us-west-2", "eu-west-1"].map((r) => ({ value: r, label: r })) },
      { id: "protection", label: "Deletion protection", type: "toggle", default: true },
    ] },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  submit: async (v) => {
    const tags = { ...tagsOf(v), ...(sv(v.name) ? { Name: String(v.name) } : {}) }
    const r = await callAws<Item>(M, "CreateCluster", { deletionProtectionEnabled: Boolean(v.protection), ...(Object.keys(tags).length ? { tags } : {}), ...(v.type === "multi" ? { multiRegionProperties: { witnessRegion: v.witness } } : {}), clientToken: token() })
    return `Cluster ${r.identifier} is being created.`
  },
}

export const dsqlApp: ServiceApp = {
  id: "dsql",
  name: "Aurora DSQL",
  home: "/dsql/clusters",
  nav: [{ type: "link", text: "Clusters", href: "/dsql/clusters" }],
  defs: { clusters },
  creates: { clusters: createCluster },
}

export function DsqlApp({ path }: { path: string[] }) {
  return <ServiceRouter app={dsqlApp} path={path.length ? path : ["clusters"]} />
}
