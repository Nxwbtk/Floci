"use client"

import Alert from "@cloudscape-design/components/alert"
import Button from "@cloudscape-design/components/button"
import Container from "@cloudscape-design/components/container"
import Form from "@cloudscape-design/components/form"
import FormField from "@cloudscape-design/components/form-field"
import Header from "@cloudscape-design/components/header"
import Input from "@cloudscape-design/components/input"
import Select from "@cloudscape-design/components/select"
import SpaceBetween from "@cloudscape-design/components/space-between"
import StatusIndicator from "@cloudscape-design/components/status-indicator"
import Toggle from "@cloudscape-design/components/toggle"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter, useSearchParams } from "next/navigation"
import { useState } from "react"
import { errorMessage, flash } from "@/components/console/flash"
import { col, copyField, dateCol, dateField, LinkTo, MapTags, ob, ServiceLayout, ServiceRouter, Status, stateCol, stateField, SubTable, sv, textField, type ServiceApp } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "launchwizard"
const base = { tagResource: false, model: M, linkColumn: 0 } as const

const workloads: ResourceDef = {
  ...base,
  path: "/launchwizard/workloads",
  title: "Workloads",
  singular: "workload",
  description: "Launch Wizard guides you through sizing, configuring, and deploying third-party applications on AWS.",
  operation: "ListWorkloads",
  items: (p) => (p.workloads as Item[]) ?? [],
  key: (i) => String(i.workloadName),
  display: (i) => String(i.displayName ?? i.workloadName),
  columns: [col("name", "Workload", (i) => i.displayName), col("id", "Workload name", (i) => i.workloadName), stateCol("status")],
  details: [textField("Workload", (i) => i.displayName), textField("Workload name", (i) => i.workloadName), stateField("Status", "status"), textField("Status message", (i) => i.statusMessage), textField("Account constraints", (i) => ((i.accountConstraints as unknown[] | undefined) ?? []).length ? JSON.stringify(i.accountConstraints) : "None")],
  tabs: [
    {
      id: "patterns",
      label: "Deployment patterns",
      render: (i) => (
        <SubTable
          title="Deployment patterns"
          model={M}
          operation="ListWorkloadDeploymentPatterns"
          input={{ workloadName: i.workloadName }}
          items={(p) => (p.workloadDeploymentPatterns as Item[]) ?? []}
          trackBy={(d) => String(d.deploymentPatternName)}
          columns={[
            { id: "name", header: "Deployment pattern", cell: (d) => <LinkTo href={`/launchwizard/create?workload=${encodeURIComponent(String(i.workloadName))}&pattern=${encodeURIComponent(String(d.deploymentPatternName))}`}>{String(d.displayName ?? d.deploymentPatternName)}</LinkTo> },
            { id: "desc", header: "Description", cell: (d) => dash(d.description) },
            { id: "version", header: "Version", cell: (d) => dash(d.deploymentPatternVersionName) },
            { id: "status", header: "Status", cell: (d) => <Status value={d.status} /> },
          ]}
        />
      ),
    },
  ],
}

const deployments: ResourceDef = {
  ...base,
  path: "/launchwizard/deployments",
  title: "Deployments",
  singular: "deployment",
  description: "Deployments that Launch Wizard created in this Region.",
  operation: "ListDeployments",
  items: (p) => (p.deployments as Item[]) ?? [],
  expand: async (i) => ob((await callAws<Item>(M, "GetDeployment", { deploymentId: i.id })).deployment),
  key: (i) => String(i.id),
  display: (i) => String(i.name),
  columns: [col("name", "Name", (i) => i.name), col("id", "Deployment ID", (i) => i.id), stateCol("status"), col("workload", "Workload", (i) => i.workloadName), col("pattern", "Deployment pattern", (i) => i.patternName), dateCol("created", "Created", "createdAt")],
  details: [textField("Name", (i) => i.name), copyField("Deployment ID", (i) => i.id), copyField("ARN", (i) => i.deploymentArn), stateField("Status", "status"), textField("Workload", (i) => i.workloadName), textField("Deployment pattern", (i) => i.patternName), textField("Resource group", (i) => i.resourceGroup), dateField("Created", "createdAt"), dateField("Deleted", "deletedAt")],
  tabs: [
    {
      id: "events",
      label: "Events",
      render: (i) => (
        <SubTable title="Deployment events" model={M} operation="ListDeploymentEvents" input={{ deploymentId: i.id }} items={(p) => (p.deploymentEvents as Item[]) ?? []} trackBy={(e) => `${e.name}-${e.timestamp}`} columns={[
          { id: "name", header: "Event", cell: (e) => dash(e.name) },
          { id: "desc", header: "Description", cell: (e) => dash(e.description) },
          { id: "status", header: "Status", cell: (e) => <Status value={e.status} /> },
          { id: "reason", header: "Status reason", cell: (e) => dash(e.statusReason) },
          { id: "time", header: "Time", cell: (e) => consoleDate(sv(e.timestamp)) },
        ]} />
      ),
    },
    {
      id: "specs",
      label: "Specifications",
      render: (i) => <SubTable title="Specifications" model={M} operation="GetDeployment" input={{ deploymentId: i.id }} items={(p) => Object.entries(ob(ob(p.deployment).specifications)).map(([name, value]) => ({ name, value }))} trackBy={(s) => String(s.name)} columns={[{ id: "name", header: "Specification", cell: (s) => dash(s.name) }, { id: "value", header: "Value", cell: (s) => (/password/i.test(String(s.name)) ? "••••••" : dash(s.value)) }]} />,
    },
    { id: "tags", label: "Tags", render: (i) => <MapTags model={M} arn={String(i.deploymentArn)} /> },
  ],
  create: { label: "Create deployment", href: "/launchwizard/workloads" },
  deleteAction: { operation: "DeleteDeployment", input: (i) => ({ deploymentId: i.id }), warning: "Deleting the deployment deletes the resources that Launch Wizard created." },
}

