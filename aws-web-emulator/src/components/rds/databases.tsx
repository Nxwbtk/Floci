"use client"

import Alert from "@cloudscape-design/components/alert"
import Box from "@cloudscape-design/components/box"
import Button from "@cloudscape-design/components/button"
import ButtonDropdown from "@cloudscape-design/components/button-dropdown"
import Checkbox from "@cloudscape-design/components/checkbox"
import FormField from "@cloudscape-design/components/form-field"
import Header from "@cloudscape-design/components/header"
import Input from "@cloudscape-design/components/input"
import Modal from "@cloudscape-design/components/modal"
import Select from "@cloudscape-design/components/select"
import SpaceBetween from "@cloudscape-design/components/space-between"
import Table from "@cloudscape-design/components/table"
import TextFilter from "@cloudscape-design/components/text-filter"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { useMemo, useState } from "react"
import { errorMessage, flash } from "@/components/console/flash"
import { EditModal } from "@/components/console/sections"
import { LinkTo, ob, ServiceLayout, Status, sv, type FormSpec, type ServiceApp } from "@/components/console/service-app"
import type { Item } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { engineLabel, engines, instanceClasses, M } from "@/components/rds/shared"

type Row = { kind: "cluster" | "instance"; id: string; role: string; engine: string; status: string; size: string; region: string; item: Item; child?: boolean; cluster?: string }

function useDatabases() {
  return useQuery({
    queryKey: ["emulator", "aws", M, "databases"],
    refetchInterval: (q) => (/"(creating|modifying|deleting|starting|stopping|rebooting|backing-up|upgrading|renaming)"/.test(JSON.stringify(q.state.data ?? [])) ? 4000 : false),
    queryFn: async () => {
      const [c, i] = await Promise.all([callAws<Item>(M, "DescribeDBClusters", {}), callAws<Item>(M, "DescribeDBInstances", {})])
      const clusters = (c.DBClusters as Item[]) ?? []
      const instances = (i.DBInstances as Item[]) ?? []
      const rows: Row[] = []
      for (const cl of clusters) {
        const members = (cl.DBClusterMembers as Item[] | undefined) ?? []
        rows.push({ kind: "cluster", id: String(cl.DBClusterIdentifier), role: "Regional cluster", engine: String(cl.Engine), status: String(cl.Status), size: `${members.length} instance${members.length === 1 ? "" : "s"}`, region: String(cl.AvailabilityZones ? "ap-southeast-7" : ""), item: cl })
        for (const m of members) {
          const inst = instances.find((x) => x.DBInstanceIdentifier === m.DBInstanceIdentifier)
          if (inst) rows.push({ kind: "instance", id: String(inst.DBInstanceIdentifier), role: m.IsClusterWriter ? "Writer instance" : "Reader instance", engine: String(inst.Engine), status: String(inst.DBInstanceStatus), size: String(inst.DBInstanceClass), region: String(inst.AvailabilityZone ?? ""), item: inst, child: true, cluster: String(cl.DBClusterIdentifier) })
        }
      }
      for (const inst of instances.filter((x) => !x.DBClusterIdentifier)) {
        rows.push({ kind: "instance", id: String(inst.DBInstanceIdentifier), role: inst.ReadReplicaSourceDBInstanceIdentifier ? "Replica" : "Instance", engine: String(inst.Engine), status: String(inst.DBInstanceStatus), size: String(inst.DBInstanceClass), region: String(inst.AvailabilityZone ?? ""), item: inst })
      }
      return rows
    },
  })
}

