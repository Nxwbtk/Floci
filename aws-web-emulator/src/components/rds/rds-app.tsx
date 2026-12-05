"use client"

import { col, copyField, CountDashboard, dateCol, dateField, ob, ServiceRouter, Status, stateCol, stateField, SubTable, sv, tagList, textField, type FormSpec, type ServiceApp } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"
import { createDatabase, DatabasesPage, DeleteDatabaseModal, ModifyInstanceModal, SnapshotModal } from "@/components/rds/databases"
import { QueryEditorPage } from "@/components/rds/query-editor"
import { engineLabel, M, RdsTags } from "@/components/rds/shared"

const base = { tagResource: false, model: M, linkColumn: 0 } as const
const tags = (arn: unknown) => <RdsTags arn={arn} />
const events = (type: string, id: unknown) => (
  <SubTable title="Recent events" model={M} operation="DescribeEvents" input={{ SourceType: type, SourceIdentifier: id, Duration: 10080 }} items={(p) => ((p.Events as Item[]) ?? []).slice().reverse()} trackBy={(e) => `${e.Date}-${e.Message}`} columns={[{ id: "time", header: "Time", cell: (e) => consoleDate(sv(e.Date)) }, { id: "msg", header: "Message", cell: (e) => dash(e.Message) }, { id: "cat", header: "Categories", cell: (e) => ((e.EventCategories as string[] | undefined) ?? []).join(", ") || "–" }]} />
)

const instances: ResourceDef = {
  ...base,
  path: "/rds/instances",
  title: "DB instances",
  singular: "DB instance",
  operation: "DescribeDBInstances",
  items: (p) => (p.DBInstances as Item[]) ?? [],
  key: (i) => String(i.DBInstanceIdentifier),
  display: (i) => String(i.DBInstanceIdentifier),
  columns: [col("id", "DB identifier", (i) => i.DBInstanceIdentifier), stateCol("DBInstanceStatus"), col("engine", "Engine", (i) => engineLabel(i.Engine)), col("class", "Size", (i) => i.DBInstanceClass)],
  details: [
    copyField("Endpoint", (i) => ob(i.Endpoint).Address),
    textField("Port", (i) => ob(i.Endpoint).Port),
    stateField("Status", "DBInstanceStatus"),
    textField("Engine", (i) => `${engineLabel(i.Engine)} ${i.EngineVersion ?? ""}`),
    textField("Class", (i) => i.DBInstanceClass),
    textField("Role", (i) => (i.DBClusterIdentifier ? `Member of ${i.DBClusterIdentifier}` : i.ReadReplicaSourceDBInstanceIdentifier ? `Replica of ${i.ReadReplicaSourceDBInstanceIdentifier}` : "Instance")),
    textField("Availability Zone", (i) => i.AvailabilityZone),
    textField("Multi-AZ", (i) => (i.MultiAZ ? "Yes" : "No")),
    textField("VPC", (i) => ob(i.DBSubnetGroup).VpcId),
    textField("Subnet group", (i) => ob(i.DBSubnetGroup).DBSubnetGroupName),
    textField("VPC security groups", (i) => ((i.VpcSecurityGroups as Item[] | undefined) ?? []).map((g) => `${g.VpcSecurityGroupId} (${g.Status})`)),
    textField("Publicly accessible", (i) => (i.PubliclyAccessible ? "Yes" : "No")),
    textField("Storage", (i) => (i.AllocatedStorage ? `${i.AllocatedStorage} GiB ${i.StorageType ?? ""}` : "Aurora cluster storage")),
    textField("Encryption", (i) => (i.StorageEncrypted ? "Enabled" : "Not enabled")),
    textField("Master username", (i) => i.MasterUsername),
    copyField("Master credentials ARN", (i) => ob(i.MasterUserSecret).SecretArn),
    textField("Backup retention period", (i) => `${i.BackupRetentionPeriod ?? 0} days`),
    textField("Backup window", (i) => i.PreferredBackupWindow),
    textField("Maintenance window", (i) => i.PreferredMaintenanceWindow),
    textField("Deletion protection", (i) => (i.DeletionProtection ? "Enabled" : "Disabled")),
    textField("Parameter group", (i) => ((i.DBParameterGroups as Item[] | undefined) ?? []).map((g) => `${g.DBParameterGroupName} (${g.ParameterApplyStatus})`)),
    textField("Option group", (i) => ((i.OptionGroupMemberships as Item[] | undefined) ?? []).map((g) => g.OptionGroupName)),
    copyField("ARN", (i) => i.DBInstanceArn),
    textField("Resource ID", (i) => i.DbiResourceId),
    dateField("Created time", "InstanceCreateTime"),
  ],
  tabs: [
    {
      id: "logs",
      label: "Logs & events",
      render: (i) => (
        <>
          {events("db-instance", i.DBInstanceIdentifier)}
          <div style={{ height: 20 }} />
          <SubTable title="Logs" model={M} operation="DescribeDBLogFiles" input={{ DBInstanceIdentifier: i.DBInstanceIdentifier }} items={(p) => (p.DescribeDBLogFiles as Item[]) ?? []} trackBy={(l) => String(l.LogFileName)} columns={[{ id: "name", header: "Name", cell: (l) => dash(l.LogFileName) }, { id: "written", header: "Last written", cell: (l) => consoleDate(l.LastWritten ? new Date(Number(l.LastWritten)).toISOString() : undefined) }, { id: "size", header: "Size", cell: (l) => `${l.Size ?? 0} bytes` }]} />
        </>
      ),
    },
    {
      id: "maintenance",
      label: "Maintenance & backups",
      render: (i) => (
        <>
          <SubTable title="Pending maintenance" model={M} operation="DescribePendingMaintenanceActions" input={{ ResourceIdentifier: i.DBInstanceArn }} items={(p) => ((p.PendingMaintenanceActions as Item[]) ?? []).flatMap((r) => ((r.PendingMaintenanceActionDetails as Item[]) ?? []).map((d) => ({ ...d, arn: r.ResourceIdentifier })))} trackBy={(d) => `${d.Action}`} columns={[{ id: "action", header: "Action", cell: (d) => dash(d.Action) }, { id: "desc", header: "Description", cell: (d) => dash(d.Description) }, { id: "date", header: "Auto-applied after", cell: (d) => consoleDate(sv(d.AutoAppliedAfterDate)) }]} actions={[{ label: "Apply now", run: (d) => callAws(M, "ApplyPendingMaintenanceAction", { ResourceIdentifier: d.arn, ApplyAction: d.Action, OptInType: "immediate" }) }]} />
          <div style={{ height: 20 }} />
          <SubTable title="Snapshots" model={M} operation="DescribeDBSnapshots" input={{ DBInstanceIdentifier: i.DBInstanceIdentifier }} items={(p) => (p.DBSnapshots as Item[]) ?? []} trackBy={(s) => String(s.DBSnapshotIdentifier)} columns={[{ id: "id", header: "Snapshot name", cell: (s) => dash(s.DBSnapshotIdentifier) }, { id: "type", header: "Type", cell: (s) => dash(s.SnapshotType) }, { id: "status", header: "Status", cell: (s) => <Status value={s.Status} /> }, { id: "time", header: "Snapshot creation time", cell: (s) => consoleDate(sv(s.SnapshotCreateTime)) }]} />
        </>
      ),
    },
    { id: "tags", label: "Tags", render: (i) => tags(i.DBInstanceArn) },
  ],
  actions: [
    { id: "modify", text: "Modify", enabled: (s) => s.length === 1, modal: ({ items, close, ctx }) => <ModifyInstanceModal item={items[0]} onDismiss={close} onDone={ctx.refresh} /> },
    { id: "stop", text: "Stop temporarily", enabled: (s) => s.length === 1 && s[0].DBInstanceStatus === "available" && !s[0].DBClusterIdentifier, run: (s) => callAws(M, "StopDBInstance", { DBInstanceIdentifier: s[0].DBInstanceIdentifier }), success: () => "Stopping DB instance." },
    { id: "start", text: "Start", enabled: (s) => s.length === 1 && s[0].DBInstanceStatus === "stopped", run: (s) => callAws(M, "StartDBInstance", { DBInstanceIdentifier: s[0].DBInstanceIdentifier }), success: () => "Starting DB instance." },
    { id: "reboot", text: "Reboot", enabled: (s) => s.length === 1 && s[0].DBInstanceStatus === "available", run: (s) => callAws(M, "RebootDBInstance", { DBInstanceIdentifier: s[0].DBInstanceIdentifier }), success: () => "Rebooting DB instance." },
    { id: "snapshot", text: "Take snapshot", enabled: (s) => s.length === 1 && !s[0].DBClusterIdentifier, modal: ({ items, close }) => <SnapshotModal row={{ kind: "instance", id: String(items[0].DBInstanceIdentifier) }} onDismiss={close} /> },
    { id: "replica", text: "Create read replica", enabled: (s) => s.length === 1 && !s[0].DBClusterIdentifier, run: (s) => callAws(M, "CreateDBInstanceReadReplica", { DBInstanceIdentifier: `${s[0].DBInstanceIdentifier}-replica`, SourceDBInstanceIdentifier: s[0].DBInstanceIdentifier }), success: (s) => `Creating ${s[0].DBInstanceIdentifier}-replica.` },
    { id: "promote", text: "Promote", enabled: (s) => s.length === 1 && Boolean(s[0].ReadReplicaSourceDBInstanceIdentifier), run: (s) => callAws(M, "PromoteReadReplica", { DBInstanceIdentifier: s[0].DBInstanceIdentifier }), success: () => "Promoting read replica." },
    { id: "delete", text: "Delete", enabled: (s) => s.length === 1, modal: ({ items, close, ctx }) => <DeleteDatabaseModal row={{ kind: "instance", id: String(items[0].DBInstanceIdentifier) }} onDismiss={close} onDone={() => { close(); void ctx.refresh(); ctx.router.push("/rds/databases") }} /> },
  ],
}

