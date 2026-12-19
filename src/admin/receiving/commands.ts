import { approvalFor, canAccessDestination, canUsePurchaseOrders, type PoActor, type PurchaseOrder } from '../purchase-orders/model.ts'
import { permitsFixture } from '../security-audit/authorization.ts'
import type { ChangeIdentity, Shipment } from '../shipments/model.ts'
import { eventTimestamp } from '../shipments/tracking.ts'
import { criteriaNames, currentCounts, discrepancyCategories, inspectionMarks, latestCases, lineClassification, outcomes, postingStatus,
  readyAt, receivingBalance, resolutions, type Count, type Criteria, type Discrepancy, type Inspection, type Outcome, type PostingEvent,
  type Receipt } from './model.ts'

export type CountInput = { lineId: string; physical: string; damaged: string; incorrect: string; missing: string; evidence: string; notes: string }
type Register = { type: 'register'; reference: string; shipmentId: string; receivedAt: string; deliveryReference: string;
  manifestReference: string; notes: string; counts: CountInput[] }
type Update =
  | { type: 'count'; counts: CountInput[]; reason: string }
  | { type: 'inspect'; lineId: string; units: string; outcome: Outcome; criteria: Criteria; notes: string; evidence: string; proposedResolution: string }
  | { type: 'discrepancy'; lineId: string; reference: string; category: Discrepancy['category']; actual: string; units: string;
      description: string; evidence: string; reviewer: string }
  | { type: 'resolve'; caseId: string; status: 'Investigating' | 'Resolved'; resolution: Discrepancy['resolution']; reason: string }
  | { type: 'submit'; lineId: string; units: string; reason: string }
  | { type: 'approve' | 'reject' | 'post'; requestId: string; reason: string }
  | { type: 'cancel'; reason: string }
export type ReceivingCommand = Register | (Update & { id: string; expected: number })
export type ReceivingContext = { actor?: PoActor; orders: readonly PurchaseOrder[]; shipments: readonly Shipment[];
  eligibleReviewers: readonly string[]; key: string; at: string }

const error = (message: string) => ({ error: message })
const normalize = (value: string) => value.trim().toUpperCase()
const referenceValid = (value: string) => /^[A-Z0-9][A-Z0-9-]{1,39}$/.test(value)
const whole = (value: string) => /^\d{1,8}$/.test(value.trim()) ? BigInt(value.trim()) : undefined
const optional = (value: string) => value.trim() ? whole(value) : 0n
const positive = (value: string) => {
  const units = whole(value)
  return units && units > 0n ? units : undefined
}
function countQuarantine(entry: ChangeIdentity, counts: readonly Count[]) {
  const units = counts.reduce((total, line) => total + line.damaged + line.incorrect, 0n)
  return units ? [{ ...entry, id: entry.id + '-quarantine', action: 'Quarantine', detail: String(units) + ' damaged or incorrect at count' }] : []
}

