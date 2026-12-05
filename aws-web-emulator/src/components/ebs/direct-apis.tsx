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
import KeyValuePairs from "@cloudscape-design/components/key-value-pairs"
import SpaceBetween from "@cloudscape-design/components/space-between"
import Table from "@cloudscape-design/components/table"
import Textarea from "@cloudscape-design/components/textarea"
import { useState } from "react"
import { errorMessage, flash } from "@/components/console/flash"
import { ServiceLayout, Status, type ServiceApp } from "@/components/console/service-app"
import type { Item } from "@/components/ec2-family/engine"
import { callAws } from "@/lib/aws"
import { consoleDate } from "@/lib/format"

const M = "ebs"
const b64 = (bytes: Uint8Array) => { let s = ""; bytes.forEach((b) => (s += String.fromCharCode(b))); return btoa(s) }

export function DirectApisPage({ app }: { app: ServiceApp }) {
  const [size, setSize] = useState("1")
  const [description, setDescription] = useState("")
  const [snapshot, setSnapshot] = useState("")
  const [compare, setCompare] = useState("")
  const [started, setStarted] = useState<Item[]>([])
  const [blocks, setBlocks] = useState<{ rows: Item[]; meta: Item }>()
  const [blockIndex, setBlockIndex] = useState("0")
  const [written, setWritten] = useState<Record<string, number[]>>({})
  const [content, setContent] = useState("")
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key)
    setError(undefined)
    try {
      await fn()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(undefined)
    }
  }
  const list = (id = snapshot) =>
    run("list", async () => {
      const r = compare
        ? await callAws<Item>(M, "ListChangedBlocks", { FirstSnapshotId: compare, SecondSnapshotId: id })
        : await callAws<Item>(M, "ListSnapshotBlocks", { SnapshotId: id })
      setBlocks({ rows: ((r.Blocks ?? r.ChangedBlocks) as Item[]) ?? [], meta: r })
    })
  return (
    <ServiceLayout app={app} breadcrumbs={[{ text: "EBS direct APIs", href: "/ebs/direct-apis" }]}>
      <ContentLayout header={<Header variant="h1" description="Create EBS snapshots and read and write their blocks directly, without an EC2 instance. Snapshots made here are stored by the EBS direct APIs.">EBS direct APIs</Header>}>
        <SpaceBetween size="l">
          {error && <Alert type="error" dismissible onDismiss={() => setError(undefined)}>{error}</Alert>}
          <Container header={<Header variant="h2" description="StartSnapshot creates a new snapshot in the pending state. Write blocks to it, then complete it.">Start snapshot</Header>}>
            <SpaceBetween size="l">
              <ColumnLayout columns={2}>
                <FormField label="Volume size (GiB)"><Input type="number" value={size} onChange={({ detail }) => setSize(detail.value)} /></FormField>
                <FormField label={<>Description <i>- optional</i></>}><Input value={description} onChange={({ detail }) => setDescription(detail.value)} /></FormField>
              </ColumnLayout>
              <Button
                variant="primary"
                loading={busy === "start"}
                disabled={!(Number(size) > 0)}
                onClick={() =>
                  run("start", async () => {
                    const r = await callAws<Item>(M, "StartSnapshot", { VolumeSize: Number(size), ...(description ? { Description: description } : {}), ClientToken: crypto.randomUUID() })
                    setStarted((s) => [r, ...s])
                    setSnapshot(String(r.SnapshotId))
                    flash.success(`Snapshot ${r.SnapshotId} started.`)
                  })
                }
              >
                Start snapshot
              </Button>
              {started.length > 0 && (
                <Table
                  variant="embedded"
                  header={<Header variant="h3">Snapshots started in this session</Header>}
                  items={started}
                  columnDefinitions={[
                    { id: "id", header: "Snapshot ID", cell: (s) => <Button variant="inline-link" onClick={() => { setSnapshot(String(s.SnapshotId)); void list(String(s.SnapshotId)) }}>{String(s.SnapshotId)}</Button> },
                    { id: "status", header: "Status", cell: (s) => <Status value={s.Status} /> },
                    { id: "size", header: "Size (GiB)", cell: (s) => String(s.VolumeSize) },
                    { id: "block", header: "Block size", cell: (s) => `${s.BlockSize} bytes` },
                    { id: "start", header: "Started", cell: (s) => consoleDate(String(s.StartTime)) },
                  ]}
                />
              )}
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2" description="PutSnapshotBlock writes one block to a pending snapshot. The text is padded with zeros to the 512 KiB block size.">Write block</Header>}>
            <SpaceBetween size="l">
              <ColumnLayout columns={2}>
                <FormField label="Snapshot ID"><Input value={snapshot} placeholder="snap-0123456789abcdef0" onChange={({ detail }) => setSnapshot(detail.value)} /></FormField>
                <FormField label="Block index"><Input type="number" value={blockIndex} onChange={({ detail }) => setBlockIndex(detail.value)} /></FormField>
              </ColumnLayout>
              <FormField label="Block content (text)" stretch><Textarea rows={3} value={content} onChange={({ detail }) => setContent(detail.value)} /></FormField>
              {snapshot && <Box color="text-body-secondary">Blocks written to this snapshot in this session: {written[snapshot]?.length ? written[snapshot].join(", ") : "none"}. Completing the snapshot sends this count as ChangedBlocksCount.</Box>}
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  loading={busy === "put"}
                  disabled={!snapshot || !content}
                  onClick={() =>
                    run("put", async () => {
                      const data = new Uint8Array(524288)
                      data.set(new TextEncoder().encode(content).slice(0, data.length))
                      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data))
                      await callAws(M, "PutSnapshotBlock", { SnapshotId: snapshot, BlockIndex: Number(blockIndex), BlockData: b64(data), DataLength: data.length, Checksum: b64(digest), ChecksumAlgorithm: "SHA256" })
                      setWritten((w) => ({ ...w, [snapshot]: [...new Set([...(w[snapshot] ?? []), Number(blockIndex)])] }))
                      flash.success(`Wrote block ${blockIndex} to ${snapshot}.`)
                    })
                  }
                >
                  Write block
                </Button>
                <Button
                  loading={busy === "complete"}
                  disabled={!snapshot}
                  onClick={() =>
                    run("complete", async () => {
                      const r = await callAws<Item>(M, "CompleteSnapshot", { SnapshotId: snapshot, ChangedBlocksCount: written[snapshot]?.length ?? 0 })
                      setStarted((s) => s.map((x) => (x.SnapshotId === snapshot ? { ...x, Status: r.Status } : x)))
                      flash.success(`Snapshot ${snapshot} is ${String(r.Status).toLowerCase()}.`)
                    })
                  }
                >
                  Complete snapshot
                </Button>
              </SpaceBetween>
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2" description="List the blocks in a snapshot, or the blocks that changed between two snapshots of the same lineage.">Snapshot blocks</Header>}>
            <SpaceBetween size="l">
              <ColumnLayout columns={2}>
                <FormField label="Snapshot ID"><Input value={snapshot} placeholder="snap-0123456789abcdef0" onChange={({ detail }) => setSnapshot(detail.value)} /></FormField>
                <FormField label={<>Compare with earlier snapshot <i>- optional</i></>}><Input value={compare} placeholder="snap-0123456789abcdef0" onChange={({ detail }) => setCompare(detail.value)} /></FormField>
              </ColumnLayout>
              <Button loading={busy === "list"} disabled={!snapshot} onClick={() => void list()}>{compare ? "List changed blocks" : "List blocks"}</Button>
              {blocks && (
                <>
                  <KeyValuePairs columns={3} items={[{ label: "Volume size", value: `${blocks.meta.VolumeSize ?? "–"} GiB` }, { label: "Block size", value: `${blocks.meta.BlockSize ?? "–"} bytes` }, { label: "Tokens expire", value: consoleDate(String(blocks.meta.ExpiryTime ?? "")) }]} />
                  <Table
                    variant="embedded"
                    header={<Header variant="h3" counter={`(${blocks.rows.length})`}>Blocks</Header>}
                    items={blocks.rows}
                    columnDefinitions={[
                      { id: "idx", header: "Block index", cell: (b) => String(b.BlockIndex) },
                      { id: "token", header: compare ? "Second block token" : "Block token", cell: (b) => <span style={{ wordBreak: "break-all" }}>{String(b.BlockToken ?? b.SecondBlockToken ?? "–")}</span> },
                      ...(compare ? [{ id: "first", header: "First block token", cell: (b: Item) => <span style={{ wordBreak: "break-all" }}>{String(b.FirstBlockToken ?? "–")}</span> }] : []),
                    ]}
                    empty={<Box textAlign="center" color="inherit">No blocks</Box>}
                  />
                </>
              )}
            </SpaceBetween>
          </Container>
        </SpaceBetween>
      </ContentLayout>
    </ServiceLayout>
  )
}