const clusters: ResourceDef = {
  ...base,
  path: "/rds/clusters",
  title: "DB clusters",
  singular: "DB cluster",
  operation: "DescribeDBClusters",
  items: (p) => (p.DBClusters as Item[]) ?? [],
  key: (i) => String(i.DBClusterIdentifier),
  display: (i) => String(i.DBClusterIdentifier),
  columns: [col("id", "DB identifier", (i) => i.DBClusterIdentifier), stateCol("Status"), col("engine", "Engine", (i) => engineLabel(i.Engine))],
  details: [
    copyField("Writer endpoint", (i) => i.Endpoint),
    copyField("Reader endpoint", (i) => i.ReaderEndpoint),
    textField("Port", (i) => i.Port),
    stateField("Status", "Status"),
    textField("Engine", (i) => `${engineLabel(i.Engine)} ${i.EngineVersion ?? ""}`),
    textField("Capacity", (i) => (ob(i.ServerlessV2ScalingConfiguration).MaxCapacity ? `Serverless v2 ${ob(i.ServerlessV2ScalingConfiguration).MinCapacity}-${ob(i.ServerlessV2ScalingConfiguration).MaxCapacity} ACUs` : "Provisioned")),
    textField("Availability Zones", (i) => i.AvailabilityZones),
    textField("Subnet group", (i) => i.DBSubnetGroup),
    textField("VPC security groups", (i) => ((i.VpcSecurityGroups as Item[] | undefined) ?? []).map((g) => g.VpcSecurityGroupId)),
    textField("Master username", (i) => i.MasterUsername),
    copyField("Master credentials ARN", (i) => ob(i.MasterUserSecret).SecretArn),
    textField("Database name", (i) => i.DatabaseName),
    textField("Encryption", (i) => (i.StorageEncrypted ? "Enabled" : "Not enabled")),
    textField("Backup retention period", (i) => `${i.BackupRetentionPeriod ?? 0} days`),
    textField("RDS Data API", (i) => (i.HttpEndpointEnabled ? "Enabled" : "Disabled")),
    textField("Deletion protection", (i) => (i.DeletionProtection ? "Enabled" : "Disabled")),
    textField("Cluster parameter group", (i) => i.DBClusterParameterGroup),
    copyField("ARN", (i) => i.DBClusterArn),
    dateField("Created time", "ClusterCreateTime"),
  ],
  tabs: [
    {
      id: "instances",
      label: "Instances",
      render: (i) => <SubTable title="Cluster instances" model={M} operation="DescribeDBClusters" input={{ DBClusterIdentifier: i.DBClusterIdentifier }} items={(p) => (ob(((p.DBClusters as Item[]) ?? [])[0]).DBClusterMembers as Item[]) ?? []} trackBy={(m) => String(m.DBInstanceIdentifier)} columns={[{ id: "id", header: "DB instance", cell: (m) => dash(m.DBInstanceIdentifier) }, { id: "role", header: "Role", cell: (m) => (m.IsClusterWriter ? "Writer" : "Reader") }, { id: "tier", header: "Failover priority", cell: (m) => dash(m.PromotionTier) }]} />,
    },
    { id: "logs", label: "Logs & events", render: (i) => events("db-cluster", i.DBClusterIdentifier) },
    {
      id: "snapshots",
      label: "Snapshots",
      render: (i) => <SubTable title="Cluster snapshots" model={M} operation="DescribeDBClusterSnapshots" input={{ DBClusterIdentifier: i.DBClusterIdentifier }} items={(p) => (p.DBClusterSnapshots as Item[]) ?? []} trackBy={(s) => String(s.DBClusterSnapshotIdentifier)} columns={[{ id: "id", header: "Snapshot name", cell: (s) => dash(s.DBClusterSnapshotIdentifier) }, { id: "type", header: "Type", cell: (s) => dash(s.SnapshotType) }, { id: "status", header: "Status", cell: (s) => <Status value={s.Status} /> }, { id: "time", header: "Creation time", cell: (s) => consoleDate(sv(s.SnapshotCreateTime)) }]} />,
    },
    { id: "tags", label: "Tags", render: (i) => tags(i.DBClusterArn) },
  ],
  actions: [
    { id: "stop", text: "Stop temporarily", enabled: (s) => s.length === 1 && s[0].Status === "available", run: (s) => callAws(M, "StopDBCluster", { DBClusterIdentifier: s[0].DBClusterIdentifier }), success: () => "Stopping DB cluster." },
    { id: "start", text: "Start", enabled: (s) => s.length === 1 && s[0].Status === "stopped", run: (s) => callAws(M, "StartDBCluster", { DBClusterIdentifier: s[0].DBClusterIdentifier }), success: () => "Starting DB cluster." },
    { id: "failover", text: "Failover", enabled: (s) => s.length === 1, run: (s) => callAws(M, "FailoverDBCluster", { DBClusterIdentifier: s[0].DBClusterIdentifier }), success: () => "Failing over DB cluster." },
    { id: "dataapi", text: "Turn on RDS Data API", enabled: (s) => s.length === 1 && !s[0].HttpEndpointEnabled, run: (s) => callAws(M, "EnableHttpEndpoint", { ResourceArn: s[0].DBClusterArn }), success: () => "RDS Data API turned on." },
    { id: "snapshot", text: "Take snapshot", enabled: (s) => s.length === 1, modal: ({ items, close }) => <SnapshotModal row={{ kind: "cluster", id: String(items[0].DBClusterIdentifier) }} onDismiss={close} /> },
    { id: "delete", text: "Delete", enabled: (s) => s.length === 1, modal: ({ items, close, ctx }) => <DeleteDatabaseModal row={{ kind: "cluster", id: String(items[0].DBClusterIdentifier) }} onDismiss={close} onDone={() => { close(); void ctx.refresh(); ctx.router.push("/rds/databases") }} /> },
  ],
}