export function DeleteDatabaseModal({ row, onDismiss, onDone }: { row: { kind: "cluster" | "instance"; id: string }; onDismiss: () => void; onDone: () => void }) {
  const [confirm, setConfirm] = useState("")
  const [snapshot, setSnapshot] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  return (
    <Modal
      visible
      header={`Delete ${row.id}?`}
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>Cancel</Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={confirm !== "delete me"}
              onClick={async () => {
                setBusy(true)
                setError(undefined)
                try {
                  const finalSnap = snapshot ? { FinalDBSnapshotIdentifier: `${row.id}-final-${Date.now()}` } : { SkipFinalSnapshot: true }
                  if (row.kind === "cluster") await callAws(M, "DeleteDBCluster", { DBClusterIdentifier: row.id, ...(snapshot ? { FinalDBSnapshotIdentifier: `${row.id}-final-${Date.now()}` } : { SkipFinalSnapshot: true }) })
                  else await callAws(M, "DeleteDBInstance", { DBInstanceIdentifier: row.id, ...finalSnap, DeleteAutomatedBackups: true })
                  flash.success(`Deleting ${row.id}.`)
                  onDone()
                } catch (e) {
                  setError(errorMessage(e))
                } finally {
                  setBusy(false)
                }
              }}
            >
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Checkbox checked={snapshot} onChange={({ detail }) => setSnapshot(detail.checked)}>Create final snapshot</Checkbox>
        <Box>Deleting {row.kind === "cluster" ? "a cluster" : "a DB instance"} removes its automated backups. To confirm deletion, type <i>delete me</i> in the field.</Box>
        <Input value={confirm} placeholder="delete me" onChange={({ detail }) => setConfirm(detail.value)} />
        {row.kind === "cluster" && <Alert type="info">Delete the instances in the cluster before you delete the cluster.</Alert>}
        {error && <Alert type="error">{error}</Alert>}
      </SpaceBetween>
    </Modal>
  )
}

export function SnapshotModal({ row, onDismiss }: { row: { kind: "cluster" | "instance"; id: string }; onDismiss: () => void }) {
  const [name, setName] = useState(`${row.id}-snapshot`)
  return (
    <EditModal visible title="Take snapshot" saveLabel="Take snapshot" saveDisabled={!name} onDismiss={onDismiss} success={`Creating snapshot ${name}.`} onSave={async () => {
      if (row.kind === "cluster") await callAws(M, "CreateDBClusterSnapshot", { DBClusterIdentifier: row.id, DBClusterSnapshotIdentifier: name })
      else await callAws(M, "CreateDBSnapshot", { DBInstanceIdentifier: row.id, DBSnapshotIdentifier: name })
    }}>
      <FormField label="Snapshot name"><Input value={name} onChange={({ detail }) => setName(detail.value)} /></FormField>
    </EditModal>
  )
}

