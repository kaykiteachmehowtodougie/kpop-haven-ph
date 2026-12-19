import type { Branch } from '../model.ts'
import { canAccessDestination, type PoActor } from '../purchase-orders/model.ts'
import { atStage, postDispatch, type Allocation, type ChangeIdentity, type Shipment } from '../shipments/model.ts'

export const receivingPath = '/admin/receiving'
export const outcomes = ['Accepted', 'Rejected', 'Damaged', 'Incorrect Item', 'Missing Components', 'Awaiting Inspection', 'Quarantined'] as const
export const discrepancyCategories = ['Missing quantities', 'Incorrect product', 'Incorrect variant', 'Short shipment', 'Excess shipment',
  'Damaged packaging', 'Missing components', 'Manifest mismatch'] as const
export const resolutions = ['Pending investigation', 'Replacement merchandise', 'Outstanding quantity fulfillment', 'Supplier credit request',
  'Refund request', 'Documentation correction', 'Rejected claim'] as const
export const criteriaNames = {
  product: 'Correct product', artist: 'Correct artist or group', variant: 'Correct variant or edition', quantity: 'Correct quantity',
  packaging: 'Packaging condition', condition: 'Product condition', seal: 'Seal condition', damage: 'Free of visible damage',
  accessories: 'Accessories complete', substitution: 'No substitution', documentation: 'Authenticity documentation available',
} as const
export const inspectionMarks = ['Unconfirmed', 'Pass', 'Issue', 'Not applicable'] as const
export type Criteria = Record<keyof typeof criteriaNames, typeof inspectionMarks[number]>
export type Outcome = typeof outcomes[number]
export type Count = Readonly<{ allocation: Allocation; physical: bigint; damaged: bigint; incorrect: bigint; missing: bigint; evidence: string; notes: string }>
export type CountVersion = ChangeIdentity & Readonly<{ counts: readonly Count[]; reason: string }>
export type Inspection = ChangeIdentity & Readonly<{ lineId: string; units: bigint; outcome: Outcome; criteria: Criteria; notes: string; evidence: string;
  proposedResolution: string }>
export type CaseStatus = 'Reported' | 'Investigating' | 'Resolved'
export type Discrepancy = ChangeIdentity & Readonly<{ caseId: string; reference: string; line: Allocation; category: typeof discrepancyCategories[number];
  expected: bigint; actual: bigint; units: bigint; description: string; evidence: string; reviewer: string; status: CaseStatus;
  resolution: typeof resolutions[number]; reason: string }>
export type PostingEvent = ChangeIdentity & Readonly<{ status: 'Submitted' | 'Approved' | 'Rejected' | 'Posted'; reason: string; movement?: string }>
export type PostingRequest = Readonly<{ id: string; lineId: string; units: bigint; events: readonly PostingEvent[] }>
export type Receipt = Readonly<{ id: string; reference: string; shipmentId: string; shipmentReference: string; supplierId: string;
  supplierName: string; branch: Branch; receivedAt: string; deliveryReference: string; manifestReference: string; notes: string;
  versions: readonly CountVersion[]; inspections: readonly Inspection[]; cases: readonly Discrepancy[]; postings: readonly PostingRequest[];
  cancelled: boolean; audit: readonly (ChangeIdentity & { action: string; detail: string })[] }>

export const currentCounts = (receipt: Receipt) => receipt.versions.at(-1)!.counts
export const latestCases = (receipt: Receipt) => [...new Map(receipt.cases.map(item => [item.caseId, item])).values()]
export const postingStatus = (request: PostingRequest) => request.events.at(-1)!.status
export const visibleReceipts = (receipts: readonly Receipt[], actor?: PoActor) =>
  receipts.filter(receipt => canAccessDestination(actor, receipt.branch))
export const readyAt = (shipment: Shipment) => !shipment.cancelled && postDispatch(shipment) ? atStage(shipment, 'Ready for Receiving') : undefined

export function lineClassification(receipt: Receipt, line: Count) {
  let awaiting = line.physical - line.damaged - line.incorrect
  let accepted = 0n
  let rejected = line.incorrect
  let damaged = line.damaged
  let incorrect = line.incorrect
  let quarantined = 0n
  let posted = 0n
  let pending = 0n
  let approved = 0n
  for (const inspection of receipt.inspections) {
    if (inspection.lineId !== line.allocation.id || inspection.outcome === 'Awaiting Inspection') continue
    const { units, outcome } = inspection
    awaiting -= units
    if (outcome === 'Accepted') accepted += units
    else if (outcome === 'Damaged') damaged += units
    else if (outcome === 'Quarantined') quarantined += units
    else {
      rejected += units
      if (outcome === 'Incorrect Item') incorrect += units
    }
  }
  for (const request of receipt.postings) {
    if (request.lineId !== line.allocation.id) continue
    const status = postingStatus(request)
    if (status === 'Posted') posted += request.units
    else if (status === 'Approved') approved += request.units
    else if (status === 'Submitted') pending += request.units
  }
  return { awaiting, accepted, rejected, damaged, incorrect, quarantined, posted, pending, approved,
    awaitingSubmission: accepted - posted - approved - pending }
}

export function receivingBalance(receipts: readonly Receipt[], shipmentId: string, line: Allocation, exclude?: string) {
  let received = 0n
  let missing = 0n
  for (const receipt of receipts) {
    if (receipt.shipmentId !== shipmentId || receipt.cancelled || receipt.id === exclude) continue
    const count = currentCounts(receipt).find(item => item.allocation.id === line.id)
    if (!count) continue
    received += count.physical
    missing = (missing > count.physical ? missing - count.physical : 0n) + count.missing
  }
  return { received, remaining: line.units - received, missing, unreported: line.units - received - missing }
}

export function shipmentReceivingStatus(shipment: Shipment, receipts: readonly Receipt[]) {
  if (shipment.cancelled) return 'Cancelled shipment'
  if (!readyAt(shipment)) return 'Incoming'
  const totals = shipment.manifest.map(line => receivingBalance(receipts, shipment.id, line))
  if (totals.every(item => item.remaining === 0n)) return 'Complete receiving'
  return totals.some(item => item.received || item.missing) ? 'Partial receiving' : 'Ready for receiving'
}

export function receiptStatus(receipt: Receipt) {
  if (receipt.cancelled) return 'Cancelled'
  const counts = currentCounts(receipt).map(line => lineClassification(receipt, line))
  if (counts.some(item => item.awaiting > 0n)) return 'Pending inspection'
  if (counts.some(item => item.pending > 0n || item.approved > 0n || item.awaitingSubmission > 0n)) return 'Pending inventory posting'
  return 'Completed receiving record'
}

export function postedInventory(receipts: readonly Receipt[]) {
  const quantities = new Map<string, { branch: Branch; line: Allocation; units: bigint }>()
  for (const receipt of receipts) {
    if (receipt.cancelled) continue
    for (const line of currentCounts(receipt)) {
      const { posted } = lineClassification(receipt, line)
      if (!posted) continue
      const key = JSON.stringify([receipt.branch, line.allocation.productId, line.allocation.variantId])
      quantities.set(key, { branch: receipt.branch, line: line.allocation, units: posted + (quantities.get(key)?.units ?? 0n) })
    }
  }
  return [...quantities.values()]
}
