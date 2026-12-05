"use client"

import { col, copyField, CountDashboard, dateCol, dateField, ob, ServiceRouter, Status, stateCol, SubTable, sv, TagsPanel, textField, type FormSpec, type ServiceApp, type Values } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "lightsail"
const base = { tagResource: false, model: M, linkColumn: 0 } as const
const azs = ["ap-southeast-1a", "ap-southeast-1b", "ap-southeast-1c"].map((z) => ({ value: z, label: `Zone A (${z})`.replace("Zone A", `Zone ${z.slice(-1).toUpperCase()}`) }))
const tagsOf = (v: Values) => { const t = ((v.tags as { Key: string; Value?: string }[]) ?? []).filter((x) => x.Key).map((x) => ({ key: x.Key, value: x.Value ?? "" })); return t.length ? t : undefined }
const stateName = (i: Item) => ob(i.state).name ?? i.state
const instanceSource = { model: M, operation: "GetInstances", items: (p: Item) => (p.instances as Item[]) ?? [], value: (i: Item) => String(i.name), label: (i: Item) => String(i.name), description: (i: Item) => `${i.blueprintName ?? ""} · ${ob(i.location).availabilityZone ?? ""}` }

const tags = (i: Item) => (
  <TagsPanel
    id={`ls-${i.arn}`}
    load={async () => ((i.tags as { key: string; value?: string }[] | undefined) ?? []).map((t) => ({ Key: t.key, Value: t.value ?? "" }))}
    save={async (add, remove) => {
      if (remove.length) await callAws(M, "UntagResource", { resourceName: i.name, resourceArn: i.arn, tagKeys: remove })
      if (add.length) await callAws(M, "TagResource", { resourceName: i.name, resourceArn: i.arn, tags: add.map((t) => ({ key: t.Key, value: t.Value ?? "" })) })
    }}
  />
)
const tagsTab = { id: "tags", label: "Tags", render: (i: Item) => tags(i) }

