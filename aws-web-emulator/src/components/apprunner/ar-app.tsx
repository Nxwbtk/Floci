"use client"

import FormField from "@cloudscape-design/components/form-field"
import Input from "@cloudscape-design/components/input"
import Select from "@cloudscape-design/components/select"
import SpaceBetween from "@cloudscape-design/components/space-between"
import { useState } from "react"
import { EditModal } from "@/components/console/sections"
import { col, copyField, dateCol, dateField, ob, ServiceRouter, Status, stateCol, stateField, SubTable, sv, tagList, textField, type FormSpec, type ServiceApp } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "apprunner"
const base = { tagResource: false, model: M, linkColumn: 0 } as const
const cpus = [{ value: "256", label: "0.25 vCPU" }, { value: "512", label: "0.5 vCPU" }, { value: "1024", label: "1 vCPU" }, { value: "2048", label: "2 vCPU" }, { value: "4096", label: "4 vCPU" }]
const memories = ["512", "1024", "2048", "3072", "4096", "6144", "8192", "10240", "12288"].map((m) => ({ value: m, label: `${Number(m) / 1024} GB` }))
const image = (i: Item) => ob(ob(i.SourceConfiguration).ImageRepository)
const code = (i: Item) => ob(ob(i.SourceConfiguration).CodeRepository)

function ConfigureModal({ item, close, refresh }: { item: Item; close: () => void; refresh: () => Promise<unknown> }) {
  const inst = ob(item.InstanceConfiguration)
  const [v, setV] = useState({ cpu: String(inst.Cpu ?? "1024"), memory: String(inst.Memory ?? "2048"), port: String(ob(image(item).ImageConfiguration).Port ?? "8080"), identifier: String(image(item).ImageIdentifier ?? "") })
  return (
    <EditModal visible size="large" title="Configure service" onDismiss={close} success="Service update started." onSave={async () => {
      const repo = image(item)
      await callAws(M, "UpdateService", { ServiceArn: item.ServiceArn, InstanceConfiguration: { Cpu: v.cpu, Memory: v.memory }, ...(repo.ImageIdentifier ? { SourceConfiguration: { ...ob(item.SourceConfiguration), ImageRepository: { ...repo, ImageIdentifier: v.identifier, ImageConfiguration: { ...ob(repo.ImageConfiguration), Port: v.port } } } } : {}) })
      await refresh()
    }}>
      <SpaceBetween size="l">
        {Boolean(image(item).ImageIdentifier) && <FormField label="Container image URI"><Input value={v.identifier} onChange={({ detail }) => setV({ ...v, identifier: detail.value })} /></FormField>}
        {Boolean(image(item).ImageIdentifier) && <FormField label="Port"><Input type="number" value={v.port} onChange={({ detail }) => setV({ ...v, port: detail.value })} /></FormField>}
        <FormField label="Virtual CPU"><Select expandToViewport selectedOption={cpus.find((c) => c.value === v.cpu) ?? null} options={cpus} onChange={({ detail }) => setV({ ...v, cpu: detail.selectedOption.value ?? "1024" })} /></FormField>
        <FormField label="Virtual memory"><Select expandToViewport selectedOption={memories.find((c) => c.value === v.memory) ?? null} options={memories} onChange={({ detail }) => setV({ ...v, memory: detail.selectedOption.value ?? "2048" })} /></FormField>
      </SpaceBetween>
    </EditModal>
  )
}