function makeCounts(receipts: readonly Receipt[], shipment: Shipment, context: ReceivingContext,
  inputs: readonly CountInput[], exclude?: string): { counts: Count[] } | { error: string } {
  const counts: Count[] = []
  const seen = new Set<string>()
  for (const input of inputs) {
    const allocation = shipment.manifest.find(item => item.id === input.lineId)
    if (!allocation || seen.has(input.lineId)) return error('Select each linked shipment manifest line only once.')
    const order = context.orders.find(item => item.id === allocation.orderId && item.supplier.id === shipment.supplierId &&
      item.destination === shipment.branch)
    const version = order?.versions.find(item => item.id === allocation.versionId)
    const line = version?.lines.find(item => item.id === allocation.lineId)
    if (!order || !version || !approvalFor(order, version) || !line || allocation.units <= 0n || allocation.units > line.units ||
      allocation.quoteId !== line.quote.id || allocation.productId !== line.quote.productId || allocation.variantId !== line.quote.variantId) {
      return error('The manifest line must match its exact approved PO and quotation snapshot.')
    }
    const [physical, damaged, incorrect, missing] = [input.physical, input.damaged, input.incorrect, input.missing].map(optional)
    if (physical === undefined || damaged === undefined || incorrect === undefined || missing === undefined ||
      damaged + incorrect > physical || physical + missing === 0n) {
      return error('Enter whole quantities. Damaged and incorrect units must be included in the physical count.')
    }
    const balance = receivingBalance(receipts, shipment.id, allocation, exclude)
    const existingMissing = balance.missing > physical ? balance.missing - physical : 0n
    if (physical + existingMissing + missing > balance.remaining) {
      return error('Physical count or newly missing units exceed the remaining receivable quantity.')
    }
    if ((damaged || incorrect || missing) && (!input.evidence.trim() || !input.notes.trim())) {
      return error('Provide notes and an evidence reference for damaged, incorrect or missing units.')
    }
    seen.add(input.lineId)
    counts.push({ allocation: structuredClone(allocation), physical, damaged, incorrect, missing, evidence: input.evidence.trim(), notes: input.notes.trim() })
  }
  return counts.length ? { counts } : error('Add at least one counted or missing manifest line.')
}

export const mayCorrectReceipt = (receipts: readonly Receipt[], receipt: Receipt) => !receipt.cancelled &&
  !receipt.inspections.length && !receipt.cases.length && !receipt.postings.length &&
  receipts.filter(item => item.shipmentId === receipt.shipmentId && !item.cancelled).at(-1)?.id === receipt.id

function inspection(receipt: Receipt, command: Extract<Update, { type: 'inspect' }>, entry: ChangeIdentity) {
  const line = currentCounts(receipt).find(item => item.allocation.id === command.lineId)
  const units = positive(command.units)
  if (!line || !units || units > lineClassification(receipt, line).awaiting || !outcomes.includes(command.outcome) ||
    !command.notes.trim() || !(Object.keys(criteriaNames) as (keyof Criteria)[]).every(key => inspectionMarks.includes(command.criteria[key]))) {
    return error('Inspect a positive quantity within the awaiting balance and record the criteria and notes.')
  }
  if (command.outcome === 'Accepted') {
    const { product, variant, quantity, ...checks } = command.criteria
    const commercialChecks = Object.entries(checks).filter(([key]) => key !== 'documentation')
    if ([product, variant, quantity].some(mark => mark !== 'Pass') || commercialChecks.some(([, mark]) => mark === 'Issue')) {
      return error('Acceptance requires matching product, variant and quantity, with no recorded physical inspection issues.')
    }
  } else if (command.outcome !== 'Awaiting Inspection' && !command.evidence.trim()) {
    return error('Enter a fictional evidence reference for the unavailable units.')
  }
  const result: Inspection = { ...entry, lineId: line.allocation.id, units, outcome: command.outcome, criteria: { ...command.criteria },
    notes: command.notes.trim(), evidence: command.evidence.trim(), proposedResolution: command.proposedResolution.trim() }
  return { ...receipt, inspections: [...receipt.inspections, result] }
}