const instances: ResourceDef = {
  ...base,
  path: "/lightsail/instances",
  title: "Instances",
  singular: "instance",
  description: "Lightsail instances are virtual private servers with predictable monthly pricing.",
  operation: "GetInstances",
  items: (p) => (p.instances as Item[]) ?? [],
  key: (i) => String(i.name),
  display: (i) => String(i.name),
  columns: [col("name", "Name", (i) => i.name), { id: "state", label: "Status", value: (i: Item) => <Status value={stateName(i)} /> }, col("blueprint", "Blueprint", (i) => i.blueprintName), col("bundle", "Plan", (i) => i.bundleId), col("ip", "Public IP", (i) => i.publicIpAddress), col("private", "Private IP", (i) => i.privateIpAddress), col("zone", "Zone", (i) => ob(i.location).availabilityZone)],
  details: [
    textField("Name", (i) => i.name),
    copyField("ARN", (i) => i.arn),
    { label: "Status", value: (i: Item) => <Status value={stateName(i)} /> },
    textField("Blueprint", (i) => i.blueprintName),
    textField("Plan", (i) => `${i.bundleId} · ${ob(i.hardware).cpuCount ?? "–"} vCPUs · ${ob(i.hardware).ramSizeInGb ?? "–"} GB RAM`),
    copyField("Public IPv4 address", (i) => i.publicIpAddress),
    textField("Private IPv4 address", (i) => i.privateIpAddress),
    textField("IPv6 addresses", (i) => i.ipv6Addresses),
    textField("Static IP", (i) => (i.isStaticIp ? "Yes" : "No")),
    textField("Zone", (i) => ob(i.location).availabilityZone),
    textField("Key pair", (i) => i.sshKeyName),
    textField("Username", (i) => i.username),
    dateField("Created", "createdAt"),
  ],
  tabs: [
    {
      id: "networking",
      label: "Networking",
      render: (i) => (
        <SubTable
          title="IPv4 firewall"
          description="Create rules to open ports to the internet, or to a specific IPv4 address or range."
          model={M}
          operation="GetInstancePortStates"
          input={{ instanceName: i.name }}
          items={(p) => (p.portStates as Item[]) ?? []}
          trackBy={(r) => `${r.protocol}-${r.fromPort}-${r.toPort}`}
          columns={[
            { id: "app", header: "Application", cell: (r) => (r.fromPort === 22 ? "SSH" : r.fromPort === 80 ? "HTTP" : r.fromPort === 443 ? "HTTPS" : r.fromPort === 3389 ? "RDP" : "Custom") },
            { id: "protocol", header: "Protocol", cell: (r) => String(r.protocol).toUpperCase() },
            { id: "port", header: "Port or range", cell: (r) => (r.fromPort === r.toPort ? String(r.fromPort) : `${r.fromPort} - ${r.toPort}`) },
            { id: "restricted", header: "Restricted to", cell: (r) => ((r.cidrs as string[] | undefined) ?? []).join(", ") || "Any IPv4 address" },
            { id: "state", header: "State", cell: (r) => <Status value={r.state} /> },
          ]}
          create={{
            title: "Add rule",
            sections: [{ title: "Firewall rule", fields: [
              { id: "protocol", label: "Protocol", type: "select", default: "tcp", options: [{ value: "tcp", label: "TCP" }, { value: "udp", label: "UDP" }, { value: "all", label: "All" }, { value: "icmp", label: "ICMP" }] },
              { id: "from", label: "From port", type: "number", default: "80" },
              { id: "to", label: "To port", type: "number", default: "80" },
              { id: "cidr", label: "Restrict to IP address", optional: true, placeholder: "203.0.113.0/24" },
            ] }],
            submit: async (v) => { await callAws(M, "OpenInstancePublicPorts", { instanceName: i.name, portInfo: { protocol: v.protocol, fromPort: Number(v.from), toPort: Number(v.to), ...(sv(v.cidr) ? { cidrs: [v.cidr] } : {}) } }); return "Firewall rule added." },
          }}
          remove={{ run: (r) => callAws(M, "CloseInstancePublicPorts", { instanceName: i.name, portInfo: { protocol: r.protocol, fromPort: r.fromPort, toPort: r.toPort, ...(((r.cidrs as string[] | undefined) ?? []).length ? { cidrs: r.cidrs } : {}) } }) }}
        />
      ),
    },
    {
      id: "snapshots",
      label: "Snapshots",
      render: (i) => (
        <SubTable
          title="Manual snapshots"
          model={M}
          operation="GetInstanceSnapshots"
          input={{}}
          items={(p) => ((p.instanceSnapshots as Item[]) ?? []).filter((s) => s.fromInstanceName === i.name)}
          trackBy={(s) => String(s.name)}
          columns={[{ id: "name", header: "Snapshot", cell: (s) => dash(s.name) }, { id: "state", header: "State", cell: (s) => <Status value={s.state} /> }, { id: "size", header: "Size", cell: (s) => `${s.sizeInGb ?? "–"} GB` }, { id: "created", header: "Created", cell: (s) => consoleDate(sv(s.createdAt)) }]}
          create={{ title: "Create snapshot", sections: [{ title: "Snapshot", fields: [{ id: "name", label: "Snapshot name", default: `${i.name}-snapshot` }] }], submit: async (v) => { await callAws(M, "CreateInstanceSnapshot", { instanceName: i.name, instanceSnapshotName: v.name }); return `Snapshot ${v.name} is being created.` } }}
          remove={{ run: (s) => callAws(M, "DeleteInstanceSnapshot", { instanceSnapshotName: s.name }) }}
        />
      ),
    },
    {
      id: "storage",
      label: "Storage",
      render: (i) => (
        <SubTable
          title="Disks"
          model={M}
          operation="GetInstance"
          input={{ instanceName: i.name }}
          items={(p) => (ob(ob(p.instance).hardware).disks as Item[]) ?? []}
          trackBy={(d) => String(d.path ?? d.name)}
          columns={[{ id: "name", header: "Disk", cell: (d) => (d.isSystemDisk ? "System disk" : dash(d.name)) }, { id: "size", header: "Size", cell: (d) => `${d.sizeInGb} GB` }, { id: "path", header: "Path", cell: (d) => dash(d.path) }, { id: "state", header: "State", cell: (d) => <Status value={d.state} /> }]}
        />
      ),
    },
    tagsTab,
  ],
  actions: [
    { id: "start", text: "Start", enabled: (s) => s.length === 1 && stateName(s[0]) === "stopped", run: (s) => callAws(M, "StartInstance", { instanceName: s[0].name }), success: () => "Starting instance." },
    { id: "stop", text: "Stop", enabled: (s) => s.length === 1 && stateName(s[0]) === "running", run: (s) => callAws(M, "StopInstance", { instanceName: s[0].name }), success: () => "Stopping instance." },
    { id: "reboot", text: "Reboot", enabled: (s) => s.length === 1 && stateName(s[0]) === "running", run: (s) => callAws(M, "RebootInstance", { instanceName: s[0].name }), success: () => "Rebooting instance." },
  ],
  create: { label: "Create instance", href: "/lightsail/instances/create" },
  deleteAction: { operation: "DeleteInstance", input: (i) => ({ instanceName: i.name }) },
}

