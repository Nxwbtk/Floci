"use client"

import { col, copyField, dateCol, dateField, MapTags, ob, ServiceRouter, Status, stateCol, stateField, SubTable, sv, tagMap, textField, token, type FormSpec, type ServiceApp, type Values } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "evs"
const base = { tagResource: false, model: M, linkColumn: 0 } as const
const tagsOf = (v: Values) => { const t = tagMap((v.tags as { Key: string; Value?: string }[]) ?? []); return Object.keys(t).length ? t : undefined }
const vlanNames: [string, string][] = [["vmkManagement", "VMkernel management"], ["vmManagement", "VM management"], ["vMotion", "vMotion"], ["vSan", "vSAN"], ["vTep", "Host VTEP"], ["edgeVTep", "Edge VTEP"], ["nsxUplink", "NSX uplink"], ["hcx", "HCX"], ["expansionVlan1", "Expansion VLAN 1"], ["expansionVlan2", "Expansion VLAN 2"]]
const instanceTypes = ["i4i.metal", "i7i.metal-24xl", "i7i.metal-48xl"].map((t) => ({ value: t, label: t }))

const environments: ResourceDef = {
  ...base,
  path: "/evs/environments",
  title: "Environments",
  singular: "environment",
  description: "An Amazon EVS environment runs VMware Cloud Foundation on EC2 bare metal instances in your VPC.",
  operation: "ListEnvironments",
  items: (p) => (p.environmentSummaries as Item[]) ?? [],
  expand: async (i) => ob((await callAws<Item>(M, "GetEnvironment", { environmentId: i.environmentId })).environment),
  key: (i) => String(i.environmentId),
  display: (i) => String(i.environmentName ?? i.environmentId),
  columns: [col("name", "Name", (i) => i.environmentName), col("id", "Environment ID", (i) => i.environmentId), stateCol("environmentState", "State"), col("status", "Status", (i) => i.environmentStatus), col("version", "VCF version", (i) => i.vcfVersion), col("vpc", "VPC", (i) => i.vpcId), dateCol("created", "Created", "createdAt")],
  details: [
    textField("Name", (i) => i.environmentName),
    copyField("Environment ID", (i) => i.environmentId),
    copyField("ARN", (i) => i.environmentArn),
    stateField("State", "environmentState"),
    textField("State details", (i) => i.stateDetails),
    textField("Checks", (i) => ((i.checks as Item[] | undefined) ?? []).map((c) => `${c.type}: ${c.result}`)),
    textField("VCF version", (i) => i.vcfVersion),
    textField("VPC", (i) => i.vpcId),
    textField("Service access subnet", (i) => i.serviceAccessSubnetId),
    textField("vCenter", (i) => ob(i.vcfHostnames).vCenter),
    textField("SDDC Manager", (i) => ob(i.vcfHostnames).sddcManager),
    textField("Site ID", (i) => i.siteId),
    dateField("Created", "createdAt"),
    dateField("Modified", "modifiedAt"),
  ],
  tabs: [
    {
      id: "hosts",
      label: "Hosts",
      render: (i) => (
        <SubTable
          title="Hosts"
          description="EC2 bare metal instances that run ESXi in the environment."
          model={M}
          operation="ListEnvironmentHosts"
          input={{ environmentId: i.environmentId }}
          items={(p) => (p.environmentHosts as Item[]) ?? []}
          trackBy={(h) => String(h.hostName)}
          columns={[
            { id: "name", header: "Host name", cell: (h) => dash(h.hostName) },
            { id: "state", header: "State", cell: (h) => <Status value={h.hostState} /> },
            { id: "type", header: "Instance type", cell: (h) => dash(h.instanceType) },
            { id: "ec2", header: "EC2 instance ID", cell: (h) => dash(h.ec2InstanceId) },
            { id: "ip", header: "IP address", cell: (h) => dash(h.ipAddress) },
            { id: "created", header: "Created", cell: (h) => consoleDate(sv(h.createdAt)) },
          ]}
          create={{
            title: "Add host",
            sections: [{ title: "Host", fields: [
              { id: "name", label: "Host name", placeholder: "esx-04" },
              { id: "type", label: "Instance type", type: "select", default: "i4i.metal", options: instanceTypes },
              { id: "key", label: "EC2 key pair", type: "select", source: { model: "ec2", operation: "DescribeKeyPairs", items: (p) => (p.KeyPairs as Item[]) ?? [], value: (k) => String(k.KeyName), label: (k) => String(k.KeyName) } },
            ] }],
            submit: async (v) => { await callAws(M, "CreateEnvironmentHost", { environmentId: i.environmentId, host: { hostName: v.name, instanceType: v.type, keyName: v.key }, clientToken: token() }); return `Host ${v.name} is being added.` },
          }}
          remove={{ run: (h) => callAws(M, "DeleteEnvironmentHost", { environmentId: i.environmentId, hostName: h.hostName, clientToken: token() }) }}
        />
      ),
    },
    {
      id: "vlans",
      label: "Networks",
      render: (i) => (
        <SubTable
          title="VLAN subnets"
          model={M}
          operation="ListEnvironmentVlans"
          input={{ environmentId: i.environmentId }}
          items={(p) => (p.environmentVlans as Item[]) ?? []}
          trackBy={(v) => String(v.vlanId ?? v.functionName)}
          columns={[
            { id: "fn", header: "Function", cell: (v) => dash(v.functionName) },
            { id: "id", header: "VLAN ID", cell: (v) => dash(v.vlanId) },
            { id: "cidr", header: "CIDR", cell: (v) => dash(v.cidr) },
            { id: "subnet", header: "Subnet", cell: (v) => dash(v.subnetId) },
            { id: "state", header: "State", cell: (v) => <Status value={v.vlanState} /> },
            { id: "eips", header: "Elastic IPs", cell: (v) => ((v.eipAssociations as Item[] | undefined) ?? []).map((e) => e.ipAddress).join(", ") || "–" },
          ]}
        />
      ),
    },
    {
      id: "connectors",
      label: "Connectors",
      render: (i) => (
        <SubTable
          title="Environment connectors"
          description="Connectors give Amazon EVS access to vCenter and SDDC Manager in the environment."
          model={M}
          operation="ListEnvironmentConnectors"
          input={{ environmentId: i.environmentId }}
          items={(p) => (p.environmentConnectors as Item[]) ?? []}
          trackBy={(c) => String(c.connectorId)}
          columns={[{ id: "id", header: "Connector ID", cell: (c) => dash(c.connectorId) }, { id: "type", header: "Type", cell: (c) => dash(c.type) }, { id: "fqdn", header: "Appliance FQDN", cell: (c) => dash(c.applianceFqdn) }, { id: "state", header: "State", cell: (c) => <Status value={c.state} /> }, { id: "status", header: "Status", cell: (c) => <Status value={c.status} /> }]}
          create={{
            title: "Create connector",
            sections: [{ title: "Connector", fields: [
              { id: "type", label: "Type", type: "select", default: "VCENTER", options: [{ value: "VCENTER", label: "vCenter" }, { value: "SDDC_MANAGER", label: "SDDC Manager" }] },
              { id: "fqdn", label: "Appliance FQDN", placeholder: "vcenter.example.local" },
              { id: "secret", label: "Secrets Manager secret ARN" },
            ] }],
            submit: async (v) => { await callAws(M, "CreateEnvironmentConnector", { environmentId: i.environmentId, type: v.type, applianceFqdn: v.fqdn, secretIdentifier: v.secret, clientToken: token() }); return "Connector is being created." },
          }}
          remove={{ run: (c) => callAws(M, "DeleteEnvironmentConnector", { environmentId: i.environmentId, connectorId: c.connectorId, clientToken: token() }) }}
        />
      ),
    },
    { id: "tags", label: "Tags", render: (i) => <MapTags model={M} arn={String(i.environmentArn)} /> },
  ],
  create: { label: "Create environment", href: "/evs/environments/create" },
  deleteAction: { operation: "DeleteEnvironment", input: (i) => ({ environmentId: i.environmentId, clientToken: token() }), warning: "Remove the environment's hosts first." },
}

