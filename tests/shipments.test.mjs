import assert from 'node:assert/strict'
import test from 'node:test'
import { applyShipmentCommand } from '../src/admin/shipments/commands.ts'
import { buildManifest, hasShipmentAllocation, lineBalance } from '../src/admin/shipments/manifest.ts'
import { arrivalMetrics, currentDocuments, latestExceptions, shipmentStatus, visibleShipments } from '../src/admin/shipments/model.ts'
import { eventTimestamp } from '../src/admin/shipments/tracking.ts'

const admin = { id: 'admin', name: 'Fictional Administrator', role: 'admin', branch: null, active: true, verified: true }
const staff = { ...admin, id: 'staff', role: 'staff', branch: 'Bacolod' }
const manager = { ...staff, id: 'manager', role: 'manager' }
const supplier = { id: 'supplier', legalName: 'Fictional supplier', tradingName: '', country: 'KR' }
const at = '2026-12-18T08:00:00Z'
const today = '2026-12-18'
const rate = { id: 'krw-demo', base: 'KRW', target: 'PHP', rate: '0.04005', source: 'Fictional rate', evidence: 'DEMO-KRW',
  effectiveOn: today, recordedAt: at, actor: admin.id, status: 'Active' }
function order(id, extra = {}) {
  const version = { id: id + '-v1', currency: 'USD', lines: [{ id: id + '-line', units: 10n, productDescription: 'Demo sleeve',
    supplierDescription: 'Limited edition', quote: { id: 'quote-' + id, reference: 'QT-' + id, productId: 'album',
      variantId: 'special', productName: 'Album', variantName: 'Special', supplierCode: 'DEMO-ALBUM', unitPrice: '0.13',
      fx: { rate: '52.50', base: 'USD', target: 'PHP' } } }] }
  return { id, reference: 'PO-' + id, destination: 'Bacolod', supplier, status: 'Approved',
    versions: [version], events: [{ action: 'approve', versionId: version.id }], ...extra }
}
const orders = [order('01'), order('02')]
const context = { orders, suppliers: [supplier], rates: [rate], responsibleIds: [admin.id, staff.id, manager.id],
  today, at, actor: admin }
const line = (id = '01', units = '4') => ({ orderId: id, versionId: id + '-v1', lineId: id + '-line', units, packageReference: 'BOX-1' })
const input = { reference: 'SHIP-01', supplierId: supplier.id, branch: 'Bacolod', estimated: '2026-12-20',
  registration: { supplierReference: 'DEMO-1', originCountry: 'KR', originLocation: 'Fictional origin', destinationLocation: 'Sample PH terminal',
    method: 'Air freight', provider: '', tracking: '', billOfLading: '', airwayBill: '', container: '', estimatedTransit: '2',
    commercialReference: 'DOC-1', notes: 'Fixture notes', responsible: staff.id }, lines: [line()] }
const register = (values = {}, more = {}, shipments = [], key = 'shipment-1') =>
  applyShipmentCommand(shipments, { type: 'register', input: { ...input, ...values } }, { ...context, key, ...more })
const change = (result, command, more = {}, index = 0) => {
  const shipment = result.shipments[index]
  return applyShipmentCommand(result.shipments, { id: shipment.id, expected: shipment.changes.length, ...command },
    { ...context, key: shipment.id + '-' + shipment.changes.length, ...more })
}
const shipment = result => result.shipments[0]
const step = (result, status, more = {}) => change(result, { type: 'track', status, time: '2026-12-18T16:00',
  location: 'Fictional location', description: 'Fixture update for ' + status, support: 'TRACK-1', notes: '' }, more)
const customs = { arrivalNotice: 'ARR-1', documentation: 'Confirmed in preview', assessmentStatus: 'Assessment referenced',
  additionalInformation: '', assessmentReference: 'ASSESS-1', paymentReference: '', clearanceReference: 'CLEAR-1',
  releaseReference: 'RELEASE-1', requirements: 'Unconfirmed import review' }
