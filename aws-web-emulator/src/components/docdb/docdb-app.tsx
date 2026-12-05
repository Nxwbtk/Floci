"use client"

import { col, copyField, CountDashboard, dateCol, dateField, LinkTo, MapTags, ob, ServiceRouter, Status, stateCol, stateField, SubTable, sv, tagMap, textField, type FormSpec, type ServiceApp, type Values } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "docdb"
const E = "docdbelastic"
const base = { tagResource: false, model: M, linkColumn: 0 } as const
const tagsOf = (v: Values) => { const t = tagMap((v.tags as { Key: string; Value?: string }[]) ?? []); return Object.keys(t).length ? t : undefined }
const instanceClasses = ["db.t3.medium", "db.t4g.medium", "db.r5.large", "db.r6g.large", "db.r6g.xlarge"].map((c) => ({ value: c, label: c }))

const clusters: ResourceDef = {
  ...base,
  path: "/docdb/clusters",
  title: "Clusters",
  singular: "cluster",
  description: "Amazon DocumentDB instance-based clusters.",
  operation: "DescribeDBClusters",
  input: { Filters: [{ Name: "engine", Values: ["docdb"] }] },
  items: (p) => ((p.DBClusters as Item[]) ?? []).filter((c) => c.Engine === "docdb"),
  key: (i) => String(i.DBClusterIdentifier),
  display: (i) => String(i.DBClusterIdentifier),
  columns: [col("id", "Cluster identifier", (i) => i.DBClusterIdentifier), stateCol("Status"), col("engine", "Engine version", (i) => i.EngineVersion), col("instances", "Instances", (i) => ((i.DBClusterMembers as unknown[] | undefined) ?? []).length), col("endpoint", "Cluster endpoint", (i) => i.Endpoint), dateCol("created", "Created", "ClusterCreateTime")],
  details: [
    textField("Cluster identifier", (i) => i.DBClusterIdentifier),
    copyField("ARN", (i) => i.DBClusterArn),
    stateField("Status", "Status"),
    copyField("Cluster endpoint", (i) => i.Endpoint),
    copyField("Reader endpoint", (i) => i.ReaderEndpoint),
    textField("Port", (i) => i.Port),
    textField("Engine version", (i) => i.EngineVersion),
    textField("Master username", (i) => i.MasterUsername),
    textField("Subnet group", (i) => i.DBSubnetGroup),
    textField("Security groups", (i) => ((i.VpcSecurityGroups as Item[] | undefined) ?? []).map((g) => g.VpcSecurityGroupId)),
    textField("Cluster parameter group", (i) => i.DBClusterParameterGroup),
    textField("Backup retention period", (i) => `${i.BackupRetentionPeriod ?? 1} days`),
    textField("Encryption", (i) => (i.StorageEncrypted ? "Enabled" : "Disabled")),
    textField("Deletion protection", (i) => (i.DeletionProtection ? "Enabled" : "Disabled")),
    dateField("Created", "ClusterCreateTime"),
  ],
  tabs: [
    {
      id: "instances",
      label: "Instances",
      render: (i) => (
        <SubTable
          title="Instances"
          model={M}
          operation="DescribeDBInstances"
          input={{ Filters: [{ Name: "db-cluster-id", Values: [i.DBClusterIdentifier] }] }}
          items={(p) => ((p.DBInstances as Item[]) ?? []).filter((x) => x.DBClusterIdentifier === i.DBClusterIdentifier)}
          trackBy={(x) => String(x.DBInstanceIdentifier)}
          columns={[
            { id: "id", header: "Instance identifier", cell: (x) => <LinkTo href={`/docdb/instances/${x.DBInstanceIdentifier}`}>{String(x.DBInstanceIdentifier)}</LinkTo> },
            { id: "role", header: "Role", cell: (x) => (((i.DBClusterMembers as Item[] | undefined) ?? []).find((m) => m.DBInstanceIdentifier === x.DBInstanceIdentifier)?.IsClusterWriter ? "Primary" : "Replica") },
            { id: "status", header: "Status", cell: (x) => <Status value={x.DBInstanceStatus} /> },
            { id: "class", header: "Instance class", cell: (x) => dash(x.DBInstanceClass) },
            { id: "az", header: "Availability Zone", cell: (x) => dash(x.AvailabilityZone) },
          ]}
          create={{
            title: "Add instance",
            sections: [{ title: "Instance", fields: [{ id: "id", label: "Instance identifier", default: `${i.DBClusterIdentifier}-${Date.now() % 1000}` }, { id: "class", label: "Instance class", type: "select", default: "db.t3.medium", options: instanceClasses }] }],
            submit: async (v) => { await callAws(M, "CreateDBInstance", { DBInstanceIdentifier: v.id, DBClusterIdentifier: i.DBClusterIdentifier, Engine: "docdb", DBInstanceClass: v.class }); return `Adding instance ${v.id}.` },
          }}
          remove={{ run: (x) => callAws(M, "DeleteDBInstance", { DBInstanceIdentifier: x.DBInstanceIdentifier }) }}
        />
      ),
    },
    {
      id: "snapshots",
      label: "Snapshots",
      render: (i) => <SubTable title="Snapshots" model={M} operation="DescribeDBClusterSnapshots" input={{ DBClusterIdentifier: i.DBClusterIdentifier }} items={(p) => (p.DBClusterSnapshots as Item[]) ?? []} trackBy={(s) => String(s.DBClusterSnapshotIdentifier)} columns={[{ id: "id", header: "Snapshot", cell: (s) => dash(s.DBClusterSnapshotIdentifier) }, { id: "type", header: "Type", cell: (s) => dash(s.SnapshotType) }, { id: "status", header: "Status", cell: (s) => <Status value={s.Status} /> }, { id: "time", header: "Created", cell: (s) => consoleDate(sv(s.SnapshotCreateTime)) }]} />,
    },
  ],
  actions: [
    { id: "protect", text: "Turn on deletion protection", enabled: (s) => s.length === 1 && !s[0].DeletionProtection, run: (s) => callAws(M, "ModifyDBCluster", { DBClusterIdentifier: s[0].DBClusterIdentifier, DeletionProtection: true, ApplyImmediately: true }), success: () => "Deletion protection turned on." },
    { id: "unprotect", text: "Turn off deletion protection", enabled: (s) => s.length === 1 && Boolean(s[0].DeletionProtection), run: (s) => callAws(M, "ModifyDBCluster", { DBClusterIdentifier: s[0].DBClusterIdentifier, DeletionProtection: false, ApplyImmediately: true }), success: () => "Deletion protection turned off." },
  ],
  create: { label: "Create", href: "/docdb/clusters/create" },
  deleteAction: { operation: "DeleteDBCluster", input: (i) => ({ DBClusterIdentifier: i.DBClusterIdentifier, SkipFinalSnapshot: true }), warning: "Delete the cluster's instances first." },
}