export function DatabasesPage({ app }: { app: ServiceApp }) {
  const router = useRouter()
  const client = useQueryClient()
  const q = useDatabases()
  const [selected, setSelected] = useState<Row[]>([])
  const [filter, setFilter] = useState("")
  const [modal, setModal] = useState<"delete" | "snapshot" | "modify">()
  const rows = useMemo(() => (q.data ?? []).filter((r) => !filter || `${r.id} ${r.engine} ${r.role}`.toLowerCase().includes(filter.toLowerCase())), [q.data, filter])
  const s = selected[0]
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn()
      flash.success(msg)
      await client.invalidateQueries({ queryKey: ["emulator"] })
    } catch (e) {
      flash.error(errorMessage(e))
    }
  }
  const href = (r: Row) => `/rds/${r.kind === "cluster" ? "clusters" : "instances"}/${encodeURIComponent(r.id)}`
  return (
    <ServiceLayout app={app} breadcrumbs={[{ text: "Databases", href: "/rds/databases" }]} contentType="table">
      <Table
        variant="full-page"
        loading={q.isPending}
        loadingText="Loading databases"
        selectionType="single"
        trackBy={(r) => `${r.kind}:${r.id}`}
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        items={rows}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={`(${q.data?.length ?? 0})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void q.refetch()} />
                <Button disabled={!s || s.kind !== "instance"} onClick={() => setModal("modify")}>Modify</Button>
                <ButtonDropdown
                  disabled={!s}
                  items={[
                    { id: "stop", text: "Stop temporarily", disabled: !s || (s.kind === "instance" && Boolean(s.cluster)) || !["available"].includes(s.status) },
                    { id: "start", text: "Start", disabled: !s || s.status !== "stopped" },
                    { id: "reboot", text: "Reboot", disabled: !s || s.kind !== "instance" || s.status !== "available" },
                    { id: "snapshot", text: "Take snapshot", disabled: !s || (s.kind === "instance" && Boolean(s.cluster)) },
                    { id: "replica", text: "Create read replica", disabled: !s || s.kind !== "instance" || Boolean(s.cluster) },
                    { id: "reader", text: "Add reader", disabled: !s || s.kind !== "cluster" },
                    { id: "failover", text: "Failover", disabled: !s || s.kind !== "cluster" },
                    { id: "delete", text: "Delete" },
                  ]}
                  onItemClick={({ detail }) => {
                    if (!s) return
                    const isCluster = s.kind === "cluster"
                    if (detail.id === "stop") void act(() => callAws(M, isCluster ? "StopDBCluster" : "StopDBInstance", isCluster ? { DBClusterIdentifier: s.id } : { DBInstanceIdentifier: s.id }), `Stopping ${s.id}.`)
                    if (detail.id === "start") void act(() => callAws(M, isCluster ? "StartDBCluster" : "StartDBInstance", isCluster ? { DBClusterIdentifier: s.id } : { DBInstanceIdentifier: s.id }), `Starting ${s.id}.`)
                    if (detail.id === "reboot") void act(() => callAws(M, "RebootDBInstance", { DBInstanceIdentifier: s.id }), `Rebooting ${s.id}.`)
                    if (detail.id === "replica") void act(() => callAws(M, "CreateDBInstanceReadReplica", { DBInstanceIdentifier: `${s.id}-replica`, SourceDBInstanceIdentifier: s.id }), `Creating read replica ${s.id}-replica.`)
                    if (detail.id === "reader") void act(() => callAws(M, "CreateDBInstance", { DBInstanceIdentifier: `${s.id}-reader-${Date.now() % 10000}`, DBClusterIdentifier: s.id, Engine: s.engine, DBInstanceClass: String(ob(((s.item.DBClusterMembers as Item[]) ?? [])[0]).DBInstanceClass ?? "db.r6g.large") }), `Adding a reader to ${s.id}.`)
                    if (detail.id === "failover") void act(() => callAws(M, "FailoverDBCluster", { DBClusterIdentifier: s.id }), `Failing over ${s.id}.`)
                    if (detail.id === "snapshot") setModal("snapshot")
                    if (detail.id === "delete") setModal("delete")
                  }}
                >
                  Actions
                </ButtonDropdown>
                <Button variant="primary" onClick={() => router.push("/rds/databases/create")}>Create database</Button>
              </SpaceBetween>
            }
          >
            Databases
          </Header>
        }
        filter={<TextFilter filteringText={filter} filteringPlaceholder="Filter by databases" onChange={({ detail }) => setFilter(detail.filteringText)} countText={`${rows.length} matches`} />}
        columnDefinitions={[
          { id: "id", header: "DB identifier", cell: (r) => <span style={{ paddingLeft: r.child ? 20 : 0 }}>{r.child ? "↳ " : ""}<LinkTo href={href(r)}>{r.id}</LinkTo></span> },
          { id: "status", header: "Status", cell: (r) => <Status value={r.status} /> },
          { id: "role", header: "Role", cell: (r) => r.role },
          { id: "engine", header: "Engine", cell: (r) => engineLabel(r.engine) },
          { id: "region", header: "Region & AZ", cell: (r) => r.region || "–" },
          { id: "size", header: "Size", cell: (r) => r.size },
          { id: "endpoint", header: "Endpoint", cell: (r) => (r.kind === "cluster" ? sv(r.item.Endpoint) ?? "–" : sv(ob(r.item.Endpoint).Address) ?? "–") },
        ]}
        empty={<Box textAlign="center" color="inherit"><SpaceBetween size="xs"><b>No databases</b><Button onClick={() => router.push("/rds/databases/create")}>Create database</Button></SpaceBetween></Box>}
      />
      {s && modal === "delete" && <DeleteDatabaseModal row={s} onDismiss={() => setModal(undefined)} onDone={() => { setModal(undefined); setSelected([]); void client.invalidateQueries({ queryKey: ["emulator"] }) }} />}
      {s && modal === "snapshot" && <SnapshotModal row={s} onDismiss={() => setModal(undefined)} />}
      {s && modal === "modify" && <ModifyInstanceModal item={s.item} onDismiss={() => setModal(undefined)} onDone={() => client.invalidateQueries({ queryKey: ["emulator"] })} />}
    </ServiceLayout>
  )
}

const engineVersions = (engine: string) => ({ model: M, operation: "DescribeDBEngineVersions", input: { Engine: engine }, items: (p: Item) => ((p.DBEngineVersions as Item[]) ?? []).slice(-12).reverse(), value: (v: Item) => String(v.EngineVersion), label: (v: Item) => String(v.DBEngineVersionDescription ?? v.EngineVersion), description: (v: Item) => String(v.DBParameterGroupFamily ?? "") })

export const createDatabase: FormSpec = {
  title: "Create database",
  sections: [
    { title: "Engine options", fields: [
      { id: "engine", label: "Engine type", type: "select", default: "mysql", options: engines.map(({ value, label }) => ({ value, label })) },
      { id: "version", label: "Engine version", type: "select", optional: true, source: (v) => (sv(v.engine) ? engineVersions(String(v.engine)) : undefined), description: "Leave empty for the default version." },
    ] },
    { title: "Templates", fields: [{ id: "template", label: "Template", type: "select", default: "dev", options: [{ value: "prod", label: "Production" }, { value: "dev", label: "Dev/Test" }, { value: "free", label: "Free tier" }] }] },
    { title: "Settings", fields: [
      { id: "id", label: "DB instance identifier", default: "database-1", constraint: "1 to 63 letters, numbers, or hyphens. Must begin with a letter." },
      { id: "user", label: "Master username", default: "admin" },
      { id: "managed", label: "Manage master credentials in AWS Secrets Manager", type: "toggle", default: true },
      { id: "password", label: "Master password", optional: true, show: (v) => !v.managed, constraint: "At least 8 printable ASCII characters." },
    ] },
    { title: "Instance configuration", fields: [{ id: "class", label: "DB instance class", type: "select", default: "db.t3.micro", options: instanceClasses }] },
    { title: "Storage", fields: [
      { id: "storageType", label: "Storage type", type: "select", default: "gp3", options: [{ value: "gp3", label: "General Purpose SSD (gp3)" }, { value: "gp2", label: "General Purpose SSD (gp2)" }, { value: "io2", label: "Provisioned IOPS SSD (io2)" }], show: (v) => !String(v.engine).startsWith("aurora") },
      { id: "storage", label: "Allocated storage (GiB)", type: "number", default: "20", show: (v) => !String(v.engine).startsWith("aurora") },
    ] },
    { title: "Availability and durability", fields: [{ id: "multiAz", label: "Multi-AZ deployment", type: "toggle", placeholder: "Create a standby instance in another Availability Zone" }] },
    { title: "Connectivity", fields: [
      { id: "subnetGroup", label: "DB subnet group", type: "select", default: "default", source: { model: M, operation: "DescribeDBSubnetGroups", items: (p) => (p.DBSubnetGroups as Item[]) ?? [], value: (g) => String(g.DBSubnetGroupName), label: (g) => String(g.DBSubnetGroupName), description: (g) => String(g.VpcId ?? "") } },
      { id: "public", label: "Public access", type: "toggle" },
      { id: "port", label: "Database port", type: "number", optional: true },
    ] },
    { title: "Additional configuration", fields: [
      { id: "dbname", label: "Initial database name", optional: true },
      { id: "backup", label: "Backup retention period (days)", type: "number", default: "7" },
      { id: "encrypted", label: "Enable encryption", type: "toggle", default: true },
      { id: "deletionProtection", label: "Enable deletion protection", type: "toggle" },
    ] },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  valid: (v) => /^[A-Za-z][A-Za-z0-9-]{0,62}$/.test(String(v.id)) && (Boolean(v.managed) || String(v.password ?? "").length >= 8),
  submit: async (v) => {
    const aurora = String(v.engine).startsWith("aurora")
    const tags = ((v.tags as { Key: string; Value?: string }[]) ?? []).filter((t) => t.Key).map((t) => ({ Key: t.Key, Value: t.Value ?? "" }))
    const creds = { MasterUsername: v.user, ...(v.managed ? { ManageMasterUserPassword: true } : { MasterUserPassword: v.password }) }
    const common = { Engine: v.engine, ...(sv(v.version) ? { EngineVersion: v.version } : {}), DBSubnetGroupName: v.subnetGroup, ...(sv(v.port) ? { Port: Number(v.port) } : {}), BackupRetentionPeriod: Number(v.backup), StorageEncrypted: Boolean(v.encrypted), DeletionProtection: Boolean(v.deletionProtection), Tags: tags }
    if (aurora) {
      await callAws(M, "CreateDBCluster", { DBClusterIdentifier: v.id, ...creds, ...common, ...(sv(v.dbname) ? { DatabaseName: v.dbname } : {}), ...(v.class === "db.serverless" ? { ServerlessV2ScalingConfiguration: { MinCapacity: 0.5, MaxCapacity: 4 } } : {}) })
      await callAws(M, "CreateDBInstance", { DBInstanceIdentifier: `${v.id}-instance-1`, DBClusterIdentifier: v.id, Engine: v.engine, DBInstanceClass: v.class, PubliclyAccessible: Boolean(v.public) })
    } else {
      await callAws(M, "CreateDBInstance", { DBInstanceIdentifier: v.id, DBInstanceClass: v.class, ...creds, ...common, AllocatedStorage: Number(v.storage), StorageType: v.storageType, MultiAZ: Boolean(v.multiAz), PubliclyAccessible: Boolean(v.public), ...(sv(v.dbname) ? { DBName: v.dbname } : {}) })
    }
    return `Creating database ${v.id}.`
  },
  after: () => "/rds/databases",
}

export function ModifyInstanceModal({ item, onDismiss, onDone }: { item: Item; onDismiss: () => void; onDone: () => Promise<unknown> }) {
  const [v, setV] = useState({ cls: String(item.DBInstanceClass ?? ""), storage: String(item.AllocatedStorage ?? ""), backup: String(item.BackupRetentionPeriod ?? 1), multiAz: Boolean(item.MultiAZ), deletion: Boolean(item.DeletionProtection), now: true })
  return (
    <EditModal visible size="large" title={`Modify DB instance: ${item.DBInstanceIdentifier}`} saveLabel="Modify DB instance" onDismiss={onDismiss} success={`Modifying ${item.DBInstanceIdentifier}.`} onSave={async () => {
      await callAws(M, "ModifyDBInstance", { DBInstanceIdentifier: item.DBInstanceIdentifier, DBInstanceClass: v.cls, ...(item.DBClusterIdentifier ? {} : { AllocatedStorage: Number(v.storage), BackupRetentionPeriod: Number(v.backup), MultiAZ: v.multiAz }), DeletionProtection: v.deletion, ApplyImmediately: v.now })
      await onDone()
    }}>
      <SpaceBetween size="l">
        <FormField label="DB instance class"><Select expandToViewport selectedOption={{ value: v.cls, label: v.cls }} options={instanceClasses} onChange={({ detail }) => setV({ ...v, cls: detail.selectedOption.value ?? v.cls })} /></FormField>
        {!item.DBClusterIdentifier && <FormField label="Allocated storage (GiB)"><Input type="number" value={v.storage} onChange={({ detail }) => setV({ ...v, storage: detail.value })} /></FormField>}
        {!item.DBClusterIdentifier && <FormField label="Backup retention period (days)"><Input type="number" value={v.backup} onChange={({ detail }) => setV({ ...v, backup: detail.value })} /></FormField>}
        {!item.DBClusterIdentifier && <Checkbox checked={v.multiAz} onChange={({ detail }) => setV({ ...v, multiAz: detail.checked })}>Multi-AZ deployment</Checkbox>}
        <Checkbox checked={v.deletion} onChange={({ detail }) => setV({ ...v, deletion: detail.checked })}>Enable deletion protection</Checkbox>
        <Checkbox checked={v.now} onChange={({ detail }) => setV({ ...v, now: detail.checked })}>Apply immediately</Checkbox>
      </SpaceBetween>
    </EditModal>
  )
}