type Spec = { name: string; description?: string; allowedValues?: string[]; required?: string; conditionals?: { name: string; value: string; comparator: string }[] }

function CreateDeploymentPage({ app }: { app: ServiceApp }) {
  const router = useRouter()
  const client = useQueryClient()
  const params = useSearchParams()
  const workload = params.get("workload") ?? ""
  const pattern = params.get("pattern") ?? ""
  const q = useQuery({ queryKey: ["emulator", "aws", M, "pattern", workload, pattern], enabled: Boolean(workload && pattern), queryFn: async () => ob((await callAws<Item>(M, "GetWorkloadDeploymentPattern", { workloadName: workload, deploymentPatternName: pattern })).workloadDeploymentPattern) })
  const specs = (q.data?.specifications as Spec[] | undefined) ?? []
  const [name, setName] = useState("")
  const [values, setValues] = useState<Record<string, string>>({})
  const [dryRun, setDryRun] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const visible = (s: Spec) => (s.conditionals ?? []).every((c) => (c.comparator === "Equal" ? (values[c.name] ?? "") === c.value : (values[c.name] ?? "") !== c.value))
  const missing = specs.filter((s) => visible(s) && s.required === "Yes" && !values[s.name])
  return (
    <ServiceLayout app={app} breadcrumbs={[{ text: "Workloads", href: "/launchwizard/workloads" }, { text: workload, href: `/launchwizard/workloads/${workload}` }, { text: "Create deployment", href: "#" }]} contentType="form">
      {!workload || !pattern ? (
        <Alert type="info" header="Choose a deployment pattern">Open a workload and choose one of its deployment patterns to create a deployment.</Alert>
      ) : q.isPending ? (
        <StatusIndicator type="loading">Loading deployment pattern</StatusIndicator>
      ) : (
        <Form
          header={<Header variant="h1" description={String(q.data?.description ?? "")}>{`Create deployment: ${q.data?.displayName ?? pattern}`}</Header>}
          errorText={error}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => router.push(`/launchwizard/workloads/${workload}`)}>Cancel</Button>
              <Button
                variant="primary"
                loading={busy}
                disabled={!/^[a-zA-Z][a-zA-Z0-9]+$/.test(name) || missing.length > 0}
                onClick={async () => {
                  setBusy(true)
                  setError(undefined)
                  try {
                    const specifications = Object.fromEntries(specs.filter((s) => visible(s) && values[s.name]).map((s) => [s.name, values[s.name]]))
                    const r = await callAws<Item>(M, "CreateDeployment", { workloadName: workload, deploymentPatternName: pattern, name, specifications, dryRun })
                    await client.invalidateQueries({ queryKey: ["emulator"] })
                    flash.success(dryRun ? "Validation succeeded. No resources were created." : `Deployment ${name} started.`)
                    if (!dryRun) router.push(`/launchwizard/deployments/${r.deploymentId}`)
                  } catch (e) {
                    setError(errorMessage(e))
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                {dryRun ? "Validate" : "Deploy"}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Deployment details</Header>}>
              <SpaceBetween size="l">
                <FormField label="Deployment name" constraintText="Start with a letter. Use only letters and numbers."><Input value={name} onChange={({ detail }) => setName(detail.value)} /></FormField>
                <Toggle checked={dryRun} onChange={({ detail }) => setDryRun(detail.checked)}>Validate only (dry run)</Toggle>
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2" description="Specifications come from the deployment pattern.">Application settings</Header>}>
              <SpaceBetween size="l">
                {specs.filter(visible).map((s) => (
                  <FormField key={s.name} label={s.required === "Yes" ? s.name : <>{s.name} <i>- optional</i></>} description={s.description}>
                    {s.allowedValues?.length ? (
                      <Select expandToViewport selectedOption={values[s.name] ? { value: values[s.name], label: values[s.name] } : null} placeholder="Choose a value" options={s.allowedValues.map((v) => ({ value: v, label: v }))} onChange={({ detail }) => setValues({ ...values, [s.name]: detail.selectedOption.value ?? "" })} />
                    ) : (
                      <Input type={/password/i.test(s.name) ? "password" : "text"} value={values[s.name] ?? ""} onChange={({ detail }) => setValues({ ...values, [s.name]: detail.value })} />
                    )}
                  </FormField>
                ))}
              </SpaceBetween>
            </Container>
          </SpaceBetween>
        </Form>
      )}
    </ServiceLayout>
  )
}

export const lwApp: ServiceApp = {
  id: "launchwizard",
  name: "AWS Launch Wizard",
  home: "/launchwizard/workloads",
  nav: [{ type: "link", text: "Workloads", href: "/launchwizard/workloads" }, { type: "link", text: "Deployments", href: "/launchwizard/deployments" }],
  activeHref: (parts) => (parts[1] === "create" ? "/launchwizard/workloads" : `/launchwizard/${parts[1] ?? "workloads"}`),
  defs: { workloads, deployments },
  pages: { create: () => <CreateDeploymentPage app={lwApp} /> },
}

export function LaunchWizardApp({ path }: { path: string[] }) {
  return <ServiceRouter app={lwApp} path={path.length ? path : ["workloads"]} />
}