const snapshots: ResourceDef = {
  ...base,
  path: "/rds/snapshots",
  title: "Snapshots",
  singular: "snapshot",
  description: "Manual and system DB snapshots in this Region.",
  operation: "DescribeDBSnapshots",
  items: (p) => (p.DBSnapshots as Item[]) ?? [],
  key: (i) => String(i.DBSnapshotIdentifier),
  display: (i) => String(i.DBSnapshotIdentifier),
  columns: [col("name", "Snapshot name", (i) => i.DBSnapshotIdentifier), col("db", "DB instance", (i) => i.DBInstanceIdentifier), stateCol("Status"), col("type", "Type", (i) => i.SnapshotType), col("engine", "Engine", (i) => engineLabel(i.Engine)), col("size", "Storage", (i) => `${i.AllocatedStorage ?? "–"} GiB`), dateCol("time", "Snapshot creation time", "SnapshotCreateTime")],
  details: [textField("Snapshot name", (i) => i.DBSnapshotIdentifier), copyField("ARN", (i) => i.DBSnapshotArn), textField("DB instance", (i) => i.DBInstanceIdentifier), stateField("Status", "Status"), textField("Type", (i) => i.SnapshotType), textField("Engine", (i) => `${engineLabel(i.Engine)} ${i.EngineVersion ?? ""}`), textField("Storage", (i) => `${i.AllocatedStorage ?? "–"} GiB`), textField("Encrypted", (i) => (i.Encrypted ? "Yes" : "No")), dateField("Snapshot creation time", "SnapshotCreateTime")],
  tabs: [{ id: "tags", label: "Tags", render: (i) => tags(i.DBSnapshotArn) }],
  actions: [
    { id: "restore", text: "Restore snapshot", enabled: (s) => s.length === 1, run: (s) => callAws(M, "RestoreDBInstanceFromDBSnapshot", { DBInstanceIdentifier: `${s[0].DBInstanceIdentifier}-restored-${Date.now() % 10000}`, DBSnapshotIdentifier: s[0].DBSnapshotIdentifier }), success: () => "Restoring snapshot to a new DB instance." },
    { id: "copy", text: "Copy snapshot", enabled: (s) => s.length === 1, run: (s) => callAws(M, "CopyDBSnapshot", { SourceDBSnapshotIdentifier: s[0].DBSnapshotIdentifier, TargetDBSnapshotIdentifier: `${s[0].DBSnapshotIdentifier}-copy` }), success: () => "Copying snapshot." },
  ],
  deleteAction: { operation: "DeleteDBSnapshot", input: (i) => ({ DBSnapshotIdentifier: i.DBSnapshotIdentifier }) },
}

