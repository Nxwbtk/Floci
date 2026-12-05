"use client"

import { col, copyField, CountDashboard, dateCol, dateField, MapTags, ob, ServiceRouter, Status, stateCol, stateField, SubTable, sv, tagMap, textField, type FormSpec, type ServiceApp, type Values } from "@/components/console/service-app"
import { dash, type Item, type ResourceDef } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "eks"
const base = { tagResource: false, model: M, linkColumn: 0 } as const
const tagsOf = (v: Values) => { const t = tagMap((v.tags as { Key: string; Value?: string }[]) ?? []); return Object.keys(t).length ? t : undefined }
const roleSource = { model: "iam", operation: "ListRoles", items: (p: Item) => (p.Roles as Item[]) ?? [], value: (i: Item) => String(i.Arn), label: (i: Item) => String(i.RoleName) }
const subnetSource = { model: "ec2", operation: "DescribeSubnets", items: (p: Item) => (p.Subnets as Item[]) ?? [], value: (i: Item) => String(i.SubnetId), label: (i: Item) => String(i.SubnetId), description: (i: Item) => `${i.VpcId} · ${i.AvailabilityZone}` }
const sgSource = { model: "ec2", operation: "DescribeSecurityGroups", items: (p: Item) => (p.SecurityGroups as Item[]) ?? [], value: (i: Item) => String(i.GroupId), label: (i: Item) => String(i.GroupName), description: (i: Item) => String(i.GroupId) }
const versionSource = { model: M, operation: "DescribeClusterVersions", items: (p: Item) => (p.clusterVersions as Item[]) ?? [], value: (i: Item) => String(i.clusterVersion), label: (i: Item) => String(i.clusterVersion), description: (i: Item) => `${String(i.versionStatus ?? "").toLowerCase().replace(/_/g, " ")}${i.defaultVersion ? " · default" : ""}` }

function nodegroups(cluster: string) {
  return (
    <SubTable
      title="Node groups"
      description="Managed node groups automate the provisioning and lifecycle management of EC2 nodes."
      model={M}
      operation="ListNodegroups"
      input={{ clusterName: cluster }}
      items={(p) => ((p.nodegroups as string[]) ?? []).map((name) => ({ name }))}
      expand={(rows) => Promise.all(rows.map(async (r) => ob((await callAws<Item>(M, "DescribeNodegroup", { clusterName: cluster, nodegroupName: r.name })).nodegroup)))}
      trackBy={(n) => String(n.nodegroupName)}
      columns={[
        { id: "name", header: "Group name", cell: (n) => dash(n.nodegroupName) },
        { id: "status", header: "Status", cell: (n) => <Status value={n.status} /> },
        { id: "desired", header: "Desired size", cell: (n) => dash(ob(n.scalingConfig).desiredSize) },
        { id: "range", header: "Min / max", cell: (n) => `${ob(n.scalingConfig).minSize ?? "–"} / ${ob(n.scalingConfig).maxSize ?? "–"}` },
        { id: "types", header: "Instance types", cell: (n) => ((n.instanceTypes as string[] | undefined) ?? []).join(", ") || "–" },
        { id: "ami", header: "AMI type", cell: (n) => dash(n.amiType) },
        { id: "capacity", header: "Capacity type", cell: (n) => dash(n.capacityType) },
        { id: "version", header: "Kubernetes version", cell: (n) => dash(n.version) },
      ]}
      create={{
        title: "Add node group",
        sections: [{ title: "Node group configuration", fields: [
          { id: "name", label: "Name" },
          { id: "role", label: "Node IAM role", type: "select", source: roleSource },
          { id: "ami", label: "AMI type", type: "select", default: "AL2023_x86_64_STANDARD", options: ["AL2023_x86_64_STANDARD", "AL2023_ARM_64_STANDARD", "BOTTLEROCKET_x86_64", "BOTTLEROCKET_ARM_64"].map((a) => ({ value: a, label: a })) },
          { id: "capacity", label: "Capacity type", type: "select", default: "ON_DEMAND", options: [{ value: "ON_DEMAND", label: "On-Demand" }, { value: "SPOT", label: "Spot" }] },
          { id: "types", label: "Instance types", type: "multiselect", default: ["t3.medium"], options: ["t3.medium", "t3.large", "m5.large", "m6i.large", "c5.large"].map((t) => ({ value: t, label: t })) },
          { id: "disk", label: "Disk size (GiB)", type: "number", default: "20" },
          { id: "desired", label: "Desired size", type: "number", default: "2" },
          { id: "min", label: "Minimum size", type: "number", default: "2" },
          { id: "max", label: "Maximum size", type: "number", default: "2" },
          { id: "subnets", label: "Subnets", type: "multiselect", source: subnetSource },
        ] }],
        valid: (v) => Number(v.min) <= Number(v.desired) && Number(v.desired) <= Number(v.max),
        submit: async (v) => {
          await callAws(M, "CreateNodegroup", { clusterName: cluster, nodegroupName: v.name, nodeRole: v.role, amiType: v.ami, capacityType: v.capacity, instanceTypes: v.types, diskSize: Number(v.disk), subnets: v.subnets, scalingConfig: { desiredSize: Number(v.desired), minSize: Number(v.min), maxSize: Number(v.max) } })
          return `Node group ${v.name} is being created.`
        },
      }}
      remove={{ run: (n) => callAws(M, "DeleteNodegroup", { clusterName: cluster, nodegroupName: n.nodegroupName }) }}
    />
  )
}