const simple = (path: string, title: string, singular: string, operation: string, listKey: string, extra: Partial<ResourceDef>): ResourceDef => ({
  ...base,
  path: `/lightsail/${path}`,
  title,
  singular,
  operation,
  items: (p) => (p[listKey] as Item[]) ?? [],
  key: (i) => String(i.name),
  display: (i) => String(i.name),
  columns: [col("name", "Name", (i) => i.name), stateCol("state"), dateCol("created", "Created", "createdAt")],
  details: [textField("Name", (i) => i.name), copyField("ARN", (i) => i.arn), { label: "State", value: (i: Item) => <Status value={stateName(i)} /> }, textField("Zone", (i) => ob(i.location).availabilityZone ?? ob(i.location).regionName), dateField("Created", "createdAt")],
  tabs: [tagsTab],
  ...extra,
})

const containers = simple("containers", "Container services", "container service", "GetContainerServices", "containerServices", {
  columns: [col("name", "Name", (i) => i.containerServiceName), stateCol("state"), col("power", "Power", (i) => i.power), col("scale", "Scale", (i) => i.scale), col("url", "Public domain", (i) => i.url), dateCol("created", "Created", "createdAt")],
  key: (i) => String(i.containerServiceName),
  display: (i) => String(i.containerServiceName),
  details: [textField("Name", (i) => i.containerServiceName), copyField("ARN", (i) => i.arn), stateField2("State", "state"), textField("Power", (i) => i.power), textField("Scale", (i) => i.scale), copyField("Public domain", (i) => i.url), textField("Private domain", (i) => i.privateDomainName), textField("Current deployment", (i) => ob(i.currentDeployment).version), dateField("Created", "createdAt")],
  tabs: [{ id: "tags", label: "Tags", render: (i: Item) => tags({ ...i, name: i.containerServiceName }) }],
  actions: [{ id: "disable", text: "Disable", enabled: (s) => s.length === 1 && !s[0].isDisabled, run: (s) => callAws(M, "UpdateContainerService", { serviceName: s[0].containerServiceName, isDisabled: true }), success: () => "Container service disabled." }],
  create: { label: "Create container service", href: "/lightsail/containers/create" },
  deleteAction: { operation: "DeleteContainerService", input: (i) => ({ serviceName: i.containerServiceName }) },
})

function stateField2(label: string, key: string) {
  return { label, value: (i: Item) => <Status value={i[key]} /> }
}

