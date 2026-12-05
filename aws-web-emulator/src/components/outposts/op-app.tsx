"use client"

import { col, copyField, CountDashboard, dateCol, dateField, MapTags, ob, ServiceRouter, Status, stateCol, stateField, SubTable, sv, tagMap, textField, type FormSpec, type ServiceApp, type Values } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "outposts"
const base = { tagResource: false, model: M, linkColumn: 0 } as const
const tagsOf = (v: Values) => { const t = tagMap((v.tags as { Key: string; Value?: string }[]) ?? []); return Object.keys(t).length ? t : undefined }
const tags = (arn: unknown) => <MapTags model={M} arn={String(arn)} arnKey="ResourceArn" tagsKey="Tags" keysKey="TagKeys" />
const siteSource = { model: M, operation: "ListSites", items: (p: Item) => (p.Sites as Item[]) ?? [], value: (i: Item) => String(i.SiteId), label: (i: Item) => String(i.Name), description: (i: Item) => String(i.SiteId) }
const outpostSource = { model: M, operation: "ListOutposts", items: (p: Item) => (p.Outposts as Item[]) ?? [], value: (i: Item) => String(i.OutpostId), label: (i: Item) => String(i.Name), description: (i: Item) => String(i.OutpostId) }
const address = (a: Item) => [a.AddressLine1, a.AddressLine2, a.City, a.StateOrRegion, a.PostalCode, a.CountryCode].filter(Boolean).join(", ")

const outposts: ResourceDef = {
  ...base,
  path: "/outposts/outposts",
  title: "Outposts",
  singular: "Outpost",
  description: "An Outpost is a pool of AWS compute and storage capacity deployed at your site.",
  operation: "ListOutposts",
  items: (p) => (p.Outposts as Item[]) ?? [],
  key: (i) => String(i.OutpostId),
  display: (i) => String(i.Name),
  columns: [col("name", "Name", (i) => i.Name), col("id", "Outpost ID", (i) => i.OutpostId), stateCol("LifeCycleStatus", "Status"), col("site", "Site ID", (i) => i.SiteId), col("az", "Availability Zone", (i) => i.AvailabilityZone), col("form", "Form factor", (i) => i.SupportedHardwareType)],
  details: [textField("Name", (i) => i.Name), copyField("Outpost ID", (i) => i.OutpostId), copyField("ARN", (i) => i.OutpostArn), stateField("Status", "LifeCycleStatus"), textField("Site ID", (i) => i.SiteId), textField("Availability Zone", (i) => i.AvailabilityZone), textField("Form factor", (i) => i.SupportedHardwareType), textField("Description", (i) => i.Description), textField("Owner", (i) => i.OwnerId)],
  tabs: [
    {
      id: "instances",
      label: "Instance types",
      render: (i) => <SubTable title="Instance types" model={M} operation="GetOutpostInstanceTypes" input={{ OutpostId: i.OutpostId }} items={(p) => (p.InstanceTypes as Item[]) ?? []} trackBy={(t) => String(t.InstanceType)} columns={[{ id: "type", header: "Instance type", cell: (t) => dash(t.InstanceType) }, { id: "vcpus", header: "vCPUs", cell: (t) => dash(t.VCPUs) }]} />,
    },
    {
      id: "assets",
      label: "Assets",
      render: (i) => <SubTable title="Assets" model={M} operation="ListAssets" input={{ OutpostIdentifier: i.OutpostId }} items={(p) => (p.Assets as Item[]) ?? []} trackBy={(a) => String(a.AssetId)} columns={[{ id: "id", header: "Asset ID", cell: (a) => dash(a.AssetId) }, { id: "rack", header: "Rack ID", cell: (a) => dash(a.RackId) }, { id: "type", header: "Asset type", cell: (a) => dash(a.AssetType) }, { id: "state", header: "State", cell: (a) => <Status value={ob(a.ComputeAttributes).State} /> }, { id: "host", header: "Host ID", cell: (a) => dash(ob(a.ComputeAttributes).HostId) }]} />,
    },
    {
      id: "capacity",
      label: "Capacity tasks",
      render: (i) => (
        <SubTable
          title="Capacity tasks"
          description="Capacity tasks change the instance capacity configuration of an Outpost."
          model={M}
          operation="ListCapacityTasks"
          input={{ OutpostIdentifier: i.OutpostId }}
          items={(p) => (p.CapacityTasks as Item[]) ?? []}
          trackBy={(t) => String(t.CapacityTaskId)}
          columns={[{ id: "id", header: "Task ID", cell: (t) => dash(t.CapacityTaskId) }, { id: "status", header: "Status", cell: (t) => <Status value={t.CapacityTaskStatus} /> }, { id: "order", header: "Order ID", cell: (t) => dash(t.OrderId) }, { id: "created", header: "Created", cell: (t) => consoleDate(sv(t.CreationDate)) }]}
          create={{
            title: "Start capacity task",
            sections: [{ title: "Instance pools", fields: [
              { id: "type", label: "Instance type", type: "select", source: { model: M, operation: "GetOutpostInstanceTypes", input: { OutpostId: i.OutpostId }, items: (p) => (p.InstanceTypes as Item[]) ?? [], value: (t) => String(t.InstanceType), label: (t) => String(t.InstanceType) } },
              { id: "count", label: "Count", type: "number", default: "1" },
              { id: "dryRun", label: "Dry run", type: "toggle" },
            ] }],
            submit: async (v) => { const r = await callAws<Item>(M, "StartCapacityTask", { OutpostIdentifier: i.OutpostId, InstancePools: [{ InstanceType: v.type, Count: Number(v.count) }], DryRun: Boolean(v.dryRun) }); return `Capacity task ${r.CapacityTaskId ?? ""} started.` },
          }}
          actions={[{ label: "Cancel task", enabled: (t) => ["REQUESTED", "IN_PROGRESS", "WAITING_FOR_EVACUATION"].includes(String(t.CapacityTaskStatus)), run: (t) => callAws(M, "CancelCapacityTask", { CapacityTaskId: t.CapacityTaskId, OutpostIdentifier: i.OutpostId }) }]}
        />
      ),
    },
    { id: "tags", label: "Tags", render: (i) => tags(i.OutpostArn) },
  ],
  actions: [{ id: "decommission", text: "Start decommission", enabled: (s) => s.length === 1 && s[0].LifeCycleStatus === "ACTIVE", run: (s) => callAws(M, "StartOutpostDecommission", { OutpostIdentifier: s[0].OutpostId, ValidateOnly: false }), success: () => "Decommission started." }],
  create: { label: "Create Outpost", href: "/outposts/outposts/create" },
  deleteAction: { operation: "DeleteOutpost", input: (i) => ({ OutpostId: i.OutpostId }) },
}