function updateCase(receipts: readonly Receipt[], receipt: Receipt, shipment: Shipment,
  command: Extract<Update, { type: 'discrepancy' | 'resolve' }>, context: ReceivingContext, entry: ChangeIdentity, actor: PoActor) {
  if (command.type === 'resolve') {
    const prior = latestCases(receipt).find(item => item.caseId === command.caseId)
    if (actor.role !== 'admin' || !prior || prior.status === 'Resolved' || !['Investigating', 'Resolved'].includes(command.status) ||
      !resolutions.includes(command.resolution) || !command.reason.trim() ||
      command.status === 'Resolved' && command.resolution === 'Pending investigation') {
      return error('An Administrator must review an open case and record a resolution and reason.')
    }
    const result: Discrepancy = { ...prior, ...entry, status: command.status, resolution: command.resolution, reason: command.reason.trim() }
    return { ...receipt, cases: [...receipt.cases, result] }
  }
  const line = shipment.manifest.find(item => item.id === command.lineId)
  const units = positive(command.units)
  const actual = whole(command.actual)
  const ref = normalize(command.reference)
  if (!line || !units || actual === undefined || !referenceValid(ref) || !discrepancyCategories.includes(command.category) ||
    !command.evidence.trim() || !command.description.trim() || !context.eligibleReviewers.includes(command.reviewer) ||
    receipts.some(item => item.cases.some(row => row.reference === ref))) {
    return error('Use a unique discrepancy reference and provide its manifest line, quantities, description, evidence and reviewer.')
  }
  const limit = command.category === 'Excess shipment' ? actual - line.units : ['Missing quantities', 'Short shipment'].includes(command.category)
    ? line.units - actual : actual
  if (units > limit) return error('Discrepancy quantity exceeds the difference or affected count.')
  const result: Discrepancy = { ...entry, caseId: entry.id, reference: ref, line: structuredClone(line), category: command.category,
    actual, expected: line.units, units, description: command.description.trim(), evidence: command.evidence.trim(),
    reviewer: command.reviewer, status: 'Reported', resolution: 'Pending investigation', reason: '' }
  return { ...receipt, cases: [...receipt.cases, result] }
}

function updatePosting(receipt: Receipt, command: Extract<Update, { type: 'submit' | 'approve' | 'reject' | 'post' }>,
  entry: ChangeIdentity, actor: PoActor) {
  const reason = command.reason.trim()
  if (!reason) return error('Enter the inventory posting reason.')
  if (command.type === 'submit') {
    const line = currentCounts(receipt).find(item => item.allocation.id === command.lineId)
    const units = positive(command.units)
    if (!line || !units || units > lineClassification(receipt, line).awaitingSubmission) {
      return error('Request only inspected accepted units that have not already been submitted or posted.')
    }
    return { ...receipt, postings: [...receipt.postings, { id: entry.id, lineId: line.allocation.id, units,
      events: [{ ...entry, status: 'Submitted' as const, reason }] }] }
  }
  const request = receipt.postings.find(item => item.id === command.requestId)
  const prior = request && postingStatus(request)
  if (actor.role !== 'admin' || !permitsFixture({ ...actor, role: 'admin' }, 'restock') || !request ||
    (command.type === 'post' ? prior !== 'Approved' : prior !== 'Submitted')) {
    return error('Only a verified Administrator can decide submitted quantities or post an approved request once.')
  }
  const event: PostingEvent = { ...entry, reason, status: command.type === 'approve' ? 'Approved' : command.type === 'reject' ? 'Rejected' : 'Posted',
    movement: command.type === 'post' ? 'DEMO-IN-' + request.id : undefined }
  return { ...receipt, postings: receipt.postings.map(item => item.id === request.id ? { ...item, events: [...item.events, event] } : item) }
}

function update(receipts: readonly Receipt[], receipt: Receipt, command: Update, context: ReceivingContext, actor: PoActor,
  shipment: Shipment, entry: ChangeIdentity): { value: Receipt; action: string; detail: string } | { error: string } {
  switch (command.type) {
    case 'count': {
      const reason = command.reason.trim()
      if (!reason || !mayCorrectReceipt(receipts, receipt)) return error('Correct only the latest receipt with no downstream decisions and record a reason.')
      const result = makeCounts(receipts, shipment, context, command.counts, receipt.id)
      return 'error' in result ? result : { value: { ...receipt, versions: [...receipt.versions, { ...entry, ...result, reason }] },
        action: 'Quantity update', detail: reason }
    }
    case 'cancel':
      if (!command.reason.trim() || !mayCorrectReceipt(receipts, receipt)) return error('Cancel only the latest receipt with no downstream decisions and record a reason.')
      return { value: { ...receipt, cancelled: true }, action: 'Receiving cancellation', detail: command.reason.trim() }
    case 'inspect': {
      const result = inspection(receipt, command, entry)
      return 'error' in result ? result : { value: result, action: command.outcome === 'Quarantined' ? 'Quarantine' : 'Inspection decision',
        detail: command.outcome + ' · ' + command.units }
    }
    case 'discrepancy':
    case 'resolve': {
      const result = updateCase(receipts, receipt, shipment, command, context, entry, actor)
      return 'error' in result ? result : { value: result, action: command.type === 'resolve' ? 'Discrepancy review' : 'Discrepancy creation',
        detail: result.cases.at(-1)!.reference }
    }
    default: {
      const result = updatePosting(receipt, command, entry, actor)
      return 'error' in result ? result : { value: result, action: {
        submit: 'Posting submission', approve: 'Administrator posting approval', reject: 'Posting rejection', post: 'Inventory posting',
      }[command.type], detail: command.reason.trim() }
    }
  }
}

