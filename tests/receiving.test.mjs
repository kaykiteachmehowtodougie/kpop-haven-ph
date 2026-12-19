import assert from 'node:assert/strict'
import test from 'node:test'
import { applyReceivingCommand } from '../src/admin/receiving/commands.ts'
import { criteriaNames, currentCounts, latestCases, lineClassification, postedInventory, receivingBalance, shipmentReceivingStatus,
  visibleReceipts } from '../src/admin/receiving/model.ts'
import { receivingPdf, receivingReport } from '../src/admin/receiving/report.ts'

const staff = { id: 'staff', name: 'Fictional Staff', role: 'staff', branch: 'Bacolod', active: true, verified: true }
const manager = { ...staff, id: 'manager', role: 'manager', name: 'Fictional Manager' }
const admin = { ...staff, id: 'admin', role: 'admin', branch: null, name: 'Fictional Administrator' }
const line = { id: 'manifest-line', orderId: 'po', orderReference: 'DEMO-PO', lineId: 'po-line', versionId: 'po-v1',
  quoteId: 'quote', quoteReference: 'DEMO-Q:2', productId: 'album', variantId: 'limited', product: 'Fictional album',
  variant: 'Limited edition', supplierCode: 'ALB-1', description: 'Fictional sleeve', ordered: 12n, units: 8n, packageReference: 'BOX-1' }
const shipment = { id: 'ship', reference: 'DEMO-SHIP', supplierId: 'supplier', supplierName: 'Fictional supplier', branch: 'Bacolod',
  manifest: [line], stage: 'Ready for Receiving', cancelled: false, tracking: [
    { status: 'Dispatched', occurredAt: '2026-12-17T03:00:00.000Z' },
    { status: 'Ready for Receiving', occurredAt: '2026-12-18T01:00:00.000Z' },
  ] }
const order = { id: 'po', destination: 'Bacolod', supplier: { id: 'supplier' }, status: 'Approved',
  versions: [{ id: 'po-v1', lines: [{ id: 'po-line', units: 12n, quote: { id: 'quote', productId: 'album', variantId: 'limited',
    currency: 'USD', unitPrice: '1.25', fx: { rate: '52.5' } } }] }], events: [{ action: 'approve', versionId: 'po-v1' }] }
const context = { actor: staff, shipments: [shipment], orders: [order], eligibleReviewers: [staff.id, admin.id, manager.id],
  at: '2026-12-18T02:00:00.000Z' }
const count = (extra = {}) => ({ lineId: line.id, physical: '4', missing: '', damaged: '', incorrect: '', evidence: 'DEMO-EVIDENCE',
  notes: 'Fictional carton count', ...extra })
const input = { type: 'register', reference: 'DEMO-RC-1', shipmentId: shipment.id, receivedAt: '2026-12-18T10:00',
  deliveryReference: 'DEL-1', manifestReference: 'MNF-1', notes: 'Fictional receiving', counts: [count()] }
const register = (overrides = {}, more = {}, receipts = [], key = 'receipt-1') =>
  applyReceivingCommand(receipts, { ...input, ...overrides }, { ...context, key, ...more })
const receipt = result => result.receipts[0]
const update = (result, command, more = {}) => {
  const row = receipt(result)
  return applyReceivingCommand(result.receipts, { id: row.id, expected: row.audit.length, ...command },
    { ...context, key: 'action-' + row.audit.length, ...more })
}
const criteria = Object.fromEntries(Object.keys(criteriaNames).map(key => [key, key === 'documentation' ? 'Unconfirmed' : 'Pass']))
const inspect = (result, outcome, units, extra = {}) => update(result, {
  type: 'inspect', lineId: line.id, units, outcome, criteria, notes: 'Fictional inspection', evidence: 'DEMO-QA',
  proposedResolution: 'Supplier review', ...extra,
})
const submit = (result, units = '2') => update(result, { type: 'submit', lineId: line.id, units, reason: 'Eligible receiving units' })
const decide = (result, type, actor = admin) => update(result,
  { type, requestId: receipt(result).postings[0].id, reason: 'Confirmed fictional approval' }, { actor })
const qty = result => lineClassification(receipt(result), currentCounts(receipt(result))[0])

test('requires explicit handoff of a dispatched, assigned shipment and valid Manila receiving time', () => {
  assert.match(register({ shipmentId: 'unknown' }).error, /ready/)
  assert.match(register({}, { shipments: [{ ...shipment, tracking: shipment.tracking.slice(0, 1) }] }).error, /ready/)
  assert.match(register({}, { shipments: [{ ...shipment, cancelled: true }] }).error, /ready/)
  assert.match(register({ receivedAt: '2026-12-18T08:00' }).error, /time/)
  assert.match(register({ receivedAt: '2026-12-18T10:01' }).error, /time/)
  assert.equal(receipt(register()).receivedAt, '2026-12-18T02:00:00.000Z')
})