const clusterSnapshots: ResourceDef = {
  ...snapshots,
  path: "/rds/cluster-snapshots",
  title: "Cluster snapshots",
  singular: "cluster snapshot",
  description: "Manual and system DB cluster snapshots in this Region.",
  operation: "DescribeDBClusterSnapshots",
  items: (p) => (p.DBClusterSnapshots as Item[]) ?? [],
  key: (i) => String(i.DBClusterSnapshotIdentifier),
  display: (i) => String(i.DBClusterSnapshotIdentifier),
  columns: [col("name", "Snapshot name", (i) => i.DBClusterSnapshotIdentifier), col("db", "DB cluster", (i) => i.DBClusterIdentifier), stateCol("Status"), col("type", "Type", (i) => i.SnapshotType), col("engine", "Engine", (i) => engineLabel(i.Engine)), dateCol("time", "Snapshot creation time", "SnapshotCreateTime")],
  details: [textField("Snapshot name", (i) => i.DBClusterSnapshotIdentifier), copyField("ARN", (i) => i.DBClusterSnapshotArn), textField("DB cluster", (i) => i.DBClusterIdentifier), stateField("Status", "Status"), textField("Type", (i) => i.SnapshotType), textField("Engine", (i) => `${engineLabel(i.Engine)} ${i.EngineVersion ?? ""}`), dateField("Snapshot creation time", "SnapshotCreateTime")],
  tabs: [{ id: "tags", label: "Tags", render: (i) => tags(i.DBClusterSnapshotArn) }],
  actions: [{ id: "restore", text: "Restore snapshot", enabled: (s) => s.length === 1, run: (s) => callAws(M, "RestoreDBClusterFromSnapshot", { DBClusterIdentifier: `${s[0].DBClusterIdentifier}-restored-${Date.now() % 10000}`, SnapshotIdentifier: s[0].DBClusterSnapshotIdentifier, Engine: s[0].Engine }), success: () => "Restoring snapshot to a new DB cluster." }],
  deleteAction: { operation: "DeleteDBClusterSnapshot", input: (i) => ({ DBClusterSnapshotIdentifier: i.DBClusterSnapshotIdentifier }) },
}

const automatedBackups: ResourceDef = {
  ...base,
  path: "/rds/automated-backups",
  title: "Automated backups",
  singular: "automated backup",
  operation: "DescribeDBInstanceAutomatedBackups",
  items: (p) => (p.DBInstanceAutomatedBackups as Item[]) ?? [],
  key: (i) => String(i.DbiResourceId),
  noDetailPage: true,
  columns: [col("db", "DB instance", (i) => i.DBInstanceIdentifier), stateCol("Status"), col("engine", "Engine", (i) => engineLabel(i.Engine)), col("retention", "Retention period", (i) => `${i.BackupRetentionPeriod ?? "–"} days`), col("earliest", "Earliest restorable time", (i) => consoleDate(sv(ob(i.RestoreWindow).EarliestTime))), col("latest", "Latest restorable time", (i) => consoleDate(sv(ob(i.RestoreWindow).LatestTime)))],
  details: [],
  deleteAction: { operation: "DeleteDBInstanceAutomatedBackup", input: (i) => ({ DbiResourceId: i.DbiResourceId }) },
}

const subnetGroups: ResourceDef = {
  ...base,
  path: "/rds/subnet-groups",
  title: "Subnet groups",
  singular: "DB subnet group",
  operation: "DescribeDBSubnetGroups",
  items: (p) => (p.DBSubnetGroups as Item[]) ?? [],
  key: (i) => String(i.DBSubnetGroupName),
  display: (i) => String(i.DBSubnetGroupName),
  columns: [col("name", "Name", (i) => i.DBSubnetGroupName), col("desc", "Description", (i) => i.DBSubnetGroupDescription), stateCol("SubnetGroupStatus"), col("vpc", "VPC", (i) => i.VpcId), col("subnets", "Subnets", (i) => ((i.Subnets as unknown[] | undefined) ?? []).length)],
  details: [textField("Name", (i) => i.DBSubnetGroupName), copyField("ARN", (i) => i.DBSubnetGroupArn), textField("Description", (i) => i.DBSubnetGroupDescription), textField("VPC", (i) => i.VpcId), stateField("Status", "SubnetGroupStatus"), textField("Network type", (i) => i.SupportedNetworkTypes)],
  tabs: [
    { id: "subnets", label: "Subnets", render: (i) => <SubTable title="Subnets" model={M} operation="DescribeDBSubnetGroups" input={{ DBSubnetGroupName: i.DBSubnetGroupName }} items={(p) => (ob(((p.DBSubnetGroups as Item[]) ?? [])[0]).Subnets as Item[]) ?? []} trackBy={(s) => String(s.SubnetIdentifier)} columns={[{ id: "az", header: "Availability Zone", cell: (s) => dash(ob(s.SubnetAvailabilityZone).Name) }, { id: "id", header: "Subnet ID", cell: (s) => dash(s.SubnetIdentifier) }, { id: "status", header: "Status", cell: (s) => <Status value={s.SubnetStatus} /> }]} /> },
    { id: "tags", label: "Tags", render: (i) => tags(i.DBSubnetGroupArn) },
  ],
  create: { label: "Create DB subnet group", href: "/rds/subnet-groups/create" },
  deleteAction: { operation: "DeleteDBSubnetGroup", input: (i) => ({ DBSubnetGroupName: i.DBSubnetGroupName }) },
}