const inPhilippines = () => step(step(register(), 'Dispatched'), 'Arrived in Philippines')
function domesticTransit() {
  let result = change(inPhilippines(), { type: 'customs', fields: customs })
  result = step(step(result, 'Customs Processing'), 'Customs Cleared')
  result = change(result, { type: 'domestic', fields: { provider: 'Fictional provider', tracking: 'DOM-1', estimated: '2026-12-19', contact: 'Demo employee', notes: '' } }, { actor: staff })
  return step(result, 'In Domestic Transit')
}

test('registers a normalized shipment and snapshots the approved PO, quote, product and variant identities', () => {
  const result = register({ reference: ' ship-01 ' })
  const row = shipment(result)
  assert.equal(row.reference, 'SHIP-01')
  const manifest = row.manifest[0]
  assert.deepEqual([manifest.orderId, manifest.versionId, manifest.quoteId, manifest.productId, manifest.variantId, manifest.ordered, manifest.units],
    ['01', '01-v1', 'quote-01', 'album', 'special', 10n, 4n])
  assert.equal(orders[0].versions[0].lines[0].quote.unitPrice, '0.13')
  assert.equal(orders[0].versions[0].lines[0].units, 10n)
  assert.equal(row.notices[0].subject, 'Shipment registered')
  assert.match(register({}, {}, result.shipments, 'new-key').error, /unique/)
  assert.match(register({ registration: { ...input.registration, originCountry: 'PH' } }).error, /overseas/)
})

test('requires live approved versions for the selected supplier and a named matching destination', () => {
  assert.match(register({}, { orders: [order('01', { status: 'Draft' })] }).error, /approved/)
  assert.match(register({}, { orders: [order('01', { status: 'Closed' })] }).error, /approved/)
  assert.match(register({}, { orders: [order('01', { events: [] })] }).error, /approved/)
  assert.match(register({}, { orders: [order('01', { destination: 'Organization-wide' })] }).error, /branch/)
  assert.match(register({}, { orders: [order('01', { supplier: { id: 'different' } })] }).error, /supplier/)
  assert.match(register({ lines: [{ ...line(), versionId: 'stale' }] }).error, /version changed/)
})

test('consolidates eligible orders only with shared commercial documentation and currency', () => {
  const consolidated = register({ lines: [line(), line('02')] })
  assert.equal(shipment(consolidated).manifest.length, 2)
  assert.match(register({ lines: [line(), line('02')], registration: { ...input.registration, commercialReference: '' } }).error, /common commercial/)
  const second = { ...orders[1], versions: [{ ...orders[1].versions[0], currency: 'KRW' }] }
  assert.match(register({ lines: [line(), line('02')] }, { orders: [orders[0], second] }).error, /currency/)
  assert.match(register({ lines: [line(), line()] }).error, /only once/)
  assert.match(register({ lines: [line('01', '0')] }).error, /positive/)
})

test('conserves partial allocations across shipments, distinguishes pending and dispatched quantities and rejects over-allocation', () => {
  const first = register()
  const second = register({ reference: 'SHIP-02', lines: [line('01', '6')] }, {}, first.shipments, 'shipment-2')
  assert.deepEqual(lineBalance(second.shipments, '01', '01-line', 10n), { allocated: 10n, shipped: 0n, unshipped: 10n, available: 0n })
  assert.match(register({ reference: 'SHIP-03', lines: [line('01', '1')] }, {}, second.shipments, 'shipment-3').error, /unallocated/)
  const dispatched = step(second, 'Dispatched')
  assert.deepEqual(lineBalance(dispatched.shipments, '01', '01-line', 10n), { allocated: 10n, shipped: 4n, unshipped: 6n, available: 0n })
  assert.equal(hasShipmentAllocation(dispatched.shipments, '01'), true)
  assert.match(buildManifest(dispatched.shipments, orders, supplier.id, 'Bacolod', [line('01', '7')], 'shipment-2', '').error, /unallocated/)
})