test('preserves the exact approved PO, quotation, shipment and variant snapshot', () => {
  const result = register()
  const saved = currentCounts(receipt(result))[0].allocation
  assert.deepEqual([saved.orderId, saved.versionId, saved.lineId, saved.quoteId, saved.productId, saved.variantId], ['po', 'po-v1', 'po-line', 'quote', 'album', 'limited'])
  assert.notEqual(saved, line)
  assert.equal(order.versions[0].lines[0].quote.fx.rate, '52.5')
  assert.match(register({}, { orders: [{ ...order, events: [] }] }).error, /approved PO/)
  assert.match(register({}, { shipments: [{ ...shipment, manifest: [{ ...line, variantId: 'substitute' }] }] }).error, /snapshot/)
})

test('conserves partial and complete receiving across repeated batches without allowing duplicate references or overcounts', () => {
  const a = register({ counts: [count({ physical: '3' })] })
  assert.equal(shipmentReceivingStatus(shipment, a.receipts), 'Partial receiving')
  assert.match(register({ reference: ' demo-rc-1 ' }, {}, a.receipts, 'other').error, /unique/)
  assert.match(register({ reference: 'DEMO-RC-2', counts: [count({ physical: '6' })] }, {}, a.receipts, 'receipt-2').error, /exceed/)
  const full = register({ reference: 'DEMO-RC-2', counts: [count({ physical: '5' })] }, {}, a.receipts, 'receipt-2')
  assert.equal(shipmentReceivingStatus(shipment, full.receipts), 'Complete receiving')
  assert.deepEqual(receivingBalance(full.receipts, shipment.id, line), { received: 8n, remaining: 0n, missing: 0n, unreported: 0n })
  assert.equal(postedInventory(full.receipts).length, 0)
  assert.match(register({ counts: [count(), count()] }).error, /once/)
  assert.match(register({ reference: 'REPLAY-01' }, {}, a.receipts, receipt(a).id).error, /already recorded/)
})

test('keeps missing outside physical custody and fills outstanding shortages with later receipts', () => {
  const a = register({ counts: [count({ physical: '2', damaged: '1', missing: '3' })] })
  assert.deepEqual(receivingBalance(a.receipts, shipment.id, line), { received: 2n, remaining: 6n, missing: 3n, unreported: 3n })
  assert.equal(qty(a).awaiting, 1n)
  assert.equal(qty(a).damaged, 1n)
  assert.equal(receipt(a).audit.at(-1).action, 'Quarantine')
  assert.match(register({ reference: 'DEMO-RC-2', counts: [count({ physical: '0', missing: '4' })] }, {}, a.receipts, 'receipt-2').error, /exceed/)
  const later = register({ reference: 'DEMO-RC-2', counts: [count({ physical: '2' })] }, {}, a.receipts, 'receipt-2')
  assert.deepEqual(receivingBalance(later.receipts, shipment.id, line), { received: 4n, remaining: 4n, missing: 1n, unreported: 3n })
  assert.match(register({ counts: [count({ physical: '1.5' })] }).error, /whole/)
  assert.match(register({ counts: [count({ physical: '1', incorrect: '1', damaged: '1' })] }).error, /physical count/)
})

test('appends correction and cancellation history and releases only unprocessed receiving quantities', () => {
  const a = register()
  const revised = update(a, { type: 'count', counts: [count({ physical: '2' })], reason: 'Verified recount' })
  assert.deepEqual(receipt(revised).versions.map(item => item.counts[0].physical), [4n, 2n])
  const cancelled = update(revised, { type: 'cancel', reason: 'Duplicate paper form' })
  assert.equal(receipt(cancelled).audit.at(-1).action, 'Receiving cancellation')
  assert.equal(receivingBalance(cancelled.receipts, shipment.id, line).remaining, 8n)
  assert.match(update(inspect(a, 'Awaiting Inspection', '1'), { type: 'cancel', reason: 'Too late' }).error, /downstream/)
})

test('reconciles accepted, rejected, damaged and quarantined outcomes against the physical count', () => {
  const a = register({ counts: [count({ physical: '7', damaged: '1', incorrect: '1' })] })
  let result = inspect(a, 'Awaiting Inspection', '2')
  assert.equal(qty(result).awaiting, 5n)
  result = inspect(result, 'Accepted', '2')
  result = inspect(inspect(inspect(result, 'Damaged', '1'), 'Incorrect Item', '1'), 'Quarantined', '1')
  const state = qty(result)
  assert.equal(state.awaiting, 0n)
  assert.equal(state.incorrect, 2n)
  assert.equal(state.accepted + state.rejected + state.damaged + state.quarantined, 7n)
  assert.equal(receipt(result).inspections.length, 5)
  assert.match(inspect(result, 'Accepted', '1').error, /awaiting balance/)
  assert.deepEqual(postedInventory(result.receipts), [])
})