const databases = simple("databases", "Databases", "database", "GetRelationalDatabases", "relationalDatabases", {
  columns: [col("name", "Name", (i) => i.name), stateCol("state"), col("engine", "Engine", (i) => `${i.engine ?? ""} ${i.engineVersion ?? ""}`), col("bundle", "Plan", (i) => i.relationalDatabaseBundleId), col("endpoint", "Endpoint", (i) => ob(i.masterEndpoint).address), col("zone", "Zone", (i) => ob(i.location).availabilityZone)],
  details: [textField("Name", (i) => i.name), copyField("ARN", (i) => i.arn), stateField2("State", "state"), textField("Engine", (i) => `${i.engine ?? ""} ${i.engineVersion ?? ""}`), textField("Plan", (i) => i.relationalDatabaseBundleId), copyField("Endpoint", (i) => ob(i.masterEndpoint).address), textField("Port", (i) => ob(i.masterEndpoint).port), textField("User name", (i) => i.masterUsername), textField("Database name", (i) => i.masterDatabaseName), textField("Public mode", (i) => (i.publiclyAccessible ? "Public" : "Private")), textField("Backup retention", (i) => (i.backupRetentionEnabled ? "Enabled" : "Disabled")), dateField("Created", "createdAt")],
  actions: [
    { id: "stop", text: "Stop", enabled: (s) => s.length === 1 && s[0].state === "available", run: (s) => callAws(M, "StopRelationalDatabase", { relationalDatabaseName: s[0].name }), success: () => "Stopping database." },
    { id: "start", text: "Start", enabled: (s) => s.length === 1 && s[0].state === "stopped", run: (s) => callAws(M, "StartRelationalDatabase", { relationalDatabaseName: s[0].name }), success: () => "Starting database." },
    { id: "reboot", text: "Reboot", enabled: (s) => s.length === 1 && s[0].state === "available", run: (s) => callAws(M, "RebootRelationalDatabase", { relationalDatabaseName: s[0].name }), success: () => "Rebooting database." },
  ],
  create: { label: "Create database", href: "/lightsail/databases/create" },
  deleteAction: { operation: "DeleteRelationalDatabase", input: (i) => ({ relationalDatabaseName: i.name, skipFinalSnapshot: true }) },
})

const staticIps = simple("static-ips", "Static IPs", "static IP", "GetStaticIps", "staticIps", {
  columns: [col("name", "Name", (i) => i.name), col("ip", "IP address", (i) => i.ipAddress), col("attached", "Attached to", (i) => i.attachedTo ?? "Not attached"), col("zone", "Region", (i) => ob(i.location).regionName)],
  details: [textField("Name", (i) => i.name), copyField("ARN", (i) => i.arn), copyField("IP address", (i) => i.ipAddress), textField("Attached to", (i) => i.attachedTo ?? "Not attached")],
  tabs: [],
  actions: [{ id: "detach", text: "Detach", enabled: (s) => s.length === 1 && Boolean(s[0].isAttached), run: (s) => callAws(M, "DetachStaticIp", { staticIpName: s[0].name }), success: () => "Static IP detached." }],
  create: { label: "Create static IP", href: "/lightsail/static-ips/create" },
  deleteAction: { operation: "ReleaseStaticIp", input: (i) => ({ staticIpName: i.name }) },
})

const disks = simple("disks", "Disks", "disk", "GetDisks", "disks", {
  columns: [col("name", "Name", (i) => i.name), stateCol("state"), col("size", "Size", (i) => `${i.sizeInGb} GB`), col("attached", "Attached to", (i) => i.attachedTo ?? "Not attached"), col("path", "Path", (i) => i.path), col("zone", "Zone", (i) => ob(i.location).availabilityZone)],
  details: [textField("Name", (i) => i.name), copyField("ARN", (i) => i.arn), stateField2("State", "state"), textField("Size", (i) => `${i.sizeInGb} GB`), textField("Attached to", (i) => i.attachedTo ?? "Not attached"), textField("Path", (i) => i.path), textField("Zone", (i) => ob(i.location).availabilityZone), dateField("Created", "createdAt")],
  actions: [{ id: "detach", text: "Detach", enabled: (s) => s.length === 1 && Boolean(s[0].isAttached), run: (s) => callAws(M, "DetachDisk", { diskName: s[0].name }), success: () => "Detaching disk." }],
  create: { label: "Create disk", href: "/lightsail/disks/create" },
  deleteAction: { operation: "DeleteDisk", input: (i) => ({ diskName: i.name }), warning: "Detach the disk first." },
})