const instances: ResourceDef = {
  ...base,
  path: "/docdb/instances",
  title: "Instances",
  singular: "instance",
  operation: "DescribeDBInstances",
  items: (p) => ((p.DBInstances as Item[]) ?? []).filter((x) => x.Engine === "docdb"),
  key: (i) => String(i.DBInstanceIdentifier),
  display: (i) => String(i.DBInstanceIdentifier),
  columns: [col("id", "Instance identifier", (i) => i.DBInstanceIdentifier), stateCol("DBInstanceStatus"), col("cluster", "Cluster", (i) => i.DBClusterIdentifier), col("class", "Instance class", (i) => i.DBInstanceClass)],
  details: [textField("Instance identifier", (i) => i.DBInstanceIdentifier), copyField("ARN", (i) => i.DBInstanceArn), stateField("Status", "DBInstanceStatus"), textField("Cluster", (i) => i.DBClusterIdentifier), textField("Instance class", (i) => i.DBInstanceClass), copyField("Endpoint", (i) => ob(i.Endpoint).Address), textField("Port", (i) => ob(i.Endpoint).Port), textField("Availability Zone", (i) => i.AvailabilityZone), textField("Engine version", (i) => i.EngineVersion), dateField("Created", "InstanceCreateTime")],
  deleteAction: { operation: "DeleteDBInstance", input: (i) => ({ DBInstanceIdentifier: i.DBInstanceIdentifier }) },
}