function fargate(cluster: string) {
  return (
    <SubTable
      title="Fargate profiles"
      description="Fargate profiles select the pods that run on AWS Fargate."
      model={M}
      operation="ListFargateProfiles"
      input={{ clusterName: cluster }}
      items={(p) => ((p.fargateProfileNames as string[]) ?? []).map((name) => ({ name }))}
      expand={(rows) => Promise.all(rows.map(async (r) => ob((await callAws<Item>(M, "DescribeFargateProfile", { clusterName: cluster, fargateProfileName: r.name })).fargateProfile)))}
      trackBy={(f) => String(f.fargateProfileName)}
      columns={[
        { id: "name", header: "Profile name", cell: (f) => dash(f.fargateProfileName) },
        { id: "status", header: "Status", cell: (f) => <Status value={f.status} /> },
        { id: "ns", header: "Namespaces", cell: (f) => ((f.selectors as Item[] | undefined) ?? []).map((s) => s.namespace).join(", ") || "–" },
        { id: "role", header: "Pod execution role", cell: (f) => dash(f.podExecutionRoleArn) },
      ]}
      create={{
        title: "Add Fargate profile",
        sections: [{ title: "Profile configuration", fields: [
          { id: "name", label: "Name" },
          { id: "role", label: "Pod execution role", type: "select", source: roleSource },
          { id: "subnets", label: "Subnets", type: "multiselect", source: subnetSource, description: "Fargate profiles support private subnets only." },
          { id: "ns", label: "Namespace", default: "default" },
          { id: "labels", label: "Match labels", type: "tags" },
        ] }],
        submit: async (v) => {
          await callAws(M, "CreateFargateProfile", { clusterName: cluster, fargateProfileName: v.name, podExecutionRoleArn: v.role, subnets: v.subnets, selectors: [{ namespace: v.ns, ...(Object.keys(tagMap((v.labels as { Key: string; Value?: string }[]) ?? [])).length ? { labels: tagMap((v.labels as { Key: string; Value?: string }[]) ?? []) } : {}) }] })
          return `Fargate profile ${v.name} is being created.`
        },
      }}
      remove={{ run: (f) => callAws(M, "DeleteFargateProfile", { clusterName: cluster, fargateProfileName: f.fargateProfileName }) }}
    />
  )
}