const buckets = simple("buckets", "Buckets", "bucket", "GetBuckets", "buckets", {
  columns: [col("name", "Name", (i) => i.name), stateCol2("state"), col("bundle", "Plan", (i) => i.bundleId), col("url", "Endpoint", (i) => i.url), col("access", "Access", (i) => ob(i.accessRules).getObject)],
  details: [textField("Name", (i) => i.name), copyField("ARN", (i) => i.arn), textField("Plan", (i) => i.bundleId), copyField("Endpoint", (i) => i.url), textField("Object access", (i) => ob(i.accessRules).getObject), textField("Versioning", (i) => i.objectVersioning), dateField("Created", "createdAt")],
  actions: [
    { id: "public", text: "Make objects public", enabled: (s) => s.length === 1, run: (s) => callAws(M, "UpdateBucket", { bucketName: s[0].name, accessRules: { getObject: "public" } }), success: () => "Bucket objects are public." },
    { id: "private", text: "Make objects private", enabled: (s) => s.length === 1, run: (s) => callAws(M, "UpdateBucket", { bucketName: s[0].name, accessRules: { getObject: "private" } }), success: () => "Bucket objects are private." },
  ],
  create: { label: "Create bucket", href: "/lightsail/buckets/create" },
  deleteAction: { operation: "DeleteBucket", input: (i) => ({ bucketName: i.name, forceDelete: true }) },
})

function stateCol2(key: string) {
  return { id: "state", label: "State", value: (i: Item) => <Status value={ob(i[key]).code ?? i[key]} /> }
}

const domains = simple("domains", "Domains & DNS", "DNS zone", "GetDomains", "domains", {
  columns: [col("name", "Domain", (i) => i.name), col("records", "Records", (i) => ((i.domainEntries as unknown[] | undefined) ?? []).length), dateCol("created", "Created", "createdAt")],
  details: [textField("Domain", (i) => i.name), copyField("ARN", (i) => i.arn), dateField("Created", "createdAt")],
  tabs: [
    {
      id: "records",
      label: "DNS records",
      render: (i) => (
        <SubTable
          title="DNS records"
          model={M}
          operation="GetDomain"
          input={{ domainName: i.name }}
          items={(p) => (ob(p.domain).domainEntries as Item[]) ?? []}
          trackBy={(e) => String(e.id ?? `${e.name}-${e.type}`)}
          columns={[{ id: "type", header: "Type", cell: (e) => dash(e.type) }, { id: "name", header: "Record name", cell: (e) => dash(e.name) }, { id: "target", header: "Resolves to", cell: (e) => dash(e.target) }]}
          create={{
            title: "Add record",
            sections: [{ title: "Record", fields: [
              { id: "type", label: "Record type", type: "select", default: "A", options: ["A", "AAAA", "CNAME", "MX", "NS", "SRV", "TXT"].map((t) => ({ value: t, label: t })) },
              { id: "name", label: "Record name", placeholder: `www.${i.name}` },
              { id: "target", label: "Resolves to", placeholder: "192.0.2.10" },
            ] }],
            submit: async (v) => { await callAws(M, "CreateDomainEntry", { domainName: i.name, domainEntry: { name: v.name, type: v.type, target: v.target } }); return "DNS record added." },
          }}
          remove={{ run: (e) => callAws(M, "DeleteDomainEntry", { domainName: i.name, domainEntry: { id: e.id, name: e.name, type: e.type, target: e.target } }) }}
        />
      ),
    },
    tagsTab,
  ],
  create: { label: "Create DNS zone", href: "/lightsail/domains/create" },
  deleteAction: { operation: "DeleteDomain", input: (i) => ({ domainName: i.name }) },
})

const loadBalancers = simple("load-balancers", "Load balancers", "load balancer", "GetLoadBalancers", "loadBalancers", {
  columns: [col("name", "Name", (i) => i.name), stateCol("state"), col("dns", "DNS name", (i) => i.dnsName), col("port", "Instance port", (i) => i.instancePort), col("targets", "Target instances", (i) => ((i.instanceHealthSummary as unknown[] | undefined) ?? []).length)],
  details: [textField("Name", (i) => i.name), copyField("ARN", (i) => i.arn), stateField2("State", "state"), copyField("DNS name", (i) => i.dnsName), textField("Protocol", (i) => i.protocol), textField("Instance port", (i) => i.instancePort), textField("Health check path", (i) => i.healthCheckPath), dateField("Created", "createdAt")],
  tabs: [
    {
      id: "targets",
      label: "Target instances",
      render: (i) => (
        <SubTable
          title="Target instances"
          model={M}
          operation="GetLoadBalancer"
          input={{ loadBalancerName: i.name }}
          items={(p) => (ob(p.loadBalancer).instanceHealthSummary as Item[]) ?? []}
          trackBy={(t) => String(t.instanceName)}
          columns={[{ id: "name", header: "Instance", cell: (t) => dash(t.instanceName) }, { id: "health", header: "Health", cell: (t) => <Status value={t.instanceHealth} /> }, { id: "reason", header: "Reason", cell: (t) => dash(t.instanceHealthReason) }]}
          create={{ title: "Attach instances", sections: [{ title: "Instances", fields: [{ id: "instances", label: "Instances", type: "multiselect", source: instanceSource }] }], submit: async (v) => { await callAws(M, "AttachInstancesToLoadBalancer", { loadBalancerName: i.name, instanceNames: v.instances }); return "Instances attached." } }}
          remove={{ label: "Detach", run: (t) => callAws(M, "DetachInstancesFromLoadBalancer", { loadBalancerName: i.name, instanceNames: [t.instanceName] }) }}
        />
      ),
    },
    tagsTab,
  ],
  create: { label: "Create load balancer", href: "/lightsail/load-balancers/create" },
  deleteAction: { operation: "DeleteLoadBalancer", input: (i) => ({ loadBalancerName: i.name }) },
})

