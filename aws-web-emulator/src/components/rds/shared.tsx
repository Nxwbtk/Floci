"use client"

import { TagsPanel, tagList } from "@/components/console/service-app"
import { callAws } from "@/lib/aws"

export const M = "rds"

export const engines = [
  { value: "aurora-mysql", label: "Aurora (MySQL Compatible)", cluster: true },
  { value: "aurora-postgresql", label: "Aurora (PostgreSQL Compatible)", cluster: true },
  { value: "mysql", label: "MySQL", cluster: false },
  { value: "postgres", label: "PostgreSQL", cluster: false },
  { value: "mariadb", label: "MariaDB", cluster: false },
  { value: "oracle-se2", label: "Oracle Standard Edition Two", cluster: false },
  { value: "sqlserver-ex", label: "Microsoft SQL Server Express Edition", cluster: false },
  { value: "db2-se", label: "IBM Db2 Standard Edition", cluster: false },
]
export const engineLabel = (e?: unknown) => engines.find((x) => x.value === e)?.label ?? String(e ?? "–")
export const instanceClasses = ["db.t3.micro", "db.t3.small", "db.t3.medium", "db.t4g.micro", "db.t4g.medium", "db.m5.large", "db.m6g.large", "db.r5.large", "db.r6g.large", "db.serverless"].map((c) => ({ value: c, label: c }))

export function RdsTags({ arn }: { arn: unknown }) {
  return (
    <TagsPanel
      id={`rds-${arn}`}
      load={async () => ((await callAws<{ TagList?: { Key: string; Value: string }[] }>(M, "ListTagsForResource", { ResourceName: arn })).TagList ?? [])}
      save={async (add, remove) => {
        if (remove.length) await callAws(M, "RemoveTagsFromResource", { ResourceName: arn, TagKeys: remove })
        if (add.length) await callAws(M, "AddTagsToResource", { ResourceName: arn, Tags: tagList(add) })
      }}
    />
  )
}