function addons(cluster: string, version: string) {
  return (
    <SubTable
      title="Add-ons"
      description="Add-ons extend the operational capabilities of your cluster."
      model={M}
      operation="ListAddons"
      input={{ clusterName: cluster }}
      items={(p) => ((p.addons as string[]) ?? []).map((name) => ({ name }))}
      expand={(rows) => Promise.all(rows.map(async (r) => ob((await callAws<Item>(M, "DescribeAddon", { clusterName: cluster, addonName: r.name })).addon)))}
      trackBy={(a) => String(a.addonName)}
      columns={[
        { id: "name", header: "Add-on name", cell: (a) => dash(a.addonName) },
        { id: "version", header: "Version", cell: (a) => dash(a.addonVersion) },
        { id: "status", header: "Status", cell: (a) => <Status value={a.status} /> },
        { id: "issues", header: "Issues", cell: (a) => String(((ob(a.health).issues as unknown[] | undefined) ?? []).length) },
      ]}
      create={{
        title: "Get more add-ons",
        sections: [{ title: "Add-on", fields: [
          { id: "name", label: "Add-on", type: "select", source: { model: M, operation: "DescribeAddonVersions", input: { kubernetesVersion: version }, items: (p) => (p.addons as Item[]) ?? [], value: (a) => String(a.addonName), label: (a) => String(a.addonName), description: (a) => [a.type, a.publisher].filter(Boolean).join(" · ") } },
          { id: "role", label: "IAM role", type: "select", optional: true, source: roleSource },
          { id: "conflict", label: "Conflict resolution method", type: "select", default: "OVERWRITE", options: [{ value: "NONE", label: "None" }, { value: "OVERWRITE", label: "Override" }, { value: "PRESERVE", label: "Preserve" }] },
        ] }],
        submit: async (v) => { await callAws(M, "CreateAddon", { clusterName: cluster, addonName: v.name, resolveConflicts: v.conflict, ...(sv(v.role) ? { serviceAccountRoleArn: v.role } : {}) }); return `Add-on ${v.name} is being installed.` },
      }}
      remove={{ label: "Remove", run: (a) => callAws(M, "DeleteAddon", { clusterName: cluster, addonName: a.addonName }) }}
    />
  )
}

function access(cluster: string) {
  return (
    <SubTable
      title="IAM access entries"
      description="Access entries grant IAM principals access to the Kubernetes API of the cluster."
      model={M}
      operation="ListAccessEntries"
      input={{ clusterName: cluster }}
      items={(p) => ((p.accessEntries as string[]) ?? []).map((arn) => ({ arn }))}
      expand={(rows) => Promise.all(rows.map(async (r) => ({ ...ob((await callAws<Item>(M, "DescribeAccessEntry", { clusterName: cluster, principalArn: r.arn })).accessEntry), policies: ((await callAws<Item>(M, "ListAssociatedAccessPolicies", { clusterName: cluster, principalArn: r.arn })).associatedAccessPolicies as Item[]) ?? [] })))}
      trackBy={(a) => String(a.principalArn)}
      columns={[
        { id: "principal", header: "IAM principal ARN", cell: (a) => dash(a.principalArn) },
        { id: "type", header: "Type", cell: (a) => dash(a.type) },
        { id: "username", header: "Username", cell: (a) => dash(a.username) },
        { id: "groups", header: "Group names", cell: (a) => ((a.kubernetesGroups as string[] | undefined) ?? []).join(", ") || "–" },
        { id: "policies", header: "Access policies", cell: (a) => ((a.policies as Item[] | undefined) ?? []).map((p) => String(p.policyArn).split("/").pop()).join(", ") || "–" },
      ]}
      create={{
        title: "Create access entry",
        sections: [{ title: "Access entry", fields: [
          { id: "principal", label: "IAM principal ARN", type: "select", source: roleSource },
          { id: "type", label: "Type", type: "select", default: "STANDARD", options: [{ value: "STANDARD", label: "Standard" }, { value: "EC2_LINUX", label: "EC2 Linux" }, { value: "EC2_WINDOWS", label: "EC2 Windows" }, { value: "FARGATE_LINUX", label: "Fargate Linux" }] },
          { id: "policy", label: "Access policy", type: "select", optional: true, source: { model: M, operation: "ListAccessPolicies", items: (p) => (p.accessPolicies as Item[]) ?? [], value: (a) => String(a.arn), label: (a) => String(a.name) } },
          { id: "scope", label: "Access scope", type: "select", default: "cluster", options: [{ value: "cluster", label: "Cluster" }, { value: "namespace", label: "Kubernetes namespace" }], show: (v) => Boolean(sv(v.policy)) },
          { id: "namespaces", label: "Namespaces", placeholder: "default, kube-system", show: (v) => v.scope === "namespace" && Boolean(sv(v.policy)) },
        ] }],
        submit: async (v) => {
          await callAws(M, "CreateAccessEntry", { clusterName: cluster, principalArn: v.principal, type: v.type })
          if (sv(v.policy)) await callAws(M, "AssociateAccessPolicy", { clusterName: cluster, principalArn: v.principal, policyArn: v.policy, accessScope: v.scope === "namespace" ? { type: "namespace", namespaces: String(v.namespaces).split(/[\s,]+/).filter(Boolean) } : { type: "cluster" } })
          return "Access entry created."
        },
      }}
      remove={{ run: (a) => callAws(M, "DeleteAccessEntry", { clusterName: cluster, principalArn: a.principalArn }) }}
    />
  )
}