const elastic: ResourceDef = {
  ...base,
  model: E,
  path: "/docdb/elastic-clusters",
  title: "Elastic clusters",
  singular: "elastic cluster",
  description: "Elastic clusters scale to millions of reads and writes per second with sharding.",
  operation: "ListClusters",
  items: (p) => (p.clusters as Item[]) ?? [],
  expand: async (i) => ob((await callAws<Item>(E, "GetCluster", { clusterArn: i.clusterArn })).cluster),
  key: (i) => String(i.clusterName),
  display: (i) => String(i.clusterName),
  columns: [col("name", "Cluster name", (i) => i.clusterName), stateCol("status"), col("shards", "Shards", (i) => i.shardCount), col("capacity", "Shard capacity (vCPUs)", (i) => i.shardCapacity), col("endpoint", "Endpoint", (i) => i.clusterEndpoint), dateCol("created", "Created", "createTime")],
  details: [textField("Cluster name", (i) => i.clusterName), copyField("ARN", (i) => i.clusterArn), stateField("Status", "status"), copyField("Endpoint", (i) => i.clusterEndpoint), textField("Admin user", (i) => i.adminUserName), textField("Authentication", (i) => i.authType), textField("Shards", (i) => i.shardCount), textField("Shard capacity (vCPUs)", (i) => i.shardCapacity), textField("Shard instances", (i) => i.shardInstanceCount), textField("Subnets", (i) => i.subnetIds), textField("Security groups", (i) => i.vpcSecurityGroupIds), textField("Backup retention", (i) => `${i.backupRetentionPeriod ?? "–"} days`), dateField("Created", "createTime")],
  tabs: [
    {
      id: "snapshots",
      label: "Snapshots",
      render: (i) => (
        <SubTable
          title="Snapshots"
          model={E}
          operation="ListClusterSnapshots"
          input={{ clusterArn: i.clusterArn }}
          items={(p) => (p.snapshots as Item[]) ?? []}
          trackBy={(s) => String(s.snapshotArn)}
          columns={[{ id: "name", header: "Snapshot", cell: (s) => dash(s.snapshotName) }, { id: "status", header: "Status", cell: (s) => <Status value={s.status} /> }, { id: "time", header: "Created", cell: (s) => consoleDate(sv(s.snapshotCreationTime)) }]}
          create={{ title: "Create snapshot", sections: [{ title: "Snapshot", fields: [{ id: "name", label: "Snapshot name", default: `${i.clusterName}-snapshot` }] }], submit: async (v) => { await callAws(E, "CreateClusterSnapshot", { clusterArn: i.clusterArn, snapshotName: v.name }); return `Snapshot ${v.name} is being created.` } }}
          actions={[{ label: "Restore", run: (s) => callAws(E, "RestoreClusterFromSnapshot", { snapshotArn: s.snapshotArn, clusterName: `${i.clusterName}-restored-${Date.now() % 1000}` }) }]}
          remove={{ run: (s) => callAws(E, "DeleteClusterSnapshot", { snapshotArn: s.snapshotArn }) }}
        />
      ),
    },
    { id: "tags", label: "Tags", render: (i) => <MapTags model={E} arn={String(i.clusterArn)} /> },
  ],
  actions: [
    { id: "stop", text: "Stop", enabled: (s) => s.length === 1 && s[0].status === "ACTIVE", run: (s) => callAws(E, "StopCluster", { clusterArn: s[0].clusterArn }), success: () => "Stopping elastic cluster." },
    { id: "start", text: "Start", enabled: (s) => s.length === 1 && s[0].status === "STOPPED", run: (s) => callAws(E, "StartCluster", { clusterArn: s[0].clusterArn }), success: () => "Starting elastic cluster." },
  ],
  create: { label: "Create", href: "/docdb/clusters/create" },
  deleteAction: { operation: "DeleteCluster", input: (i) => ({ clusterArn: i.clusterArn }) },
}