const paramDef = (cluster: boolean): ResourceDef => ({
  ...base,
  path: `/rds/${cluster ? "cluster-parameter-groups" : "parameter-groups"}`,
  title: cluster ? "Cluster parameter groups" : "Parameter groups",
  singular: cluster ? "DB cluster parameter group" : "DB parameter group",
  operation: cluster ? "DescribeDBClusterParameterGroups" : "DescribeDBParameterGroups",
  items: (p) => ((cluster ? p.DBClusterParameterGroups : p.DBParameterGroups) as Item[]) ?? [],
  key: (i) => String(cluster ? i.DBClusterParameterGroupName : i.DBParameterGroupName),
  display: (i) => String(cluster ? i.DBClusterParameterGroupName : i.DBParameterGroupName),
  columns: [col("name", "Name", (i) => (cluster ? i.DBClusterParameterGroupName : i.DBParameterGroupName)), col("family", "Family", (i) => i.DBParameterGroupFamily), col("type", "Type", (i) => (String(cluster ? i.DBClusterParameterGroupName : i.DBParameterGroupName).startsWith("default.") ? "Default" : "Custom")), col("desc", "Description", (i) => i.Description)],
  details: [textField("Name", (i) => (cluster ? i.DBClusterParameterGroupName : i.DBParameterGroupName)), copyField("ARN", (i) => (cluster ? i.DBClusterParameterGroupArn : i.DBParameterGroupArn)), textField("Family", (i) => i.DBParameterGroupFamily), textField("Description", (i) => i.Description)],
  tabs: [
    {
      id: "parameters",
      label: "Parameters",
      render: (i) => {
        const name = String(cluster ? i.DBClusterParameterGroupName : i.DBParameterGroupName)
        const nameKey = cluster ? "DBClusterParameterGroupName" : "DBParameterGroupName"
        return (
          <SubTable
            title="Parameters"
            model={M}
            operation={cluster ? "DescribeDBClusterParameters" : "DescribeDBParameters"}
            input={{ [nameKey]: name }}
            items={(p) => (p.Parameters as Item[]) ?? []}
            trackBy={(x) => String(x.ParameterName)}
            columns={[
              { id: "name", header: "Name", cell: (x) => dash(x.ParameterName) },
              { id: "value", header: "Value", cell: (x) => dash(x.ParameterValue) },
              { id: "allowed", header: "Allowed values", cell: (x) => dash(x.AllowedValues) },
              { id: "modifiable", header: "Modifiable", cell: (x) => (x.IsModifiable ? "true" : "false") },
              { id: "apply", header: "Apply type", cell: (x) => dash(x.ApplyType) },
              { id: "source", header: "Source", cell: (x) => dash(x.Source) },
            ]}
            create={name.startsWith("default.") ? undefined : {
              title: "Edit parameter",
              sections: [{ title: "Parameter", fields: [{ id: "name", label: "Parameter name" }, { id: "value", label: "Value" }, { id: "method", label: "Apply method", type: "select", default: "immediate", options: [{ value: "immediate", label: "Immediate" }, { value: "pending-reboot", label: "Pending reboot" }] }] }],
              submit: async (v) => { await callAws(M, cluster ? "ModifyDBClusterParameterGroup" : "ModifyDBParameterGroup", { [nameKey]: name, Parameters: [{ ParameterName: v.name, ParameterValue: v.value, ApplyMethod: v.method }] }); return `Parameter ${v.name} updated.` },
            }}
          />
        )
      },
    },
    { id: "tags", label: "Tags", render: (i) => tags(cluster ? i.DBClusterParameterGroupArn : i.DBParameterGroupArn) },
  ],
  actions: [{ id: "reset", text: "Reset all parameters", enabled: (s) => s.length === 1 && !String(cluster ? s[0].DBClusterParameterGroupName : s[0].DBParameterGroupName).startsWith("default."), run: (s) => callAws(M, cluster ? "ResetDBClusterParameterGroup" : "ResetDBParameterGroup", { [cluster ? "DBClusterParameterGroupName" : "DBParameterGroupName"]: cluster ? s[0].DBClusterParameterGroupName : s[0].DBParameterGroupName, ResetAllParameters: true }), success: () => "Parameters reset to defaults." }],
  create: { label: "Create parameter group", href: `/rds/${cluster ? "cluster-parameter-groups" : "parameter-groups"}/create` },
  deleteAction: { operation: cluster ? "DeleteDBClusterParameterGroup" : "DeleteDBParameterGroup", input: (i) => (cluster ? { DBClusterParameterGroupName: i.DBClusterParameterGroupName } : { DBParameterGroupName: i.DBParameterGroupName }) },
})

const optionGroups: ResourceDef = {
  ...base,
  path: "/rds/option-groups",
  title: "Option groups",
  singular: "option group",
  operation: "DescribeOptionGroups",
  items: (p) => (p.OptionGroupsList as Item[]) ?? [],
  key: (i) => String(i.OptionGroupName),
  display: (i) => String(i.OptionGroupName),
  columns: [col("name", "Name", (i) => i.OptionGroupName), col("engine", "Engine", (i) => engineLabel(i.EngineName)), col("version", "Major engine version", (i) => i.MajorEngineVersion), col("options", "Options", (i) => ((i.Options as unknown[] | undefined) ?? []).length), col("desc", "Description", (i) => i.OptionGroupDescription)],
  details: [textField("Name", (i) => i.OptionGroupName), copyField("ARN", (i) => i.OptionGroupArn), textField("Engine", (i) => engineLabel(i.EngineName)), textField("Major engine version", (i) => i.MajorEngineVersion), textField("Description", (i) => i.OptionGroupDescription)],
  tabs: [
    { id: "options", label: "Options", render: (i) => <SubTable title="Options" model={M} operation="DescribeOptionGroups" input={{ OptionGroupName: i.OptionGroupName }} items={(p) => (ob(((p.OptionGroupsList as Item[]) ?? [])[0]).Options as Item[]) ?? []} trackBy={(o) => String(o.OptionName)} columns={[{ id: "name", header: "Name", cell: (o) => dash(o.OptionName) }, { id: "desc", header: "Description", cell: (o) => dash(o.OptionDescription) }, { id: "port", header: "Port", cell: (o) => dash(o.Port) }, { id: "persistent", header: "Persistent", cell: (o) => (o.Persistent ? "Yes" : "No") }]} create={String(i.OptionGroupName).startsWith("default:") ? undefined : { title: "Add option", sections: [{ title: "Option", fields: [{ id: "name", label: "Option name", placeholder: "MARIADB_AUDIT_PLUGIN" }] }], submit: async (v) => { await callAws(M, "ModifyOptionGroup", { OptionGroupName: i.OptionGroupName, OptionsToInclude: [{ OptionName: v.name }], ApplyImmediately: true }); return `Option ${v.name} added.` } }} remove={String(i.OptionGroupName).startsWith("default:") ? undefined : { run: (o) => callAws(M, "ModifyOptionGroup", { OptionGroupName: i.OptionGroupName, OptionsToRemove: [o.OptionName], ApplyImmediately: true }) }} /> },
    { id: "tags", label: "Tags", render: (i) => tags(i.OptionGroupArn) },
  ],
  create: { label: "Create group", href: "/rds/option-groups/create" },
  deleteAction: { operation: "DeleteOptionGroup", input: (i) => ({ OptionGroupName: i.OptionGroupName }) },
}