const services: ResourceDef = {
  ...base,
  path: "/apprunner/services",
  title: "Services",
  singular: "service",
  description: "App Runner services build and run your web application from source code or a container image.",
  operation: "ListServices",
  items: (p) => (p.ServiceSummaryList as Item[]) ?? [],
  expand: async (i) => ob((await callAws<Item>(M, "DescribeService", { ServiceArn: i.ServiceArn })).Service),
  key: (i) => String(i.ServiceName),
  display: (i) => String(i.ServiceName),
  columns: [
    col("name", "Service name", (i) => i.ServiceName),
    stateCol("Status"),
    col("url", "Default domain", (i) => i.ServiceUrl),
    col("source", "Source", (i) => image(i).ImageIdentifier ?? code(i).RepositoryUrl),
    col("type", "Source type", (i) => (image(i).ImageRepositoryType ? `Container registry (${image(i).ImageRepositoryType})` : "Source code repository")),
    dateCol("updated", "Last modified", "UpdatedAt"),
  ],
  details: [
    textField("Service name", (i) => i.ServiceName),
    copyField("Service ARN", (i) => i.ServiceArn),
    textField("Service ID", (i) => i.ServiceId),
    stateField("Status", "Status"),
    copyField("Default domain", (i) => (i.ServiceUrl ? `https://${i.ServiceUrl}` : undefined)),
    textField("Source", (i) => image(i).ImageIdentifier ?? code(i).RepositoryUrl),
    textField("Port", (i) => ob(image(i).ImageConfiguration).Port),
    textField("Automatic deployment", (i) => (ob(i.SourceConfiguration).AutoDeploymentsEnabled ? "On" : "Off")),
    textField("Virtual CPU", (i) => cpus.find((c) => c.value === String(ob(i.InstanceConfiguration).Cpu))?.label ?? ob(i.InstanceConfiguration).Cpu),
    textField("Virtual memory", (i) => memories.find((c) => c.value === String(ob(i.InstanceConfiguration).Memory))?.label ?? ob(i.InstanceConfiguration).Memory),
    textField("Instance role", (i) => ob(i.InstanceConfiguration).InstanceRoleArn),
    textField("Auto scaling", (i) => ob(i.AutoScalingConfigurationSummary).AutoScalingConfigurationName),
    textField("Health check", (i) => { const h = ob(i.HealthCheckConfiguration); return h.Protocol ? `${h.Protocol}${h.Protocol === "HTTP" && h.Path ? ` ${h.Path}` : ""} every ${h.Interval ?? 5}s` : undefined }),
    textField("Incoming traffic", (i) => (ob(ob(i.NetworkConfiguration).IngressConfiguration).IsPubliclyAccessible === false ? "Private endpoint" : "Public endpoint")),
    textField("Outgoing traffic", (i) => ob(ob(i.NetworkConfiguration).EgressConfiguration).EgressType),
    dateField("Created", "CreatedAt"),
  ],
  tabs: [
    {
      id: "activity",
      label: "Activity",
      render: (i) => (
        <SubTable
          title="Activity"
          description="Operations such as create, update, and deployment that ran on this service."
          model={M}
          operation="ListOperations"
          input={{ ServiceArn: i.ServiceArn }}
          items={(p) => (p.OperationSummaryList as Item[]) ?? []}
          trackBy={(o) => String(o.Id)}
          columns={[
            { id: "type", header: "Operation", cell: (o) => dash(o.Type) },
            { id: "status", header: "Status", cell: (o) => <Status value={o.Status} /> },
            { id: "started", header: "Started", cell: (o) => consoleDate(sv(o.StartedAt)) },
            { id: "ended", header: "Ended", cell: (o) => consoleDate(sv(o.EndedAt)) },
            { id: "id", header: "Operation ID", cell: (o) => dash(o.Id) },
          ]}
        />
      ),
    },
  ],
  actions: [{ id: "configure", text: "Configure service", enabled: (s) => s.length === 1, modal: ({ items, close, ctx }) => <ConfigureModal item={items[0]} close={close} refresh={ctx.refresh} /> }],
  create: { label: "Create service", href: "/apprunner/services/create" },
  deleteAction: { operation: "DeleteService", input: (i) => ({ ServiceArn: i.ServiceArn }) },
}

const unavailable = (path: string, title: string, operation: string): ResourceDef => ({ ...base, path: `/apprunner/${path}`, title, singular: title.toLowerCase(), operation, items: () => [], key: (i) => String(i.Arn), columns: [col("name", "Name", (i) => i.Name)], details: [] })