const versions: ResourceDef = {
  ...base,
  path: "/evs/versions",
  title: "VCF versions",
  singular: "version",
  description: "VMware Cloud Foundation versions and the instance types that Amazon EVS supports for each.",
  operation: "GetVersions",
  items: (p) => (p.vcfVersions as Item[]) ?? [],
  key: (i) => String(i.vcfVersion),
  noDetailPage: true,
  columns: [col("version", "VCF version", (i) => i.vcfVersion), stateCol("status"), col("esx", "Default ESX version", (i) => i.defaultEsxVersion), col("types", "Instance types", (i) => ((i.instanceTypes as string[] | undefined) ?? []).join(", "))],
  details: [],
}

const createEnvironment: FormSpec = {
  title: "Create environment",
  description: "Amazon EVS deploys VMware Cloud Foundation into your VPC. Your account must have AWS Business, Enterprise On-Ramp, or Enterprise Support.",
  sections: [
    { title: "Environment details", fields: [
      { id: "name", label: "Environment name" },
      { id: "version", label: "VCF version", type: "select", default: "VCF-5.2.2", source: { model: M, operation: "GetVersions", items: (p) => ((p.vcfVersions as Item[]) ?? []).filter((v) => v.status === "AVAILABLE"), value: (v) => String(v.vcfVersion), label: (v) => String(v.vcfVersion), description: (v) => String(v.defaultEsxVersion) } },
      { id: "terms", label: "I agree to the Amazon EVS terms", type: "toggle", placeholder: "I accept the terms and conditions" },
    ] },
    { title: "Networking", fields: [
      { id: "vpc", label: "VPC", type: "select", source: { model: "ec2", operation: "DescribeVpcs", items: (p) => (p.Vpcs as Item[]) ?? [], value: (i) => String(i.VpcId), label: (i) => String(i.VpcId), description: (i) => String(i.CidrBlock) } },
      { id: "subnet", label: "Service access subnet", type: "select", source: (v) => (sv(v.vpc) ? { model: "ec2", operation: "DescribeSubnets", input: { Filters: [{ Name: "vpc-id", Values: [v.vpc] }] }, items: (p) => (p.Subnets as Item[]) ?? [], value: (i) => String(i.SubnetId), label: (i) => String(i.SubnetId), description: (i) => `${i.AvailabilityZone} · ${i.CidrBlock}` } : undefined) },
      { id: "vlanBase", label: "VLAN CIDR base", default: "172.31", description: "The first two octets of the VPC CIDR. The VLAN subnets must fall inside the VPC." },
      { id: "vlanStart", label: "First VLAN third octet", type: "number", default: "200", description: "Ten /24 VLAN subnets are created from here, for example 172.31.200.0/24 to 172.31.209.0/24." },
    ] },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  valid: (v) => Boolean(v.terms) && /^\d{1,3}\.\d{1,3}$/.test(String(v.vlanBase)) && Number(v.vlanStart) >= 0 && Number(v.vlanStart) <= 246,
  submit: async (v) => {
    const initialVlans = Object.fromEntries(vlanNames.map(([key], n) => [key, { cidr: `${v.vlanBase}.${Number(v.vlanStart) + n}.0/24` }]))
    await callAws(M, "CreateEnvironment", { environmentName: v.name, vcfVersion: v.version, termsAccepted: true, vpcId: v.vpc, serviceAccessSubnetId: v.subnet, initialVlans, tags: tagsOf(v), clientToken: token() })
    return `Environment ${v.name} is being created.`
  },
}

export const evsApp: ServiceApp = {
  id: "evs",
  name: "Amazon Elastic VMware Service",
  home: "/evs/environments",
  nav: [{ type: "link", text: "Environments", href: "/evs/environments" }, { type: "link", text: "VCF versions", href: "/evs/versions" }],
  defs: { environments, versions },
  creates: { environments: createEnvironment },
}

export function EvsApp({ path }: { path: string[] }) {
  return <ServiceRouter app={evsApp} path={path.length ? path : ["environments"]} />
}