function podIdentity(cluster: string) {
  return (
    <SubTable
      title="Pod Identity associations"
      model={M}
      operation="ListPodIdentityAssociations"
      input={{ clusterName: cluster }}
      items={(p) => (p.associations as Item[]) ?? []}
      trackBy={(a) => String(a.associationId)}
      columns={[
        { id: "id", header: "Association ID", cell: (a) => dash(a.associationId) },
        { id: "ns", header: "Namespace", cell: (a) => dash(a.namespace) },
        { id: "sa", header: "Service account", cell: (a) => dash(a.serviceAccount) },
      ]}
      create={{
        title: "Create Pod Identity association",
        sections: [{ title: "Association", fields: [
          { id: "role", label: "IAM role", type: "select", source: roleSource },
          { id: "ns", label: "Kubernetes namespace", default: "default" },
          { id: "sa", label: "Kubernetes service account" },
        ] }],
        submit: async (v) => { await callAws(M, "CreatePodIdentityAssociation", { clusterName: cluster, namespace: v.ns, serviceAccount: v.sa, roleArn: v.role }); return "Pod Identity association created." },
      }}
      remove={{ run: (a) => callAws(M, "DeletePodIdentityAssociation", { clusterName: cluster, associationId: a.associationId }) }}
    />
  )
}

function updates(cluster: string) {
  return (
    <SubTable
      title="Update history"
      model={M}
      operation="ListUpdates"
      input={{ name: cluster }}
      items={(p) => ((p.updateIds as string[]) ?? []).map((id) => ({ id }))}
      expand={(rows) => Promise.all(rows.map(async (r) => ob((await callAws<Item>(M, "DescribeUpdate", { name: cluster, updateId: r.id })).update)))}
      trackBy={(u) => String(u.id)}
      columns={[
        { id: "id", header: "Update ID", cell: (u) => dash(u.id) },
        { id: "type", header: "Type", cell: (u) => dash(u.type) },
        { id: "status", header: "Status", cell: (u) => <Status value={u.status} /> },
        { id: "params", header: "Parameters", cell: (u) => ((u.params as Item[] | undefined) ?? []).map((p) => `${p.type}=${p.value}`).join(", ") || "–" },
        { id: "created", header: "Created", cell: (u) => consoleDate(sv(u.createdAt)) },
      ]}
    />
  )
}