const proxies: ResourceDef = {
  ...base,
  path: "/rds/proxies",
  title: "Proxies",
  singular: "proxy",
  description: "RDS Proxy pools and shares database connections to improve scalability and availability.",
  operation: "DescribeDBProxies",
  items: (p) => (p.DBProxies as Item[]) ?? [],
  key: (i) => String(i.DBProxyName),
  display: (i) => String(i.DBProxyName),
  columns: [col("name", "Proxy identifier", (i) => i.DBProxyName), stateCol("Status"), col("engine", "Engine family", (i) => i.EngineFamily), col("endpoint", "Endpoint", (i) => i.Endpoint), col("tls", "Require TLS", (i) => (i.RequireTLS ? "Yes" : "No"))],
  details: [textField("Proxy identifier", (i) => i.DBProxyName), copyField("ARN", (i) => i.DBProxyArn), stateField("Status", "Status"), textField("Engine family", (i) => i.EngineFamily), copyField("Endpoint", (i) => i.Endpoint), textField("VPC", (i) => i.VpcId), textField("Subnets", (i) => i.VpcSubnetIds), textField("IAM role", (i) => i.RoleArn), textField("Idle client timeout", (i) => `${i.IdleClientTimeout ?? "–"} seconds`), textField("Require TLS", (i) => (i.RequireTLS ? "Yes" : "No")), dateField("Created", "CreatedDate")],
  tabs: [
    { id: "targets", label: "Target groups", render: (i) => <SubTable title="Targets" model={M} operation="DescribeDBProxyTargets" input={{ DBProxyName: i.DBProxyName }} items={(p) => (p.Targets as Item[]) ?? []} trackBy={(t) => String(t.RdsResourceId ?? t.Endpoint)} columns={[{ id: "id", header: "Database", cell: (t) => dash(t.RdsResourceId) }, { id: "type", header: "Type", cell: (t) => dash(t.Type) }, { id: "endpoint", header: "Endpoint", cell: (t) => dash(t.Endpoint) }, { id: "health", header: "Health", cell: (t) => <Status value={ob(t.TargetHealth).State} /> }]} create={{ title: "Register targets", sections: [{ title: "Targets", fields: [{ id: "db", label: "DB instance", type: "select", source: { model: M, operation: "DescribeDBInstances", items: (p) => ((p.DBInstances as Item[]) ?? []).filter((d) => !d.DBClusterIdentifier), value: (d) => String(d.DBInstanceIdentifier), label: (d) => String(d.DBInstanceIdentifier) } }] }], submit: async (v) => { await callAws(M, "RegisterDBProxyTargets", { DBProxyName: i.DBProxyName, DBInstanceIdentifiers: [v.db] }); return "Target registered." } }} remove={{ label: "Deregister", run: (t) => callAws(M, "DeregisterDBProxyTargets", { DBProxyName: i.DBProxyName, DBInstanceIdentifiers: [t.RdsResourceId] }) }} /> },
    { id: "tags", label: "Tags", render: (i) => tags(i.DBProxyArn) },
  ],
  create: { label: "Create proxy", href: "/rds/proxies/create" },
  deleteAction: { operation: "DeleteDBProxy", input: (i) => ({ DBProxyName: i.DBProxyName }) },
}

const eventsDef: ResourceDef = {
  ...base,
  path: "/rds/events",
  title: "Events",
  singular: "event",
  operation: "DescribeEvents",
  input: { Duration: 10080 },
  items: (p) => ((p.Events as Item[]) ?? []).slice().reverse(),
  key: (i) => `${i.Date}-${i.SourceIdentifier}-${i.Message}`,
  noDetailPage: true,
  columns: [col("source", "Source", (i) => i.SourceIdentifier), col("type", "Type", (i) => i.SourceType), col("time", "Time", (i) => consoleDate(sv(i.Date))), col("msg", "Message", (i) => i.Message)],
  details: [],
}

const subscriptions: ResourceDef = {
  ...base,
  path: "/rds/event-subscriptions",
  title: "Event subscriptions",
  singular: "event subscription",
  operation: "DescribeEventSubscriptions",
  items: (p) => (p.EventSubscriptionsList as Item[]) ?? [],
  key: (i) => String(i.CustSubscriptionId),
  display: (i) => String(i.CustSubscriptionId),
  columns: [col("name", "Name", (i) => i.CustSubscriptionId), stateCol("Status"), col("topic", "SNS topic", (i) => i.SnsTopicArn), col("type", "Source type", (i) => i.SourceType ?? "All"), col("enabled", "Enabled", (i) => (i.Enabled ? "Yes" : "No"))],
  details: [textField("Name", (i) => i.CustSubscriptionId), copyField("ARN", (i) => i.EventSubscriptionArn), stateField("Status", "Status"), textField("SNS topic", (i) => i.SnsTopicArn), textField("Source type", (i) => i.SourceType ?? "All"), textField("Sources", (i) => i.SourceIdsList), textField("Event categories", (i) => i.EventCategoriesList), textField("Enabled", (i) => (i.Enabled ? "Yes" : "No"))],
  create: { label: "Create event subscription", href: "/rds/event-subscriptions/create" },
  deleteAction: { operation: "DeleteEventSubscription", input: (i) => ({ SubscriptionName: i.CustSubscriptionId }) },
}