test('edits and releases prepared allocations while preserving manifest history and forbidding dispatched cancellation', () => {
  const prepared = register()
  const revised = change(prepared, { type: 'manifest', lines: [line('01', '5')], registration: input.registration, reason: 'Combine cartons' })
  assert.deepEqual(shipment(revised).manifestHistory.map(item => item.lines[0].units), [4n, 5n])
  const cancelled = change(revised, { type: 'cancel', reason: 'Forwarder unavailable' })
  assert.equal(hasShipmentAllocation(cancelled.shipments, '01'), false)
  assert.equal(lineBalance(cancelled.shipments, '01', '01-line', 10n).available, 10n)
  assert.match(change(step(revised, 'Dispatched'), { type: 'cancel', reason: 'Too late' }).error, /undispatched/)
})

test('appends chronological manual events and rejects skipped, stale or backwards transitions', () => {
  const registered = register()
  assert.match(step(registered, 'Customs Processing').error, /unavailable/)
  const departed = step(registered, 'Dispatched')
  assert.equal(shipment(departed).tracking[1].previous, 'Shipment Prepared')
  assert.equal(shipment(departed).tracking[1].support, 'TRACK-1')
  assert.match(step(departed, 'Dispatched').error, /unavailable/)
  const event = { type: 'track', status: 'In Transit', time: '2026-12-18T15:59', location: 'Fixture', description: 'Historical', support: '', notes: '' }
  assert.match(change(departed, event).error, /event time/)
  assert.match(applyShipmentCommand(departed.shipments, { ...event, id: 'shipment-1', expected: 1 }, { ...context, key: 'stale' }).error, /changed/)
  assert.equal(eventTimestamp('2026-12-18T16:00'), '2026-12-18T08:00:00.000Z')
  assert.equal(eventTimestamp('2026-02-31T14:00'), '')
})

test('retains original and changed arrival estimates and detects overdue Philippine arrival using Manila dates', () => {
  const initial = step(register(), 'Dispatched')
  const revised = change(initial, { type: 'estimate', day: '2026-12-23', reason: 'Fictional rebooking' })
  assert.deepEqual(arrivalMetrics(shipment(revised), '2026-12-24'), { original: '2026-12-20', latest: '2026-12-23',
    arrived: '', dispatched: '2026-12-18', transitDays: 6, overdue: true, delayDays: 4 })
  assert.equal(arrivalMetrics(shipment(revised), '2026-12-23').overdue, false)
  const later = change(register({ estimated: '' }), { type: 'estimate', day: '2026-12-23', reason: 'First forecast after registration' })
  assert.equal(arrivalMetrics(shipment(later), today).original, '')
  const delayed = step(initial, 'Delayed')
  assert.equal(shipmentStatus(shipment(delayed)), 'Delayed')
  assert.match(step(delayed, 'Delayed').error, /flagged/)
  assert.equal(shipmentStatus(shipment(step(delayed, 'Arrived in Philippines'))), 'Arrived in Philippines')
})

test('records and revises fictional document metadata without losing prior verification and rejects unrelated orders', () => {
  const result = register()
  const fields = { type: 'Packing list', reference: 'PACK-1', issuer: 'Fictional supplier', issueDay: today,
    expires: '', verification: 'Unconfirmed', notes: 'Sample metadata', orderId: '01' }
  assert.match(change(result, { type: 'document', fields: { ...fields, orderId: '02' } }).error, /manifest/)
  assert.match(change(result, { type: 'document', fields: { ...fields, expires: '2026-12-17' } }).error, /metadata/)
  const recorded = change(result, { type: 'document', fields })
  const revised = change(recorded, { type: 'document', fields: { ...fields, verification: 'Verified in preview',
    documentId: shipment(recorded).documents[0].documentId } })
  assert.deepEqual(shipment(revised).documents.map(item => item.verification), ['Unconfirmed', 'Verified in preview'])
  assert.equal(currentDocuments(shipment(revised)).length, 1)
})

test('requires arrival and recorded clearance and release references before domestic dispatch', () => {
  assert.match(change(register(), { type: 'customs', fields: customs }).error, /after Philippine arrival/)
  const arrived = inPhilippines()
  assert.match(step(arrived, 'Customs Processing').error, /arrival notification/)
  const recorded = change(arrived, { type: 'customs', fields: { ...customs, releaseReference: '' } })
  const pending = step(step(recorded, 'Customs Processing'), 'Customs Clearance Pending')
  assert.match(step(pending, 'Customs Cleared').error, /release/)
  const updated = change(pending, { type: 'customs', fields: customs })
  const cleared = step(updated, 'Customs Cleared')
  assert.equal(shipment(cleared).customs.length, 2)
  assert.match(step(cleared, 'In Domestic Transit').error, /delivery plan/)
})