const clusters: ResourceDef = {
  ...base,
  path: "/eks/clusters",
  title: "Clusters",
  singular: "cluster",
  description: "An Amazon EKS cluster runs a managed Kubernetes control plane.",
  operation: "ListClusters",
  items: (p) => ((p.clusters as string[]) ?? []).map((name) => ({ name })),
  expand: async (i) => ob((await callAws<Item>(M, "DescribeCluster", { name: i.name })).cluster),
  key: (i) => String(i.name),
  display: (i) => String(i.name),
  columns: [
    col("name", "Cluster name", (i) => i.name),
    stateCol("status"),
    col("version", "Kubernetes version", (i) => i.version),
    col("support", "Support period", (i) => (ob(i.upgradePolicy).supportType === "EXTENDED" ? "Extended support" : "Standard support")),
    col("provider", "Provider", () => "EKS"),
    dateCol("created", "Created", "createdAt"),
  ],
  details: [
    textField("Cluster name", (i) => i.name),
    copyField("Cluster ARN", (i) => i.arn),
    stateField("Status", "status"),
    textField("Kubernetes version", (i) => i.version),
    textField("Platform version", (i) => i.platformVersion),
    copyField("API server endpoint", (i) => i.endpoint),
    copyField("OpenID Connect provider URL", (i) => ob(ob(i.identity).oidc).issuer),
    copyField("Cluster IAM role ARN", (i) => i.roleArn),
    textField("Authentication mode", (i) => ob(i.accessConfig).authenticationMode),
    textField("Subnets", (i) => ob(i.resourcesVpcConfig).subnetIds),
    textField("Cluster security group", (i) => ob(i.resourcesVpcConfig).clusterSecurityGroupId),
    textField("VPC", (i) => ob(i.resourcesVpcConfig).vpcId),
    textField("Endpoint access", (i) => `${ob(i.resourcesVpcConfig).endpointPublicAccess === false ? "" : "Public"}${ob(i.resourcesVpcConfig).endpointPrivateAccess ? " and private" : ""}`.trim() || "Private"),
    textField("Service IPv4 range", (i) => ob(i.kubernetesNetworkConfig).serviceIpv4Cidr),
    textField("Control plane logging", (i) => ((ob(i.logging).clusterLogging as Item[] | undefined) ?? []).filter((l) => l.enabled).flatMap((l) => (l.types as string[]) ?? [])),
    dateField("Created", "createdAt"),
  ],
  tabs: [
    { id: "compute", label: "Compute", render: (i) => <>{nodegroups(String(i.name))}<div style={{ height: 20 }} />{fargate(String(i.name))}</> },
    { id: "addons", label: "Add-ons", render: (i) => addons(String(i.name), String(i.version)) },
    { id: "access", label: "Access", render: (i) => <>{access(String(i.name))}<div style={{ height: 20 }} />{podIdentity(String(i.name))}</> },
    { id: "updates", label: "Update history", render: (i) => updates(String(i.name)) },
    { id: "tags", label: "Tags", render: (i) => <MapTags model={M} arn={String(i.arn)} /> },
  ],
  actions: [
    { id: "upgrade", text: "Upgrade to next version", enabled: (s) => s.length === 1 && s[0].status === "ACTIVE", run: (s) => { const [maj, min] = String(s[0].version).split("."); return callAws(M, "UpdateClusterVersion", { name: s[0].name, version: `${maj}.${Number(min) + 1}` }) }, success: (s) => `Upgrading ${s[0].name}. See Update history for progress.` },
    { id: "logging", text: "Turn on control plane logging", enabled: (s) => s.length === 1, run: (s) => callAws(M, "UpdateClusterConfig", { name: s[0].name, logging: { clusterLogging: [{ types: ["api", "audit", "authenticator", "controllerManager", "scheduler"], enabled: true }] } }), success: () => "Control plane logging update started." },
  ],
  create: { label: "Create cluster", href: "/eks/clusters/create" },
  deleteAction: { operation: "DeleteCluster", input: (i) => ({ name: i.name }), warning: "Delete the cluster's node groups and Fargate profiles first." },
}

const subscriptions: ResourceDef = {
  ...base,
  path: "/eks/subscriptions",
  title: "EKS Anywhere subscriptions",
  singular: "subscription",
  operation: "ListEksAnywhereSubscriptions",
  items: (p) => (p.subscriptions as Item[]) ?? [],
  key: (i) => String(i.id),
  display: (i) => String(i.id),
  columns: [col("id", "Subscription ID", (i) => i.id), stateCol("status"), col("count", "License quantity", (i) => i.licenseQuantity), col("term", "Term", (i) => `${ob(i.term).duration ?? ""} ${String(ob(i.term).unit ?? "").toLowerCase()}`), dateCol("start", "Effective date", "effectiveDate"), dateCol("end", "Expiration date", "expirationDate")],
  details: [copyField("Subscription ID", (i) => i.id), copyField("ARN", (i) => i.arn), stateField("Status", "status"), textField("License type", (i) => i.licenseType), textField("License quantity", (i) => i.licenseQuantity), textField("Auto renew", (i) => (i.autoRenew ? "Yes" : "No")), dateField("Effective date", "effectiveDate"), dateField("Expiration date", "expirationDate")],
  create: { label: "Create subscription", href: "/eks/subscriptions/create" },
  deleteAction: { operation: "DeleteEksAnywhereSubscription", input: (i) => ({ id: i.id }) },
}