const integrations: ResourceDef = {
  ...base,
  path: "/rds/integrations",
  title: "Zero-ETL integrations",
  singular: "integration",
  operation: "DescribeIntegrations",
  items: (p) => (p.Integrations as Item[]) ?? [],
  key: (i) => String(i.IntegrationName),
  display: (i) => String(i.IntegrationName),
  columns: [col("name", "Integration name", (i) => i.IntegrationName), stateCol("Status"), col("source", "Source", (i) => String(i.SourceArn ?? "").split(":").pop()), col("target", "Target", (i) => i.TargetArn), dateCol("created", "Created", "CreateTime")],
  details: [textField("Integration name", (i) => i.IntegrationName), copyField("ARN", (i) => i.IntegrationArn), stateField("Status", "Status"), copyField("Source", (i) => i.SourceArn), copyField("Target", (i) => i.TargetArn), textField("Data filter", (i) => i.DataFilter), dateField("Created", "CreateTime")],
  deleteAction: { operation: "DeleteIntegration", input: (i) => ({ IntegrationIdentifier: i.IntegrationArn }) },
}

const recommendations: ResourceDef = {
  ...base,
  path: "/rds/recommendations",
  title: "Recommendations",
  singular: "recommendation",
  operation: "DescribeDBRecommendations",
  items: (p) => (p.DBRecommendations as Item[]) ?? [],
  key: (i) => String(i.RecommendationId),
  noDetailPage: true,
  columns: [col("severity", "Severity", (i) => i.Severity), col("title", "Recommendation", (i) => i.Detection ?? i.TypeDetection), col("resource", "Resource", (i) => String(i.ResourceArn ?? "").split(":").pop()), stateCol("Status"), dateCol("updated", "Updated", "UpdatedTime")],
  details: [],
}

const certificates: ResourceDef = {
  ...base,
  path: "/rds/certificates",
  title: "Certificate update",
  singular: "certificate",
  description: "Certificate authorities that RDS uses for SSL/TLS connections.",
  operation: "DescribeCertificates",
  items: (p) => (p.Certificates as Item[]) ?? [],
  key: (i) => String(i.CertificateIdentifier),
  noDetailPage: true,
  columns: [col("id", "Certificate authority", (i) => i.CertificateIdentifier), col("type", "Type", (i) => i.CertificateType), col("default", "Default for new DB instances", (i) => (i.CustomerOverride ? "Override" : "–")), dateCol("from", "Valid from", "ValidFrom"), dateCol("till", "Valid till", "ValidTill")],
  details: [],
}

const creates: Record<string, FormSpec> = {
  databases: createDatabase,
  "subnet-groups": {
    title: "Create DB subnet group",
    description: "The EC2 subnets that the console creates live in the EC2 Region, so RDS may not find them. The default subnet group always works.",
    sections: [{ title: "Subnet group details", fields: [{ id: "name", label: "Name" }, { id: "desc", label: "Description" }, { id: "subnets", label: "Subnets", type: "multiselect", source: { model: "ec2", operation: "DescribeSubnets", items: (p) => (p.Subnets as Item[]) ?? [], value: (s) => String(s.SubnetId), label: (s) => String(s.SubnetId), description: (s) => `${s.VpcId} · ${s.AvailabilityZone}` } }, { id: "tags", label: "Tags", type: "tags" }] }],
    submit: async (v) => { await callAws(M, "CreateDBSubnetGroup", { DBSubnetGroupName: v.name, DBSubnetGroupDescription: v.desc, SubnetIds: v.subnets, Tags: tagList((v.tags as { Key: string; Value?: string }[]) ?? []) }); return `DB subnet group ${v.name} created.` },
  },
  "parameter-groups": {
    title: "Create parameter group",
    sections: [{ title: "Parameter group details", fields: [{ id: "family", label: "Parameter group family", type: "select", source: { model: M, operation: "DescribeDBEngineVersions", input: { DefaultOnly: true }, items: (p) => (p.DBEngineVersions as Item[]) ?? [], value: (e) => String(e.DBParameterGroupFamily), label: (e) => String(e.DBParameterGroupFamily), description: (e) => engineLabel(e.Engine) } }, { id: "name", label: "Parameter group name" }, { id: "desc", label: "Description" }] }],
    submit: async (v) => { await callAws(M, "CreateDBParameterGroup", { DBParameterGroupName: v.name, DBParameterGroupFamily: v.family, Description: v.desc }); return `Parameter group ${v.name} created.` },
  },
  "cluster-parameter-groups": {
    title: "Create cluster parameter group",
    sections: [{ title: "Parameter group details", fields: [{ id: "family", label: "Parameter group family", type: "select", source: { model: M, operation: "DescribeDBEngineVersions", input: { DefaultOnly: true }, items: (p) => ((p.DBEngineVersions as Item[]) ?? []).filter((e) => String(e.Engine).startsWith("aurora")), value: (e) => String(e.DBParameterGroupFamily), label: (e) => String(e.DBParameterGroupFamily), description: (e) => engineLabel(e.Engine) } }, { id: "name", label: "Parameter group name" }, { id: "desc", label: "Description" }] }],
    submit: async (v) => { await callAws(M, "CreateDBClusterParameterGroup", { DBClusterParameterGroupName: v.name, DBParameterGroupFamily: v.family, Description: v.desc }); return `Cluster parameter group ${v.name} created.` },
  },
  "option-groups": {
    title: "Create option group",
    sections: [{ title: "Option group details", fields: [{ id: "name", label: "Name" }, { id: "desc", label: "Description" }, { id: "engine", label: "Engine", type: "select", default: "mysql", options: ["mysql", "mariadb", "oracle-se2", "sqlserver-ex"].map((e) => ({ value: e, label: engineLabel(e) })) }, { id: "version", label: "Major engine version", default: "8.0" }] }],
    submit: async (v) => { await callAws(M, "CreateOptionGroup", { OptionGroupName: v.name, OptionGroupDescription: v.desc, EngineName: v.engine, MajorEngineVersion: v.version }); return `Option group ${v.name} created.` },
  },
  proxies: {
    title: "Create proxy",
    sections: [{ title: "Proxy configuration", fields: [
      { id: "name", label: "Proxy identifier" },
      { id: "family", label: "Engine family", type: "select", default: "MYSQL", options: [{ value: "MYSQL", label: "MariaDB and MySQL" }, { value: "POSTGRESQL", label: "PostgreSQL" }, { value: "SQLSERVER", label: "SQL Server" }] },
      { id: "secret", label: "Secrets Manager secret", type: "select", source: { model: "secretsmanager", operation: "ListSecrets", items: (p) => (p.SecretList as Item[]) ?? [], value: (s) => String(s.ARN), label: (s) => String(s.Name) } },
      { id: "role", label: "IAM role", type: "select", source: { model: "iam", operation: "ListRoles", items: (p) => (p.Roles as Item[]) ?? [], value: (r) => String(r.Arn), label: (r) => String(r.RoleName) } },
      { id: "subnets", label: "Subnets", type: "multiselect", source: { model: "ec2", operation: "DescribeSubnets", items: (p) => (p.Subnets as Item[]) ?? [], value: (s) => String(s.SubnetId), label: (s) => String(s.SubnetId) } },
      { id: "tls", label: "Require Transport Layer Security", type: "toggle" },
    ] }],
    submit: async (v) => { await callAws(M, "CreateDBProxy", { DBProxyName: v.name, EngineFamily: v.family, Auth: [{ AuthScheme: "SECRETS", SecretArn: v.secret, IAMAuth: "DISABLED" }], RoleArn: v.role, VpcSubnetIds: v.subnets, RequireTLS: Boolean(v.tls) }); return `Proxy ${v.name} is being created.` },
  },
  "event-subscriptions": {
    title: "Create event subscription",
    sections: [{ title: "Details", fields: [
      { id: "name", label: "Name" },
      { id: "topic", label: "SNS topic", type: "select", source: { model: "sns", operation: "ListTopics", items: (p) => (p.Topics as Item[]) ?? [], value: (t) => String(t.TopicArn), label: (t) => String(t.TopicArn).split(":").pop() ?? "" } },
      { id: "type", label: "Source type", type: "select", default: "db-instance", options: ["db-instance", "db-cluster", "db-parameter-group", "db-security-group", "db-snapshot", "db-cluster-snapshot", "db-proxy"].map((t) => ({ value: t, label: t })) },
    ] }],
    submit: async (v) => { await callAws(M, "CreateEventSubscription", { SubscriptionName: v.name, SnsTopicArn: v.topic, SourceType: v.type, Enabled: true }); return `Event subscription ${v.name} created.` },
  },
}

