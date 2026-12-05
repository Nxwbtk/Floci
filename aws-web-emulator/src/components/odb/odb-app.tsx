"use client"

import { col, copyField, dateCol, dateField, ob, ServiceRouter, stateCol, stateField, sv, tagMap, textField, token, type FormSpec, type ServiceApp, type Values } from "@/components/console/service-app"
import { type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"

const M = "odb"
const base = { tagResource: false, model: M, linkColumn: 0 } as const
const tagsOf = (v: Values) => { const t = tagMap((v.tags as { Key: string; Value?: string }[]) ?? []); return Object.keys(t).length ? t : undefined }
const access = (i: Item, key: string) => String(ob(ob(i.managedServices)[key]).status ?? "DISABLED")
const toggle = (key: string, label: string, on: boolean) => ({
  id: `${key}-${on ? "on" : "off"}`,
  text: `${on ? "Turn on" : "Turn off"} ${label}`,
  enabled: (s: Item[]) => s.length === 1 && (access(s[0], key) === "ENABLED") !== on,
  run: (s: Item[]) => callAws(M, "UpdateOdbNetwork", { odbNetworkId: s[0].odbNetworkId, [key]: on ? "ENABLED" : "DISABLED" }),
  success: () => `${label} ${on ? "turned on" : "turned off"}.`,
})

const networks: ResourceDef = {
  ...base,
  path: "/odb/networks",
  title: "ODB networks",
  singular: "ODB network",
  description: "An ODB network is a private, isolated network that hosts Oracle Exadata infrastructure in an AWS Availability Zone.",
  operation: "ListOdbNetworks",
  items: (p) => (p.odbNetworks as Item[]) ?? [],
  key: (i) => String(i.odbNetworkId),
  display: (i) => String(i.displayName ?? i.odbNetworkId),
  columns: [col("name", "Name", (i) => i.displayName), col("id", "ODB network ID", (i) => i.odbNetworkId), stateCol("status"), col("az", "Availability Zone", (i) => i.availabilityZone), col("client", "Client subnet CIDR", (i) => i.clientSubnetCidr), col("backup", "Backup subnet CIDR", (i) => i.backupSubnetCidr), dateCol("created", "Created", "createdAt")],
  details: [
    textField("Name", (i) => i.displayName),
    copyField("ODB network ID", (i) => i.odbNetworkId),
    copyField("ARN", (i) => i.odbNetworkArn),
    stateField("Status", "status"),
    textField("Status reason", (i) => i.statusReason),
    textField("Availability Zone", (i) => i.availabilityZone),
    textField("Client subnet CIDR", (i) => i.clientSubnetCidr),
    textField("Backup subnet CIDR", (i) => i.backupSubnetCidr),
    textField("Domain name", (i) => i.customDomainName ?? i.defaultDnsPrefix),
    textField("Peered CIDRs", (i) => i.peeredCidrs),
    textField("Amazon S3 access", (i) => access(i, "s3Access")),
    textField("Zero-ETL access", (i) => access(i, "zeroEtlAccess")),
    textField("AWS STS access", (i) => access(i, "stsAccess")),
    textField("AWS KMS access", (i) => access(i, "kmsAccess")),
    dateField("Created", "createdAt"),
  ],
  actions: [toggle("s3Access", "Amazon S3 access", true), toggle("s3Access", "Amazon S3 access", false), toggle("zeroEtlAccess", "zero-ETL access", true), toggle("zeroEtlAccess", "zero-ETL access", false)],
  create: { label: "Create ODB network", href: "/odb/networks/create" },
  deleteAction: { operation: "DeleteOdbNetwork", input: (i) => ({ odbNetworkId: i.odbNetworkId, deleteAssociatedResources: true }) },
}

const unavailable = (path: string, title: string, operation: string): ResourceDef => ({ ...base, path: `/odb/${path}`, title, singular: title.toLowerCase(), operation, items: () => [], key: (i) => String(i.id), columns: [col("name", "Name", (i) => i.displayName)], details: [] })

const createNetwork: FormSpec = {
  title: "Create ODB network",
  sections: [
    { title: "Configuration", fields: [
      { id: "name", label: "ODB network name" },
      { id: "az", label: "Availability Zone", type: "select", default: "ap-southeast-7a", options: ["ap-southeast-7a", "ap-southeast-7b", "ap-southeast-7c"].map((z) => ({ value: z, label: z })) },
      { id: "client", label: "Client subnet CIDR", placeholder: "10.33.0.0/24" },
      { id: "backup", label: "Backup subnet CIDR", optional: true, placeholder: "10.33.1.0/24" },
      { id: "prefix", label: "Domain name prefix", optional: true, placeholder: "myodb" },
    ] },
    { title: "Managed services", fields: [{ id: "s3", label: "Amazon S3 access", type: "toggle" }, { id: "zeroEtl", label: "Zero-ETL access", type: "toggle" }] },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  submit: async (v) => {
    await callAws(M, "CreateOdbNetwork", { displayName: v.name, availabilityZone: v.az, clientSubnetCidr: v.client, ...(sv(v.backup) ? { backupSubnetCidr: v.backup } : {}), ...(sv(v.prefix) ? { defaultDnsPrefix: v.prefix } : {}), s3Access: v.s3 ? "ENABLED" : "DISABLED", zeroEtlAccess: v.zeroEtl ? "ENABLED" : "DISABLED", tags: tagsOf(v), clientToken: token() })
    return `ODB network ${v.name} is being created.`
  },
}

export const odbApp: ServiceApp = {
  id: "odb",
  name: "Oracle Database@AWS",
  home: "/odb/networks",
  nav: [
    { type: "link", text: "ODB networks", href: "/odb/networks" },
    { type: "link", text: "ODB peering connections", href: "/odb/peering" },
    { type: "section", text: "Oracle Exadata Database Service", items: [{ type: "link", text: "Exadata infrastructures", href: "/odb/exadata-infrastructures" }, { type: "link", text: "Exadata VM clusters", href: "/odb/vm-clusters" }] },
    { type: "section", text: "Oracle Autonomous Database", items: [{ type: "link", text: "Autonomous VM clusters", href: "/odb/autonomous-vm-clusters" }] },
  ],
  defs: {
    networks,
    peering: unavailable("peering", "ODB peering connections", "ListOdbPeeringConnections"),
    "exadata-infrastructures": unavailable("exadata-infrastructures", "Exadata infrastructures", "ListCloudExadataInfrastructures"),
    "vm-clusters": unavailable("vm-clusters", "Exadata VM clusters", "ListCloudVmClusters"),
    "autonomous-vm-clusters": unavailable("autonomous-vm-clusters", "Autonomous VM clusters", "ListCloudAutonomousVmClusters"),
  },
  creates: { networks: createNetwork },
}

export function OdbApp({ path }: { path: string[] }) {
  return <ServiceRouter app={odbApp} path={path.length ? path : ["networks"]} />
}