const snapshots = simple("snapshots", "Snapshots", "snapshot", "GetInstanceSnapshots", "instanceSnapshots", {
  columns: [col("name", "Name", (i) => i.name), stateCol("state"), col("from", "Source instance", (i) => i.fromInstanceName), col("size", "Size", (i) => `${i.sizeInGb ?? "–"} GB`), dateCol("created", "Created", "createdAt")],
  details: [textField("Name", (i) => i.name), copyField("ARN", (i) => i.arn), stateField2("State", "state"), textField("Source instance", (i) => i.fromInstanceName), textField("Blueprint", (i) => i.fromBlueprintId), textField("Plan", (i) => i.fromBundleId), textField("Size", (i) => `${i.sizeInGb ?? "–"} GB`), dateField("Created", "createdAt")],
  deleteAction: { operation: "DeleteInstanceSnapshot", input: (i) => ({ instanceSnapshotName: i.name }) },
})

const keyPairs = simple("key-pairs", "SSH keys", "key pair", "GetKeyPairs", "keyPairs", {
  columns: [col("name", "Name", (i) => i.name), col("fingerprint", "Fingerprint", (i) => i.fingerprint), dateCol("created", "Created", "createdAt")],
  details: [textField("Name", (i) => i.name), copyField("ARN", (i) => i.arn), copyField("Fingerprint", (i) => i.fingerprint), dateField("Created", "createdAt")],
  create: { label: "Create key pair", href: "/lightsail/key-pairs/create" },
  deleteAction: { operation: "DeleteKeyPair", input: (i) => ({ keyPairName: i.name }) },
})

