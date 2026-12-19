import type { Branch } from '../../admin/model.ts'
import type { FulfillmentPlan } from './allocation.ts'
import { stockKey, type Line } from './model.ts'

export type TransferState = 'requested' | 'approved' | 'rejected' | 'in transit' | 'partially received' | 'received' | 'exception' | 'cancelled' | 'superseded'
export type Intake = Line & { accepted: number; damaged: number; rejected: number; missing: number }
export type TransferLine = Line & { accepted: number; damaged: number; rejected: number; missing: number }
export type Audit = { event: string; at: string; actor: string; reason: string }
export type Transfer = {
  id: string; order: string; source: Branch; destination: Branch; state: TransferState; lines: TransferLine[]
  dispatched: boolean; events: Audit[]; receipts: { key: string; fingerprint: string; lines: Intake[]; event: Audit; evidence?: string }[]
}

export const units = (lines: readonly Line[]) => lines.reduce((sum, line) => sum + line.quantity, 0)
export const inspected = (line: TransferLine) => line.accepted + line.damaged + line.rejected + line.missing
export const outstanding = (line: TransferLine) => line.quantity - inspected(line)

export function transferRequests(order: string, plan: FulfillmentPlan, version: number, event: Audit): Transfer[] {
  const remote = plan.allocations.filter(row => row.branch !== plan.destination)
  return [...new Set(remote.map(row => row.branch))].map(source => ({
    id: `${order}-V${version}-${source.toUpperCase()}`, order, source, destination: plan.destination, state: 'requested', dispatched: false,
    lines: remote.filter(row => row.branch === source).map(({ productId, variantId, quantity }) => ({
      productId, variantId, quantity, accepted: 0, damaged: 0, rejected: 0, missing: 0,
    })), events: [event], receipts: [],
  }))
}

export function exactManifest(transfer: Transfer, manifest: readonly Line[]) {
  return manifest.length === transfer.lines.length && transfer.lines.every(line => manifest.some(item =>
    stockKey(transfer.source, item) === stockKey(transfer.source, line) && item.quantity === line.quantity))
}

export function inspectReceipt(transfer: Transfer, lines: readonly Intake[]) {
  const seen = new Set<string>()
  if (!lines.length) throw new Error('Record at least one inspected variant.')
  for (const entry of lines) {
    const key = stockKey(transfer.source, entry)
    const line = transfer.lines.find(row => stockKey(transfer.source, row) === key)
    const counts = [entry.accepted, entry.damaged, entry.rejected, entry.missing]
    if (!line || seen.has(key) || counts.some(value => !Number.isSafeInteger(value) || value < 0) ||
      entry.quantity <= 0 || entry.quantity !== inspected(entry) || entry.quantity > outstanding(line)) {
      throw new Error('Inspection counts must be whole units and reconcile to the outstanding dispatched quantity for each variant.')
    }
    seen.add(key)
  }
  return transfer.lines.map(row => {
    const entry = lines.find(item => stockKey(transfer.source, item) === stockKey(transfer.source, row))
    return entry ? { ...row, accepted: row.accepted + entry.accepted, damaged: row.damaged + entry.damaged,
      rejected: row.rejected + entry.rejected, missing: row.missing + entry.missing } : row
  })
}