test('records currencies and exact expense FX snapshots, including explicitly unconfirmed rates', () => {
  const result = register()
  const fields = { category: 'International freight', type: 'Quoted', currency: 'KRW', amount: '100',
    source: 'Fictional expense quote', rateId: rate.id, verification: 'Unconfirmed' }
  const withExpense = change(result, { type: 'expense', fields })
  assert.equal(shipment(withExpense).expenses[0].php, 401n)
  assert.notEqual(shipment(withExpense).expenses[0].fx, rate)
  const changedRate = { ...rate, rate: '9' }
  const next = change(withExpense, { type: 'expense', fields: { ...fields, rateId: '' } }, { rates: [changedRate] })
  assert.equal(shipment(next).expenses[0].fx.rate, '0.04005')
  assert.equal(shipment(next).expenses[1].php, undefined)
  assert.match(change(result, { type: 'expense', fields: { ...fields, currency: 'USD' } }).error, /currency and date/)
  assert.match(change(result, { type: 'expense', fields: { ...fields, amount: '1.50' } }).error, /currency amount/)
})

test('enforces role and branch scope for tracking, domestic coordination and receiving readiness', () => {
  assert.match(register({}, { actor: staff }).error, /Administrator/)
  const result = domesticTransit()
  const outOfBranch = { ...manager, branch: 'Silay' }
  assert.equal(visibleShipments(result.shipments, outOfBranch).length, 0)
  assert.equal(visibleShipments(result.shipments, { ...admin, role: 'customer' }).length, 0)
  assert.equal(visibleShipments(result.shipments, { ...manager, verified: false }).length, 0)
  assert.match(step(result, 'Arrived at Destination Branch', { actor: outOfBranch }).error, /assignment/)
  const arrived = step(result, 'Arrived at Destination Branch', { actor: staff })
  const ready = step(arrived, 'Ready for Receiving', { actor: manager })
  assert.equal(shipment(ready).stage, 'Ready for Receiving')
  assert.match(step(ready, 'Completed', { actor: manager }).error, /unavailable/)
  assert.equal(shipment(step(ready, 'Completed')).stage, 'Completed')
  assert.equal(orders[0].versions[0].lines[0].units, 10n)
})

test('keeps exception history and prevents duplicate events or notification previews on replay', () => {
  const started = domesticTransit()
  const fields = { reference: 'EX-01', category: 'Damaged shipment', reportedOn: today, description: 'Fictional damaged carton',
    evidence: 'EVID-1', reviewer: admin.id, status: 'Reported', resolution: '', reason: '' }
  const reported = change(started, { type: 'exception', fields }, { actor: staff })
  assert.equal(shipmentStatus(shipment(reported)), 'Exception Reported')
  assert.equal(shipment(reported).notices.filter(item => item.subject === 'Shipment exception reported').length, 1)
  assert.match(change(reported, { type: 'exception', fields }).error, /exists/)
  assert.match(change(reported, { type: 'exception', fields }, { key: shipment(reported).changes.at(-1).id }).error, /already recorded/)
  const exceptionId = shipment(reported).exceptions[0].exceptionId
  const resolved = { ...fields, exceptionId, status: 'Resolved', resolution: 'Repack', reason: 'Fictional reviewer confirms' }
  assert.match(change(reported, { type: 'exception', fields: resolved }, { actor: staff }).error, /reviewer/)
  const closed = change(reported, { type: 'exception', fields: resolved })
  assert.equal(shipment(closed).exceptions.length, 2)
  assert.equal(latestExceptions(shipment(closed))[0].status, 'Resolved')
  assert.equal(shipmentStatus(shipment(closed)), 'In Domestic Transit')
  assert.equal(new Set(shipment(closed).notices.map(item => item.id)).size, shipment(closed).notices.length)
})