const sites: ResourceDef = {
  ...base,
  path: "/outposts/sites",
  title: "Sites",
  singular: "site",
  description: "A site is the physical location where AWS installs your Outposts.",
  operation: "ListSites",
  items: (p) => (p.Sites as Item[]) ?? [],
  key: (i) => String(i.SiteId),
  display: (i) => String(i.Name),
  columns: [col("name", "Name", (i) => i.Name), col("id", "Site ID", (i) => i.SiteId), col("city", "City", (i) => i.OperatingAddressCity), col("country", "Country", (i) => i.OperatingAddressCountryCode), col("desc", "Description", (i) => i.Description)],
  details: [textField("Name", (i) => i.Name), copyField("Site ID", (i) => i.SiteId), copyField("ARN", (i) => i.SiteArn), textField("Description", (i) => i.Description), textField("Notes", (i) => i.Notes), textField("Power draw (kVA)", (i) => ob(i.RackPhysicalProperties).PowerDrawKva), textField("Power phase", (i) => ob(i.RackPhysicalProperties).PowerPhase), textField("Uplink speed", (i) => ob(i.RackPhysicalProperties).UplinkGbps), textField("Fiber optic cable", (i) => ob(i.RackPhysicalProperties).FiberOpticCableType)],
  tabs: [
    {
      id: "address",
      label: "Addresses",
      render: (i) => (
        <SubTable title="Addresses" model={M} operation="GetSiteAddress" input={{ SiteId: i.SiteId, AddressType: "OPERATING_ADDRESS" }} items={(p) => [{ type: "Operating address", ...ob(p.Address) }]} trackBy={(a) => String(a.type)} columns={[{ id: "type", header: "Address type", cell: (a) => dash(a.type) }, { id: "contact", header: "Contact", cell: (a) => `${a.ContactName ?? ""} ${a.ContactPhoneNumber ?? ""}`.trim() || "–" }, { id: "address", header: "Address", cell: (a) => address(a) || "–" }]} />
      ),
    },
    {
      id: "outposts",
      label: "Outposts",
      render: (i) => <SubTable title="Outposts at this site" model={M} operation="ListOutposts" input={{}} items={(p) => ((p.Outposts as Item[]) ?? []).filter((o) => o.SiteId === i.SiteId)} trackBy={(o) => String(o.OutpostId)} columns={[{ id: "name", header: "Name", cell: (o) => dash(o.Name) }, { id: "id", header: "Outpost ID", cell: (o) => dash(o.OutpostId) }, { id: "status", header: "Status", cell: (o) => <Status value={o.LifeCycleStatus} /> }]} />,
    },
    { id: "tags", label: "Tags", render: (i) => tags(i.SiteArn) },
  ],
  create: { label: "Create site", href: "/outposts/sites/create" },
  deleteAction: { operation: "DeleteSite", input: (i) => ({ SiteId: i.SiteId }), warning: "Delete the Outposts at this site first." },
}