export const rdsApp: ServiceApp = {
  id: "rds",
  name: "Aurora and RDS",
  home: "/rds",
  nav: [
    { type: "link", text: "Dashboard", href: "/rds" },
    { type: "link", text: "Databases", href: "/rds/databases" },
    { type: "link", text: "Query editor", href: "/rds/query-editor" },
    { type: "link", text: "Performance insights", href: "/rds/performance-insights" },
    { type: "link", text: "Snapshots", href: "/rds/snapshots" },
    { type: "link", text: "Cluster snapshots", href: "/rds/cluster-snapshots" },
    { type: "link", text: "Exports in Amazon S3", href: "/rds/exports" },
    { type: "link", text: "Automated backups", href: "/rds/automated-backups" },
    { type: "link", text: "Reserved instances", href: "/rds/reserved-instances" },
    { type: "link", text: "Proxies", href: "/rds/proxies" },
    { type: "divider" },
    { type: "link", text: "Subnet groups", href: "/rds/subnet-groups" },
    { type: "link", text: "Parameter groups", href: "/rds/parameter-groups" },
    { type: "link", text: "Cluster parameter groups", href: "/rds/cluster-parameter-groups" },
    { type: "link", text: "Option groups", href: "/rds/option-groups" },
    { type: "link", text: "Zero-ETL integrations", href: "/rds/integrations" },
    { type: "divider" },
    { type: "link", text: "Events", href: "/rds/events" },
    { type: "link", text: "Event subscriptions", href: "/rds/event-subscriptions" },
    { type: "divider" },
    { type: "link", text: "Recommendations", href: "/rds/recommendations" },
    { type: "link", text: "Certificate update", href: "/rds/certificates" },
  ],
  activeHref: (parts) => (parts[1] === "instances" || parts[1] === "clusters" ? "/rds/databases" : parts[1] ? `/rds/${parts[1]}` : "/rds"),
  defs: {
    instances,
    clusters,
    snapshots,
    "cluster-snapshots": clusterSnapshots,
    exports: { ...base, path: "/rds/exports", title: "Exports in Amazon S3", singular: "export", operation: "DescribeExportTasks", items: (p) => (p.ExportTasks as Item[]) ?? [], key: (i) => String(i.ExportTaskIdentifier), noDetailPage: true, columns: [col("id", "Export identifier", (i) => i.ExportTaskIdentifier), stateCol("Status"), col("source", "Source", (i) => String(i.SourceArn ?? "").split(":").pop()), col("bucket", "S3 bucket", (i) => i.S3Bucket), col("pct", "Progress", (i) => `${i.PercentProgress ?? 0}%`)], details: [] },
    "automated-backups": automatedBackups,
    "reserved-instances": { ...base, path: "/rds/reserved-instances", title: "Reserved instances", singular: "reserved instance", operation: "DescribeReservedDBInstances", items: () => [], key: (i) => String(i.ReservedDBInstanceId), columns: [col("id", "ID", (i) => i.ReservedDBInstanceId)], details: [] },
    proxies,
    "subnet-groups": subnetGroups,
    "parameter-groups": paramDef(false),
    "cluster-parameter-groups": paramDef(true),
    "option-groups": optionGroups,
    integrations,
    events: eventsDef,
    "event-subscriptions": subscriptions,
    recommendations,
    certificates,
  },
  creates,
  pages: { databases: (id) => (id === "create" ? undefined : <DatabasesPage app={rdsApp} />), "query-editor": () => <QueryEditorPage app={rdsApp} /> },
  unavailable: { "performance-insights": "Performance insights" },
  dashboard: () => <CountDashboard app={rdsApp} title="Amazon RDS" description="Set up, operate, and scale relational databases in the cloud." sections={["instances", "clusters", "snapshots", "parameter-groups", "subnet-groups", "proxies"]} />,
}

export function RdsApp({ path }: { path: string[] }) {
  return <ServiceRouter app={rdsApp} path={path} />
}
