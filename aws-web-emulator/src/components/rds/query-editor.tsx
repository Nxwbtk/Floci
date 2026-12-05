"use client"

import Alert from "@cloudscape-design/components/alert"
import Box from "@cloudscape-design/components/box"
import Button from "@cloudscape-design/components/button"
import ColumnLayout from "@cloudscape-design/components/column-layout"
import Container from "@cloudscape-design/components/container"
import ContentLayout from "@cloudscape-design/components/content-layout"
import FormField from "@cloudscape-design/components/form-field"
import Header from "@cloudscape-design/components/header"
import Input from "@cloudscape-design/components/input"
import Select from "@cloudscape-design/components/select"
import SpaceBetween from "@cloudscape-design/components/space-between"
import Table from "@cloudscape-design/components/table"
import Textarea from "@cloudscape-design/components/textarea"
import { useState } from "react"
import { errorMessage } from "@/components/console/flash"
import { ob, ServiceLayout, type ServiceApp } from "@/components/console/service-app"
import type { Item } from "@/components/ec2-family/engine"
import { callAws, useAws } from "@/lib/aws"
import { M } from "@/components/rds/shared"

const cell = (f: Item) => {
  if (f.isNull) return "NULL"
  const v = f.stringValue ?? f.longValue ?? f.doubleValue ?? f.booleanValue
  return v === undefined ? JSON.stringify(f) : String(v)
}

export function QueryEditorPage({ app }: { app: ServiceApp }) {
  const clusters = useAws<{ DBClusters?: Item[] }>(M, "DescribeDBClusters", {})
  const secrets = useAws<{ SecretList?: Item[] }>("secretsmanager", "ListSecrets", {})
  const [cluster, setCluster] = useState("")
  const [secret, setSecret] = useState("")
  const [database, setDatabase] = useState("")
  const [sql, setSql] = useState("SELECT 1")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [result, setResult] = useState<{ columns: string[]; rows: string[][]; updated?: number }>()
  const options = (clusters.data?.DBClusters ?? []).map((c) => ({ value: String(c.DBClusterArn), label: String(c.DBClusterIdentifier), description: c.HttpEndpointEnabled ? "RDS Data API enabled" : "RDS Data API not enabled" }))
  const chosen = (clusters.data?.DBClusters ?? []).find((c) => c.DBClusterArn === cluster)
  return (
    <ServiceLayout app={app} breadcrumbs={[{ text: "Query editor", href: "/rds/query-editor" }]}>
      <ContentLayout header={<Header variant="h1" description="Run SQL against an Aurora cluster through the RDS Data API.">Query editor</Header>}>
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Connect to database</Header>}>
            <ColumnLayout columns={3}>
              <FormField label="Database instance or cluster"><Select expandToViewport selectedOption={options.find((o) => o.value === cluster) ?? null} placeholder="Choose an Aurora cluster" statusType={clusters.isPending ? "loading" : "finished"} empty="No Aurora clusters" options={options} onChange={({ detail }) => { setCluster(detail.selectedOption.value ?? ""); const c = (clusters.data?.DBClusters ?? []).find((x) => x.DBClusterArn === detail.selectedOption.value); setSecret(String(ob(c?.MasterUserSecret).SecretArn ?? "")); setDatabase(String(c?.DatabaseName ?? "")) }} /></FormField>
              <FormField label="Secrets Manager ARN"><Select expandToViewport selectedOption={secret ? { value: secret, label: secret.split(":").pop() ?? secret } : null} placeholder="Choose a secret" options={(secrets.data?.SecretList ?? []).map((s) => ({ value: String(s.ARN), label: String(s.Name) }))} onChange={({ detail }) => setSecret(detail.selectedOption.value ?? "")} /></FormField>
              <FormField label={<>Database name <i>- optional</i></>}><Input value={database} onChange={({ detail }) => setDatabase(detail.value)} /></FormField>
            </ColumnLayout>
            {chosen && !chosen.HttpEndpointEnabled && <Box margin={{ top: "m" }}><Alert type="warning">Turn on the RDS Data API for this cluster from its Actions menu before you run queries.</Alert></Box>}
          </Container>
          <Container header={<Header variant="h2" actions={<Button variant="primary" loading={busy} disabled={!cluster || !secret || !sql.trim()} onClick={async () => {
            setBusy(true)
            setError(undefined)
            try {
              const r = await callAws<Item>("rdsdata", "ExecuteStatement", { resourceArn: cluster, secretArn: secret, sql, ...(database ? { database } : {}), includeResultMetadata: true })
              const columns = ((r.columnMetadata as Item[] | undefined) ?? []).map((c) => String(c.label ?? c.name))
              const rows = ((r.records as Item[][] | undefined) ?? []).map((row) => row.map(cell))
              setResult({ columns, rows, updated: r.numberOfRecordsUpdated as number | undefined })
            } catch (e) {
              setError(errorMessage(e))
              setResult(undefined)
            } finally {
              setBusy(false)
            }
          }}>Run</Button>}>Editor</Header>}>
            <div className="myaws-lambda-code"><Textarea rows={8} value={sql} onChange={({ detail }) => setSql(detail.value)} /></div>
          </Container>
          {error && <Alert type="error" header="Query failed">{error}</Alert>}
          {result && (
            <Table
              header={<Header variant="h2" counter={`(${result.rows.length})`} description={!result.columns.length && result.updated !== undefined ? `${result.updated} rows affected` : undefined}>Result</Header>}
              items={result.rows.map((cells, i) => ({ i, cells }))}
              columnDefinitions={(result.columns.length ? result.columns : (result.rows[0] ?? []).map((_, n) => `column ${n + 1}`)).map((c, n) => ({ id: String(n), header: c, cell: (r: { cells: string[] }) => r.cells[n] ?? "" }))}
              empty={<Box textAlign="center" color="inherit">The statement returned no rows.</Box>}
            />
          )}
        </SpaceBetween>
      </ContentLayout>
    </ServiceLayout>
  )
}