const snapshots: ResourceDef = {
  ...base,
  path: "/docdb/snapshots",
  title: "Snapshots",
  singular: "snapshot",
  operation: "DescribeDBClusterSnapshots",
  items: (p) => ((p.DBClusterSnapshots as Item[]) ?? []).filter((s) => s.Engine === "docdb"),
  key: (i) => String(i.DBClusterSnapshotIdentifier),
  display: (i) => String(i.DBClusterSnapshotIdentifier),
  columns: [col("id", "Snapshot", (i) => i.DBClusterSnapshotIdentifier), col("cluster", "Cluster", (i) => i.DBClusterIdentifier), stateCol("Status"), col("type", "Type", (i) => i.SnapshotType), dateCol("time", "Created", "SnapshotCreateTime")],
  details: [textField("Snapshot", (i) => i.DBClusterSnapshotIdentifier), copyField("ARN", (i) => i.DBClusterSnapshotArn), textField("Cluster", (i) => i.DBClusterIdentifier), stateField("Status", "Status"), textField("Type", (i) => i.SnapshotType), textField("Engine version", (i) => i.EngineVersion), dateField("Created", "SnapshotCreateTime")],
  actions: [{ id: "copy", text: "Copy", enabled: (s) => s.length === 1, run: (s) => callAws(M, "CopyDBClusterSnapshot", { SourceDBClusterSnapshotIdentifier: s[0].DBClusterSnapshotIdentifier, TargetDBClusterSnapshotIdentifier: `${s[0].DBClusterSnapshotIdentifier}-copy` }), success: () => "Copying snapshot." }],
  deleteAction: { operation: "DeleteDBClusterSnapshot", input: (i) => ({ DBClusterSnapshotIdentifier: i.DBClusterSnapshotIdentifier }) },
}

const subnetGroups: ResourceDef = {
  ...base,
  path: "/docdb/subnet-groups",
  title: "Subnet groups",
  singular: "subnet group",
  operation: "DescribeDBSubnetGroups",
  items: (p) => (p.DBSubnetGroups as Item[]) ?? [],
  key: (i) => String(i.DBSubnetGroupName),
  display: (i) => String(i.DBSubnetGroupName),
  columns: [col("name", "Name", (i) => i.DBSubnetGroupName), col("desc", "Description", (i) => i.DBSubnetGroupDescription), stateCol("SubnetGroupStatus"), col("vpc", "VPC", (i) => i.VpcId)],
  details: [textField("Name", (i) => i.DBSubnetGroupName), textField("Description", (i) => i.DBSubnetGroupDescription), textField("VPC", (i) => i.VpcId), textField("Subnets", (i) => ((i.Subnets as Item[] | undefined) ?? []).map((s) => `${s.SubnetIdentifier} (${ob(s.SubnetAvailabilityZone).Name})`))],
  create: { label: "Create", href: "/docdb/subnet-groups/create" },
  deleteAction: { operation: "DeleteDBSubnetGroup", input: (i) => ({ DBSubnetGroupName: i.DBSubnetGroupName }) },
}