const orders: ResourceDef = {
  ...base,
  path: "/outposts/orders",
  title: "Orders",
  singular: "order",
  description: "Orders for Outposts capacity from the catalog.",
  operation: "ListOrders",
  items: (p) => (p.Orders as Item[]) ?? [],
  key: (i) => String(i.OrderId),
  display: (i) => String(i.OrderId),
  columns: [col("id", "Order ID", (i) => i.OrderId), stateCol("Status"), col("outpost", "Outpost ID", (i) => i.OutpostId), col("type", "Order type", (i) => i.OrderType), dateCol("submitted", "Submitted", "OrderSubmissionDate")],
  details: [copyField("Order ID", (i) => i.OrderId), stateField("Status", "Status"), textField("Outpost ID", (i) => i.OutpostId), textField("Order type", (i) => i.OrderType), textField("Line items", (i) => Object.entries(ob(i.LineItemCountsByStatus)).map(([k, v]) => `${k}: ${v}`)), dateField("Submitted", "OrderSubmissionDate"), dateField("Fulfilled", "OrderFulfilledDate")],
  actions: [{ id: "cancel", text: "Cancel order", enabled: (s) => s.length === 1 && ["RECEIVED", "PENDING"].includes(String(s[0].Status)), run: (s) => callAws(M, "CancelOrder", { OrderId: s[0].OrderId }), success: () => "Order canceled." }],
  create: { label: "Place order", href: "/outposts/orders/create" },
}

const catalog: ResourceDef = {
  ...base,
  path: "/outposts/catalog",
  title: "Catalog",
  singular: "catalog item",
  description: "Outposts configurations that you can order.",
  operation: "ListCatalogItems",
  items: (p) => (p.CatalogItems as Item[]) ?? [],
  key: (i) => String(i.CatalogItemId),
  display: (i) => String(i.CatalogItemId),
  columns: [col("id", "Catalog item ID", (i) => i.CatalogItemId), stateCol("ItemStatus"), col("ec2", "EC2 capacity", (i) => ((i.EC2Capacities as Item[] | undefined) ?? []).map((c) => `${c.Family}.${c.MaxSize} × ${c.Quantity}`).join(", ")), col("power", "Power (kVA)", (i) => i.PowerKva), col("weight", "Weight (lbs)", (i) => i.WeightLbs), col("storage", "Storage (TiB)", (i) => (i.SupportedStorage as string[] | undefined)?.join(", "))],
  details: [copyField("Catalog item ID", (i) => i.CatalogItemId), stateField("Status", "ItemStatus"), textField("EC2 capacity", (i) => ((i.EC2Capacities as Item[] | undefined) ?? []).map((c) => `${c.Family}.${c.MaxSize} × ${c.Quantity}`)), textField("Power (kVA)", (i) => i.PowerKva), textField("Weight (lbs)", (i) => i.WeightLbs), textField("Supported uplinks (Gbps)", (i) => i.SupportedUplinkGbps), textField("Storage", (i) => i.SupportedStorage)],
}