const createCluster: FormSpec = {
  title: "Create EKS cluster",
  sections: [
    { title: "Cluster configuration", fields: [
      { id: "name", label: "Name", constraint: "Up to 100 letters, numbers, hyphens, and underscores." },
      { id: "role", label: "Cluster IAM role", type: "select", source: roleSource },
      { id: "version", label: "Kubernetes version", type: "select", source: versionSource },
      { id: "support", label: "Upgrade policy", type: "select", default: "STANDARD", options: [{ value: "STANDARD", label: "Standard", description: "Upgrade automatically at the end of standard support." }, { value: "EXTENDED", label: "Extended", description: "Stay on a version for an additional 12 months for an extra charge." }] },
      { id: "auth", label: "Cluster authentication mode", type: "select", default: "API", options: [{ value: "API", label: "EKS API" }, { value: "API_AND_CONFIG_MAP", label: "EKS API and ConfigMap" }, { value: "CONFIG_MAP", label: "ConfigMap" }] },
    ] },
    { title: "Networking", fields: [
      { id: "subnets", label: "Subnets", type: "multiselect", source: subnetSource, description: "Choose subnets in at least two Availability Zones." },
      { id: "sgs", label: "Additional security groups", type: "multiselect", optional: true, source: sgSource },
      { id: "endpoint", label: "Cluster endpoint access", type: "select", default: "both", options: [{ value: "public", label: "Public" }, { value: "both", label: "Public and private" }, { value: "private", label: "Private" }] },
    ] },
    { title: "Observability", fields: [{ id: "logging", label: "Control plane logging", type: "multiselect", optional: true, options: ["api", "audit", "authenticator", "controllerManager", "scheduler"].map((t) => ({ value: t, label: t })) }] },
    { title: "Tags", fields: [{ id: "tags", label: "Tags", type: "tags" }] },
  ],
  valid: (v) => ((v.subnets as string[]) ?? []).length >= 2,
  submit: async (v) => {
    await callAws(M, "CreateCluster", {
      name: v.name,
      roleArn: v.role,
      version: v.version,
      upgradePolicy: { supportType: v.support },
      accessConfig: { authenticationMode: v.auth },
      resourcesVpcConfig: { subnetIds: v.subnets, ...(((v.sgs as string[]) ?? []).length ? { securityGroupIds: v.sgs } : {}), endpointPublicAccess: v.endpoint !== "private", endpointPrivateAccess: v.endpoint !== "public" },
      ...(((v.logging as string[]) ?? []).length ? { logging: { clusterLogging: [{ types: v.logging, enabled: true }] } } : {}),
      tags: tagsOf(v),
    })
    return `Cluster ${v.name} is being created. It can take several minutes.`
  },
}

const createSubscription: FormSpec = {
  title: "Create EKS Anywhere subscription",
  sections: [{ title: "Subscription", fields: [
    { id: "name", label: "Name" },
    { id: "term", label: "Term", type: "select", default: "12", options: [{ value: "12", label: "1 year" }, { value: "36", label: "3 years" }] },
    { id: "count", label: "License quantity", type: "number", default: "1" },
    { id: "renew", label: "Auto renew", type: "toggle" },
  ] }],
  submit: async (v) => { await callAws(M, "CreateEksAnywhereSubscription", { name: v.name, term: { duration: Number(v.term), unit: "MONTHS" }, licenseQuantity: Number(v.count), licenseType: "Cluster", autoRenew: Boolean(v.renew) }); return "Subscription created." },
}

export const eksApp: ServiceApp = {
  id: "eks",
  name: "Amazon Elastic Kubernetes Service",
  home: "/eks",
  nav: [
    { type: "link", text: "Dashboard", href: "/eks" },
    { type: "link", text: "Clusters", href: "/eks/clusters" },
    { type: "section", text: "Amazon EKS Anywhere", items: [{ type: "link", text: "Enterprise Subscriptions", href: "/eks/subscriptions" }] },
    { type: "section", text: "Related services", items: [{ type: "link", text: "Amazon ECR", href: "/ecr" }, { type: "link", text: "AWS Batch", href: "/batch" }] },
  ],
  defs: { clusters, subscriptions },
  creates: { clusters: createCluster, subscriptions: createSubscription },
  dashboard: () => <CountDashboard app={eksApp} title="Amazon Elastic Kubernetes Service" description="Run Kubernetes on AWS without installing and operating your own control plane." sections={["clusters", "subscriptions"]} />,
}

export function EksApp({ path }: { path: string[] }) {
  return <ServiceRouter app={eksApp} path={path} />
}