const parameterGroups: ResourceDef = {
  ...base,
  path: "/docdb/parameter-groups",
  title: "Parameter groups",
  singular: "cluster parameter group",
  operation: "DescribeDBClusterParameterGroups",
  items: (p) => ((p.DBClusterParameterGroups as Item[]) ?? []).filter((g) => String(g.DBParameterGroupFamily).startsWith("docdb")),
  key: (i) => String(i.DBClusterParameterGroupName),
  display: (i) => String(i.DBClusterParameterGroupName),
  columns: [col("name", "Name", (i) => i.DBClusterParameterGroupName), col("family", "Family", (i) => i.DBParameterGroupFamily), col("desc", "Description", (i) => i.Description)],
  details: [textField("Name", (i) => i.DBClusterParameterGroupName), copyField("ARN", (i) => i.DBClusterParameterGroupArn), textField("Family", (i) => i.DBParameterGroupFamily), textField("Description", (i) => i.Description)],
  tabs: [
    {
      id: "parameters",
      label: "Parameters",
      render: (i) => (
        <SubTable
          title="Cluster parameters"
          model={M}
          operation="DescribeDBClusterParameters"
          input={{ DBClusterParameterGroupName: i.DBClusterParameterGroupName }}
          items={(p) => (p.Parameters as Item[]) ?? []}
          trackBy={(x) => String(x.ParameterName)}
          columns={[{ id: "name", header: "Parameter", cell: (x) => dash(x.ParameterName) }, { id: "value", header: "Value", cell: (x) => dash(x.ParameterValue) }, { id: "allowed", header: "Allowed values", cell: (x) => dash(x.AllowedValues) }, { id: "apply", header: "Apply type", cell: (x) => dash(x.ApplyType) }, { id: "desc", header: "Description", cell: (x) => dash(x.Description) }]}
          create={String(i.DBClusterParameterGroupName).startsWith("default.") ? undefined : { title: "Edit parameter", sections: [{ title: "Parameter", fields: [{ id: "name", label: "Parameter", placeholder: "tls" }, { id: "value", label: "Value", placeholder: "disabled" }, { id: "method", label: "Apply method", type: "select", default: "pending-reboot", options: [{ value: "immediate", label: "Immediate" }, { value: "pending-reboot", label: "Pending reboot" }] }] }], submit: async (v) => { await callAws(M, "ModifyDBClusterParameterGroup", { DBClusterParameterGroupName: i.DBClusterParameterGroupName, Parameters: [{ ParameterName: v.name, ParameterValue: v.value, ApplyMethod: v.method }] }); return `Parameter ${v.name} updated.` } }}
        />
      ),
    },
  ],
  actions: [{ id: "reset", text: "Reset parameters", enabled: (s) => s.length === 1 && !String(s[0].DBClusterParameterGroupName).startsWith("default."), run: (s) => callAws(M, "ResetDBClusterParameterGroup", { DBClusterParameterGroupName: s[0].DBClusterParameterGroupName, ResetAllParameters: true }), success: () => "Parameters reset." }],
  create: { label: "Create", href: "/docdb/parameter-groups/create" },
  deleteAction: { operation: "DeleteDBClusterParameterGroup", input: (i) => ({ DBClusterParameterGroupName: i.DBClusterParameterGroupName }) },
}