const creates: Record<string, FormSpec> = {
  instances: {
    title: "Create an instance",
    sections: [
      { title: "Instance location", fields: [{ id: "zone", label: "Availability Zone", type: "select", default: "ap-southeast-1a", options: azs, description: "Lightsail isn't available in Asia Pacific (Thailand), so instances run in Asia Pacific (Singapore)." }] },
      { title: "Pick your instance image", fields: [{ id: "blueprint", label: "Blueprint", type: "select", default: "amazon_linux_2023", source: { model: M, operation: "GetBlueprints", items: (p) => (p.blueprints as Item[]) ?? [], value: (b) => String(b.blueprintId), label: (b) => String(b.name), description: (b) => `${b.group ?? ""} · ${b.type ?? ""}` } }] },
      { title: "Choose your instance plan", fields: [{ id: "bundle", label: "Plan", type: "select", default: "nano_3_0", source: { model: M, operation: "GetBundles", items: (p) => ((p.bundles as Item[]) ?? []).filter((b) => b.isActive !== false), value: (b) => String(b.bundleId), label: (b) => `$${b.price} USD/month`, description: (b) => `${b.cpuCount} vCPUs · ${b.ramSizeInGb} GB memory · ${b.diskSizeInGb} GB SSD · ${b.transferPerMonthInGb} GB transfer` } }] },
      { title: "Identify your instance", fields: [{ id: "name", label: "Instance name" }, { id: "count", label: "Number of instances", type: "number", default: "1" }, { id: "key", label: "SSH key pair", type: "select", optional: true, source: { model: M, operation: "GetKeyPairs", items: (p) => (p.keyPairs as Item[]) ?? [], value: (k) => String(k.name), label: (k) => String(k.name) } }] },
      { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
    ],
    submit: async (v) => {
      const n = Math.max(1, Number(v.count) || 1)
      const names = n === 1 ? [String(v.name)] : Array.from({ length: n }, (_, k) => `${v.name}-${k + 1}`)
      await callAws(M, "CreateInstances", { instanceNames: names, availabilityZone: v.zone, blueprintId: v.blueprint, bundleId: v.bundle, ...(sv(v.key) ? { keyPairName: v.key } : {}), tags: tagsOf(v) })
      return `Creating ${names.join(", ")}.`
    },
  },
  containers: {
    title: "Create a container service",
    sections: [{ title: "Container service", fields: [
      { id: "name", label: "Service name" },
      { id: "power", label: "Power", type: "select", default: "nano", options: ["nano", "micro", "small", "medium", "large", "xlarge"].map((p) => ({ value: p, label: p })) },
      { id: "scale", label: "Scale", type: "number", default: "1" },
      { id: "tags", label: "Tags", type: "tags" },
    ] }],
    submit: async (v) => { await callAws(M, "CreateContainerService", { serviceName: v.name, power: v.power, scale: Number(v.scale), tags: tagsOf(v) }); return `Container service ${v.name} is being created.` },
  },
  databases: {
    title: "Create a database",
    sections: [{ title: "Database", fields: [
      { id: "zone", label: "Availability Zone", type: "select", default: "ap-southeast-1a", options: azs },
      { id: "blueprint", label: "Database engine", type: "select", source: { model: M, operation: "GetRelationalDatabaseBlueprints", items: (p) => (p.blueprints as Item[]) ?? [], value: (b) => String(b.blueprintId), label: (b) => `${b.engineDescription ?? b.engine} ${b.engineVersion ?? ""}`, description: (b) => String(b.blueprintId) } },
      { id: "bundle", label: "Plan", type: "select", source: { model: M, operation: "GetRelationalDatabaseBundles", items: (p) => (p.bundles as Item[]) ?? [], value: (b) => String(b.bundleId), label: (b) => `$${b.price} USD/month`, description: (b) => `${b.ramSizeInGb} GB RAM · ${b.diskSizeInGb} GB SSD${b.isActive === false ? " · inactive" : ""}` } },
      { id: "name", label: "Database name (resource)" },
      { id: "dbname", label: "Master database name", default: "dbmaster" },
      { id: "user", label: "Master user name", default: "dbmasteruser" },
      { id: "tags", label: "Tags", type: "tags" },
    ] }],
    submit: async (v) => { await callAws(M, "CreateRelationalDatabase", { relationalDatabaseName: v.name, availabilityZone: v.zone, relationalDatabaseBlueprintId: v.blueprint, relationalDatabaseBundleId: v.bundle, masterDatabaseName: v.dbname, masterUsername: v.user, tags: tagsOf(v) }); return `Database ${v.name} is being created.` },
  },
  "static-ips": {
    title: "Create static IP",
    sections: [{ title: "Static IP", fields: [{ id: "name", label: "Static IP name" }, { id: "instance", label: "Attach to an instance", type: "select", optional: true, source: instanceSource }] }],
    submit: async (v) => { await callAws(M, "AllocateStaticIp", { staticIpName: v.name }); if (sv(v.instance)) await callAws(M, "AttachStaticIp", { staticIpName: v.name, instanceName: v.instance }); return `Static IP ${v.name} created.` },
  },
  disks: {
    title: "Create a disk",
    sections: [{ title: "Disk", fields: [{ id: "zone", label: "Availability Zone", type: "select", default: "ap-southeast-1a", options: azs }, { id: "name", label: "Disk name" }, { id: "size", label: "Size (GB)", type: "number", default: "8" }, { id: "instance", label: "Attach to instance", type: "select", optional: true, source: instanceSource }, { id: "path", label: "Disk path", default: "/dev/xvdf", show: (v) => Boolean(sv(v.instance)) }, { id: "tags", label: "Tags", type: "tags" }] }],
    submit: async (v) => { await callAws(M, "CreateDisk", { diskName: v.name, availabilityZone: v.zone, sizeInGb: Number(v.size), tags: tagsOf(v) }); if (sv(v.instance)) await callAws(M, "AttachDisk", { diskName: v.name, instanceName: v.instance, diskPath: v.path }); return `Disk ${v.name} created.` },
  },
  buckets: {
    title: "Create a bucket",
    sections: [{ title: "Bucket", fields: [{ id: "name", label: "Bucket name" }, { id: "bundle", label: "Storage plan", type: "select", source: { model: M, operation: "GetBucketBundles", items: (p) => (p.bundles as Item[]) ?? [], value: (b) => String(b.bundleId), label: (b) => `$${b.price} USD/month`, description: (b) => `${b.storagePerMonthInGb} GB storage · ${b.transferPerMonthInGb} GB transfer` } }, { id: "versioning", label: "Enable object versioning", type: "toggle" }, { id: "tags", label: "Tags", type: "tags" }] }],
    submit: async (v) => { await callAws(M, "CreateBucket", { bucketName: v.name, bundleId: v.bundle, enableObjectVersioning: Boolean(v.versioning), tags: tagsOf(v) }); return `Bucket ${v.name} created.` },
  },
  domains: {
    title: "Create DNS zone",
    sections: [{ title: "Domain", fields: [{ id: "name", label: "Domain", placeholder: "example.com" }, { id: "tags", label: "Tags", type: "tags" }] }],
    submit: async (v) => { await callAws(M, "CreateDomain", { domainName: v.name, tags: tagsOf(v) }); return `DNS zone ${v.name} created.` },
  },
  "load-balancers": {
    title: "Create a load balancer",
    sections: [{ title: "Load balancer", fields: [{ id: "name", label: "Name" }, { id: "port", label: "Instance port", type: "number", default: "80" }, { id: "path", label: "Health check path", default: "/" }, { id: "tags", label: "Tags", type: "tags" }] }],
    submit: async (v) => { await callAws(M, "CreateLoadBalancer", { loadBalancerName: v.name, instancePort: Number(v.port), healthCheckPath: v.path, tags: tagsOf(v) }); return `Load balancer ${v.name} is being created.` },
  },
  "key-pairs": {
    title: "Create key pair",
    sections: [{ title: "Key pair", fields: [{ id: "name", label: "Key pair name" }] }],
    submit: async (v) => { await callAws(M, "CreateKeyPair", { keyPairName: v.name }); return `Key pair ${v.name} created. Lightsail shows the private key only when you create it.` },
  },
}

export const lsApp: ServiceApp = {
  id: "lightsail",
  name: "Amazon Lightsail",
  home: "/lightsail",
  nav: [
    { type: "link", text: "Home", href: "/lightsail" },
    { type: "link", text: "Instances", href: "/lightsail/instances" },
    { type: "link", text: "Containers", href: "/lightsail/containers" },
    { type: "link", text: "Databases", href: "/lightsail/databases" },
    { type: "section", text: "Networking", items: [{ type: "link", text: "Static IPs", href: "/lightsail/static-ips" }, { type: "link", text: "Load balancers", href: "/lightsail/load-balancers" }, { type: "link", text: "Domains & DNS", href: "/lightsail/domains" }] },
    { type: "section", text: "Storage", items: [{ type: "link", text: "Disks", href: "/lightsail/disks" }, { type: "link", text: "Buckets", href: "/lightsail/buckets" }] },
    { type: "link", text: "Snapshots", href: "/lightsail/snapshots" },
    { type: "link", text: "SSH keys", href: "/lightsail/key-pairs" },
  ],
  defs: { instances, containers, databases, "static-ips": staticIps, "load-balancers": loadBalancers, domains, disks, buckets, snapshots, "key-pairs": keyPairs },
  creates,
  dashboard: () => <CountDashboard app={lsApp} title="Amazon Lightsail" description="Lightsail resources run in Asia Pacific (Singapore) because Lightsail isn't available in Asia Pacific (Thailand)." sections={["instances", "containers", "databases", "static-ips", "load-balancers", "disks", "buckets", "domains"]} />,
}

export function LightsailApp({ path }: { path: string[] }) {
  return <ServiceRouter app={lsApp} path={path} />
}