test('blocks acceptance of an incorrect variant and retains other inspection outcomes without credit or posting', () => {
  const a = register()
  assert.match(inspect(a, 'Accepted', '1', { criteria: { ...criteria, variant: 'Issue' } }).error, /matching/)
  const rejected = inspect(a, 'Incorrect Item', '1', { criteria: { ...criteria, variant: 'Issue' } })
  assert.equal(qty(rejected).incorrect, 1n)
  assert.match(submit(rejected, '1').error, /accepted/)
  assert.equal(qty(inspect(rejected, 'Missing Components', '1')).rejected, 2n)
})

test('admits only accepted units to posting capacity and requires separate Administrator approval and posting', () => {
  const accepted = inspect(register(), 'Accepted', '3')
  const filed = submit(accepted, '2')
  assert.match(submit(filed, '2').error, /already/)
  assert.match(decide(filed, 'post').error, /approved/)
  assert.match(decide(filed, 'approve', staff).error, /Administrator/)
  assert.match(decide(filed, 'approve', manager).error, /Administrator/)
  const approved = decide(filed, 'approve')
  assert.equal(qty(approved).approved, 2n)
  assert.deepEqual(postedInventory(approved.receipts), [])
  const posted = decide(approved, 'post')
  assert.equal(qty(posted).posted, 2n)
  assert.equal(qty(posted).awaitingSubmission, 1n)
  assert.equal(postedInventory(posted.receipts)[0].units, 2n)
  assert.match(decide(posted, 'post').error, /once/)
  assert.match(receipt(posted).postings[0].events.at(-1).movement, /^DEMO-IN-/)
})

test('rejection releases posting capacity, stale requests are rejected and conservation holds through movements', () => {
  const a = submit(inspect(register(), 'Accepted', '4'))
  const denied = decide(a, 'reject')
  assert.equal(qty(denied).awaitingSubmission, 4n)
  assert.match(applyReceivingCommand(denied.receipts, { type: 'approve', id: receipt(a).id, expected: receipt(a).audit.length,
    requestId: receipt(a).postings[0].id, reason: 'Stale' }, { ...context, actor: admin, key: 'unique' }).error, /changed/)
  const refile = submit(denied, '4')
  const id = receipt(refile).postings.at(-1).id
  const approved = update(refile, { type: 'approve', requestId: id, reason: 'Approved after review' }, { actor: admin })
  const posted = update(approved, { type: 'post', requestId: id, reason: 'Confirmed' }, { actor: admin })
  assert.equal(postedInventory(posted.receipts)[0].units, 4n)
  assert.equal(qty(posted).accepted, 4n)
  assert.equal(order.versions[0].lines[0].units, 12n)
  assert.equal(shipment.manifest[0].units, 8n)
})

test('restricts branch views and commands to verified assignments', () => {
  const cross = { ...manager, branch: 'Silay' }
  const guest = { ...staff, role: 'guest' }
  const result = register()
  assert.equal(visibleReceipts(result.receipts, cross).length, 0)
  assert.equal(visibleReceipts(result.receipts, admin).length, 1)
  assert.equal(visibleReceipts(result.receipts, guest).length, 0)
  assert.match(register({}, { actor: cross }).error, /assigned/)
  assert.match(register({}, { actor: { ...manager, verified: false } }).error, /authorized/)
  assert.match(update(result, { type: 'cancel', reason: 'Cross branch' }, { actor: cross }).error, /assignment/)
})

test('records supplier discrepancies as evidence and preserves Administrator review history without financial effects', () => {
  const a = register()
  const command = { type: 'discrepancy', lineId: line.id, reference: 'DEMO-CASE-1', category: 'Missing quantities',
    actual: '6', units: '2', description: 'Two pieces outstanding', evidence: 'CASE-DOC', reviewer: admin.id }
  const reported = update(a, command)
  assert.match(update(reported, command).error, /unique/)
  const review = { type: 'resolve', caseId: latestCases(receipt(reported))[0].caseId,
    status: 'Resolved', resolution: 'Supplier credit request', reason: 'Record proposal only' }
  assert.match(update(reported, review).error, /Administrator/)
  const resolved = update(reported, review, { actor: admin })
  assert.deepEqual(receipt(resolved).cases.map(item => item.status), ['Reported', 'Resolved'])
  assert.deepEqual(postedInventory(resolved.receipts), [])
  assert.match(update(a, { ...command, actual: '7', units: '2' }).error, /difference/)
})

test('prints exact quantities and named Administrator approvals in the fictional report and PDF', () => {
  const posted = decide(decide(submit(inspect(register(), 'Accepted', '2')), 'approve'), 'post')
  const report = receivingReport(receipt(posted))
  assert.deepEqual(report.totals[0], ['DEMO-PO', 'Fictional album / Limited edition', '8', '4', '2', '2', '0', '0', '0', '0', '2'])
  assert.equal(report.approval.at(-1)[3], admin.name)
  const pdf = new TextDecoder().decode(receivingPdf(receipt(posted)))
  assert.match(pdf, /^%PDF-1\.4/)
  assert.match(pdf, /Fictional Administrator/)
  assert.match(pdf, /Expected dispatched: 8/)
  assert.match(pdf, /DEMO-IN-/)
})