const createCluster: FormSpec = {
  title: "Create Amazon DocumentDB cluster",
  sections: [
    { title: "Cluster type", fields: [{ id: "type", label: "Cluster type", type: "select", default: "instance", options: [{ value: "instance", label: "Instance-based cluster", description: "Scale reads with up to 15 replica instances." }, { value: "elastic", label: "Elastic cluster", description: "Scale reads and writes with sharding." }] }] },
    { title: "Configuration", fields: [
      { id: "name", label: "Cluster identifier" },
      { id: "class", label: "Instance class", type: "select", default: "db.t3.medium", options: instanceClasses, show: (v) => v.type === "instance" },
      { id: "count", label: "Number of instances", type: "number", default: "1", show: (v) => v.type === "instance" },
      { id: "shards", label: "Shard count", type: "number", default: "2", show: (v) => v.type === "elastic" },
      { id: "capacity", label: "Shard capacity (vCPUs)", type: "select", default: "2", show: (v) => v.type === "elastic", options: ["2", "4", "8", "16", "32", "64"].map((c) => ({ value: c, label: c })) },
    ] },
    { title: "Authentication", fields: [{ id: "user", label: "Username", default: "docdbadmin" }, { id: "password", label: "Password", constraint: "At least 8 characters." }] },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  valid: (v) => String(v.password ?? "").length >= 8,
  submit: async (v) => {
    if (v.type === "elastic") {
      await callAws(E, "CreateCluster", { clusterName: v.name, authType: "PLAIN_TEXT", adminUserName: v.user, adminUserPassword: v.password, shardCount: Number(v.shards), shardCapacity: Number(v.capacity), tags: tagsOf(v) })
      return `Elastic cluster ${v.name} is being created.`
    }
    await callAws(M, "CreateDBCluster", { DBClusterIdentifier: v.name, Engine: "docdb", MasterUsername: v.user, MasterUserPassword: v.password, Tags: Object.entries(tagsOf(v) ?? {}).map(([Key, Value]) => ({ Key, Value })) })
    for (let n = 1; n <= Math.max(1, Number(v.count) || 1); n++) await callAws(M, "CreateDBInstance", { DBInstanceIdentifier: `${v.name}${n === 1 ? "" : n}`, DBClusterIdentifier: v.name, Engine: "docdb", DBInstanceClass: v.class })
    return `Cluster ${v.name} is being created.`
  },
  after: (v) => (v.type === "elastic" ? "/docdb/elastic-clusters" : "/docdb/clusters"),
}

export const docdbApp: ServiceApp = {
  id: "docdb",
  name: "Amazon DocumentDB",
  home: "/docdb",
  nav: [
    { type: "link", text: "Dashboard", href: "/docdb" },
    { type: "link", text: "Clusters", href: "/docdb/clusters" },
    { type: "link", text: "Elastic clusters", href: "/docdb/elastic-clusters" },
    { type: "link", text: "Snapshots", href: "/docdb/snapshots" },
    { type: "link", text: "Subnet groups", href: "/docdb/subnet-groups" },
    { type: "link", text: "Parameter groups", href: "/docdb/parameter-groups" },
    { type: "link", text: "Events", href: "/docdb/events" },
  ],
  activeHref: (parts) => (parts[1] === "instances" ? "/docdb/clusters" : parts[1] ? `/docdb/${parts[1]}` : "/docdb"),
  defs: { clusters, instances, "elastic-clusters": elastic, snapshots, "subnet-groups": subnetGroups, "parameter-groups": parameterGroups },
  creates: {
    clusters: createCluster,
    "subnet-groups": { title: "Create subnet group", sections: [{ title: "Subnet group details", fields: [{ id: "name", label: "Name" }, { id: "desc", label: "Description" }, { id: "subnets", label: "Subnets", type: "multiselect", source: { model: "ec2", operation: "DescribeSubnets", items: (p) => (p.Subnets as Item[]) ?? [], value: (s) => String(s.SubnetId), label: (s) => String(s.SubnetId), description: (s) => `${s.VpcId} · ${s.AvailabilityZone}` } }] }], submit: async (v) => { await callAws(M, "CreateDBSubnetGroup", { DBSubnetGroupName: v.name, DBSubnetGroupDescription: v.desc, SubnetIds: v.subnets }); return `Subnet group ${v.name} created.` } },
    "parameter-groups": { title: "Create cluster parameter group", sections: [{ title: "Parameter group details", fields: [{ id: "family", label: "Family", type: "select", default: "docdb5.0", options: ["docdb5.0", "docdb4.0", "docdb3.6"].map((f) => ({ value: f, label: f })) }, { id: "name", label: "Group name" }, { id: "desc", label: "Description" }] }], submit: async (v) => { await callAws(M, "CreateDBClusterParameterGroup", { DBClusterParameterGroupName: v.name, DBParameterGroupFamily: v.family, Description: v.desc }); return `Parameter group ${v.name} created.` } },
  },
  unavailable: { events: "Events" },
  dashboard: () => <CountDashboard app={docdbApp} title="Amazon DocumentDB" description="A fully managed native JSON document database with MongoDB compatibility." sections={["clusters", "elastic-clusters", "snapshots", "parameter-groups"]} />,
}

export function DocdbApp({ path }: { path: string[] }) {
  return <ServiceRouter app={docdbApp} path={path} />
}