export function applyReceivingCommand(receipts: readonly Receipt[], command: ReceivingCommand, context: ReceivingContext):
{ receipts: readonly Receipt[]; id: string } | { error: string } {
  const { actor, at, key } = context
  if (!canUsePurchaseOrders(actor)) return error('An active, authorized workspace session is required.')
  if (receipts.some(receipt => receipt.audit.some(event => event.id === key))) return error('This receiving action was already recorded.')
  const entry = { id: key, at, actor: actor.id, actorName: actor.name }
  if (command.type === 'register') {
    const shipment = context.shipments.find(item => item.id === command.shipmentId)
    const handoff = shipment && readyAt(shipment)
    if (!shipment || !handoff || !canAccessDestination(actor, shipment.branch)) return error('Select a dispatched shipment ready for receiving in your assigned scope.')
    const reference = normalize(command.reference)
    if (!referenceValid(reference) || receipts.some(item => item.reference === reference)) return error('Enter a unique receiving reference.')
    const time = eventTimestamp(command.receivedAt)
    if (!time || time > at || time.slice(0, 16) < handoff.slice(0, 16) || !command.deliveryReference.trim() || !command.manifestReference.trim()) {
      return error('Enter valid delivery and manifest references and a Manila receiving time between handoff and now.')
    }
    const result = makeCounts(receipts, shipment, context, command.counts)
    if ('error' in result) return result
    const item: Receipt = { id: key, reference, shipmentId: shipment.id, shipmentReference: shipment.reference,
      supplierId: shipment.supplierId, supplierName: shipment.supplierName, branch: shipment.branch, receivedAt: time < handoff ? handoff : time,
      deliveryReference: command.deliveryReference.trim(), manifestReference: command.manifestReference.trim(), notes: command.notes.trim(),
      versions: [{ ...entry, ...result, reason: 'Initial quantity count' }], audit: [{ ...entry, action: 'Receiving creation', detail: reference },
        ...countQuarantine(entry, result.counts)],
      inspections: [], cases: [], postings: [], cancelled: false }
    return { receipts: [...receipts, item], id: item.id }
  }
  const receipt = receipts.find(item => item.id === command.id)
  const shipment = receipt && context.shipments.find(item => item.id === receipt.shipmentId)
  if (!receipt || !shipment || receipt.cancelled || !canAccessDestination(actor, receipt.branch)) return error('This receipt is unavailable for your assignment or status.')
  if (command.expected !== receipt.audit.length) return error('The receipt changed. Review its current details before continuing.')
  const result = update(receipts, receipt, command, context, actor, shipment, entry)
  if ('error' in result) return result
  const quarantine = command.type === 'count' ? countQuarantine(entry, currentCounts(result.value)) : []
  const updated = { ...result.value, audit: [...receipt.audit, { ...entry, action: result.action, detail: result.detail }, ...quarantine] }
  return { receipts: receipts.map(item => item.id === updated.id ? updated : item), id: updated.id }
}