const createService: FormSpec = {
  title: "Create service",
  sections: [
    { title: "Source", fields: [
      { id: "repoType", label: "Repository type", type: "select", default: "ECR_PUBLIC", options: [{ value: "ECR_PUBLIC", label: "Container registry: Amazon ECR Public" }, { value: "ECR", label: "Container registry: Amazon ECR" }] },
      { id: "image", label: "Container image URI", placeholder: "public.ecr.aws/aws-containers/hello-app-runner:latest", default: "public.ecr.aws/aws-containers/hello-app-runner:latest" },
      { id: "accessRole", label: "ECR access role", type: "select", optional: true, show: (v) => v.repoType === "ECR", source: { model: "iam", operation: "ListRoles", items: (p) => (p.Roles as Item[]) ?? [], value: (i) => String(i.Arn), label: (i) => String(i.RoleName) } },
    ] },
    { title: "Configure service", fields: [
      { id: "name", label: "Service name", constraint: "4 to 40 characters: letters, numbers, hyphens, and underscores." },
      { id: "cpu", label: "Virtual CPU", type: "select", default: "1024", options: cpus },
      { id: "memory", label: "Virtual memory", type: "select", default: "2048", options: memories },
      { id: "port", label: "Port", type: "number", default: "8080" },
      { id: "env", label: "Environment variables", type: "tags" },
      { id: "start", label: "Start command", optional: true },
    ] },
    { title: "Health check", fields: [
      { id: "hc", label: "Protocol", type: "select", default: "TCP", options: [{ value: "TCP", label: "TCP" }, { value: "HTTP", label: "HTTP" }] },
      { id: "hcPath", label: "Path", default: "/", show: (v) => v.hc === "HTTP" },
    ] },
    { title: "Networking", fields: [{ id: "public", label: "Incoming network traffic", type: "select", default: "public", options: [{ value: "public", label: "Public endpoint" }, { value: "private", label: "Private endpoint" }] }] },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  valid: (v) => /^[A-Za-z0-9][A-Za-z0-9_-]{3,39}$/.test(String(v.name)),
  submit: async (v) => {
    const env = Object.fromEntries(((v.env as { Key: string; Value?: string }[]) ?? []).filter((e) => e.Key).map((e) => [e.Key, e.Value ?? ""]))
    await callAws(M, "CreateService", {
      ServiceName: v.name,
      SourceConfiguration: {
        ImageRepository: { ImageIdentifier: v.image, ImageRepositoryType: v.repoType, ImageConfiguration: { Port: String(v.port), ...(Object.keys(env).length ? { RuntimeEnvironmentVariables: env } : {}), ...(sv(v.start) ? { StartCommand: v.start } : {}) } },
        AutoDeploymentsEnabled: false,
        ...(sv(v.accessRole) ? { AuthenticationConfiguration: { AccessRoleArn: v.accessRole } } : {}),
      },
      InstanceConfiguration: { Cpu: v.cpu, Memory: v.memory },
      HealthCheckConfiguration: { Protocol: v.hc, ...(v.hc === "HTTP" ? { Path: v.hcPath } : {}) },
      NetworkConfiguration: { IngressConfiguration: { IsPubliclyAccessible: v.public === "public" } },
      Tags: tagList((v.tags as { Key: string; Value?: string }[]) ?? []),
    })
    return `Service ${v.name} is being created.`
  },
}

export const arApp: ServiceApp = {
  id: "apprunner",
  name: "AWS App Runner",
  home: "/apprunner/services",
  nav: [
    { type: "link", text: "Services", href: "/apprunner/services" },
    { type: "link", text: "GitHub connections", href: "/apprunner/connections" },
    { type: "link", text: "Auto scaling configurations", href: "/apprunner/auto-scaling" },
    { type: "link", text: "Observability configurations", href: "/apprunner/observability" },
    { type: "link", text: "Networking configuration", href: "/apprunner/vpc-connectors" },
  ],
  defs: {
    services,
    connections: unavailable("connections", "GitHub connections", "ListConnections"),
    "auto-scaling": unavailable("auto-scaling", "Auto scaling configurations", "ListAutoScalingConfigurations"),
    observability: unavailable("observability", "Observability configurations", "ListObservabilityConfigurations"),
    "vpc-connectors": unavailable("vpc-connectors", "VPC connectors", "ListVpcConnectors"),
  },
  creates: { services: createService },
}

export function AppRunnerApp({ path }: { path: string[] }) {
  return <ServiceRouter app={arApp} path={path.length ? path : ["services"]} />
}