const creates: Record<string, FormSpec> = {
  sites: {
    title: "Create site",
    sections: [
      { title: "Site details", fields: [{ id: "name", label: "Site name" }, { id: "desc", label: "Description", optional: true }, { id: "notes", label: "Notes", optional: true }] },
      { title: "Operating address", fields: [
        { id: "contact", label: "Contact name" },
        { id: "phone", label: "Contact phone number", placeholder: "+66 2 000 0000" },
        { id: "line1", label: "Address line 1" },
        { id: "city", label: "City" },
        { id: "state", label: "State or region" },
        { id: "postal", label: "Postal code" },
        { id: "country", label: "Country code", default: "TH", constraint: "Two-letter ISO country code." },
      ] },
      { title: "Rack physical properties", fields: [
        { id: "power", label: "Power draw (kVA)", type: "select", optional: true, options: ["POWER_5_KVA", "POWER_10_KVA", "POWER_15_KVA", "POWER_30_KVA"].map((p) => ({ value: p, label: p.replace("POWER_", "").replace("_KVA", " kVA") })) },
        { id: "uplink", label: "Uplink speed", type: "select", optional: true, options: ["UPLINK_1G", "UPLINK_10G", "UPLINK_40G", "UPLINK_100G"].map((u) => ({ value: u, label: u.replace("UPLINK_", "") })) },
      ] },
      { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
    ],
    submit: async (v) => {
      const addr = { ContactName: v.contact, ContactPhoneNumber: v.phone, AddressLine1: v.line1, City: v.city, StateOrRegion: v.state, PostalCode: v.postal, CountryCode: v.country }
      await callAws(M, "CreateSite", { Name: v.name, ...(sv(v.desc) ? { Description: v.desc } : {}), ...(sv(v.notes) ? { Notes: v.notes } : {}), OperatingAddress: addr, ShippingAddress: addr, ...(sv(v.power) || sv(v.uplink) ? { RackPhysicalProperties: { ...(sv(v.power) ? { PowerDrawKva: v.power } : {}), ...(sv(v.uplink) ? { UplinkGbps: v.uplink } : {}) } } : {}), Tags: tagsOf(v) })
      return `Site ${v.name} created.`
    },
  },
  outposts: {
    title: "Create Outpost",
    sections: [
      { title: "Outpost details", fields: [
        { id: "name", label: "Name" },
        { id: "site", label: "Site", type: "select", source: siteSource },
        { id: "az", label: "Availability Zone", type: "select", default: "ap-southeast-7a", options: ["ap-southeast-7a", "ap-southeast-7b", "ap-southeast-7c"].map((z) => ({ value: z, label: z })) },
        { id: "hardware", label: "Form factor", type: "select", default: "RACK", options: [{ value: "RACK", label: "Rack" }, { value: "SERVER", label: "Server" }] },
        { id: "desc", label: "Description", optional: true },
      ] },
      { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
    ],
    submit: async (v) => { await callAws(M, "CreateOutpost", { Name: v.name, SiteId: v.site, AvailabilityZone: v.az, SupportedHardwareType: v.hardware, ...(sv(v.desc) ? { Description: v.desc } : {}), Tags: tagsOf(v) }); return `Outpost ${v.name} created.` },
  },
  orders: {
    title: "Place order",
    sections: [{ title: "Order", fields: [
      { id: "outpost", label: "Outpost", type: "select", source: outpostSource },
      { id: "item", label: "Catalog item", type: "select", source: { model: M, operation: "ListCatalogItems", items: (p) => (p.CatalogItems as Item[]) ?? [], value: (c) => String(c.CatalogItemId), label: (c) => String(c.CatalogItemId), description: (c) => ((c.EC2Capacities as Item[] | undefined) ?? []).map((x) => `${x.Family}.${x.MaxSize} × ${x.Quantity}`).join(", ") } },
      { id: "quantity", label: "Quantity", type: "number", default: "1" },
      { id: "payment", label: "Payment option", type: "select", default: "ALL_UPFRONT", options: [{ value: "ALL_UPFRONT", label: "All upfront" }, { value: "PARTIAL_UPFRONT", label: "Partial upfront" }, { value: "NO_UPFRONT", label: "No upfront" }] },
      { id: "term", label: "Term", type: "select", default: "THREE_YEARS", options: [{ value: "ONE_YEAR", label: "1 year" }, { value: "THREE_YEARS", label: "3 years" }] },
    ] }],
    submit: async (v) => { const r = await callAws<Item>(M, "CreateOrder", { OutpostIdentifier: v.outpost, LineItems: [{ CatalogItemId: v.item, Quantity: Number(v.quantity) }], PaymentOption: v.payment, PaymentTerm: v.term }); return `Order ${ob(r.Order).OrderId} placed.` },
  },
}

export const opApp: ServiceApp = {
  id: "outposts",
  name: "AWS Outposts",
  home: "/outposts",
  nav: [
    { type: "link", text: "Dashboard", href: "/outposts" },
    { type: "link", text: "Outposts", href: "/outposts/outposts" },
    { type: "link", text: "Sites", href: "/outposts/sites" },
    { type: "link", text: "Orders", href: "/outposts/orders" },
    { type: "link", text: "Catalog", href: "/outposts/catalog" },
  ],
  defs: { outposts, sites, orders, catalog },
  creates,
  dashboard: () => <CountDashboard app={opApp} title="AWS Outposts" description="Run AWS infrastructure and services on premises." sections={["outposts", "sites", "orders", "catalog"]} />,
}

export function OutpostsApp({ path }: { path: string[] }) {
  return <ServiceRouter app={opApp} path={path} />
}
