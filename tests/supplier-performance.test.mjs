import assert from 'node:assert/strict'
import test from 'node:test'
import { analyze, defaultFilters, documentation, variantKey } from '../src/admin/supplier-performance/analytics.ts'
import { criteria, filterIssue, initialWeights, periodStart, recordEvaluation, scoreMeasures, weightedScore } from '../src/admin/supplier-performance/evaluations.ts'
import { deliveryPerformance, qualityPerformance, receiptLines } from '../src/admin/supplier-performance/operations.ts'
import { exportReport, reportRows } from '../src/admin/supplier-performance/report.ts'
import { emptyPayables } from '../src/admin/payables/model.ts'

const today = '2026-12-18'
const time = day => day + 'T03:00:00.000Z'
const admin = { id: 'demo-admin', name: 'Fictional Administrator', role: 'admin', active: true, verified: true, branch: null }
const supplier = { id: 's1', tradingName: 'Fictional Sound', legalName: 'Fictional Sound Inc.', code: 'DEMOS', country: 'KR',
  type: 'Music retailer', status: 'Active', email: 'private@example.invalid', offers: [{ id: 'offer', productId: 'album', variantId: 'limited', status: 'Active' }], documents: [] }
const other = { ...supplier, id: 's2', tradingName: 'Fictional Press', code: 'DEMOP', country: 'PH' }
const product = { id: 'album', name: 'Fictional Album', category: 'Albums', artist: 'Fictional Group', variants: [{ id: 'limited' }, { id: 'standard' }] }
const fx = { id: 'frozen-usd', rate: '50.125', base: 'USD', effectiveOn: '2026-12-01', recordedAt: time('2026-12-01'), source: 'Fictional FX' }
const quote = { id: 'q1', reference: 'DEMO-Q', family: 'q1', version: 1, supplierId: supplier.id, supplierName: supplier.tradingName,
  relationshipId: 'offer', productId: product.id, productName: product.name, variantId: 'limited', variantName: 'Limited', status: 'Active',
  quotedOn: '2026-12-01', recordedAt: time('2026-12-01'), validFrom: '2026-12-01', validUntil: '2026-12-31', currency: 'USD',
  unitPrice: '0.02', fx, minimum: '1', leadDays: '', shipping: '', handling: '0', documentReference: '' }
const order = { id: 'po', reference: 'DEMO-PO', orderedOn: '2026-12-12', supplier: { id: supplier.id }, status: 'Approved',
  versions: [{ id: 'po-v1', currency: 'USD', lines: [{ id: 'l1', units: 10n, quote }] }], events: [{ action: 'approve', versionId: 'po-v1' }] }
const allocation = { id: 'line', orderId: 'po', versionId: 'po-v1', lineId: 'l1', productId: 'album', product: 'Fictional Album',
  variantId: 'limited', variant: 'Limited', units: 8n }
const event = (status, day) => ({ status, occurredAt: time(day), at: time(day) })
const estimate = (day, at = '2026-12-12') => ({ day, at: time(at) })
const shipment = { id: 'shipment', reference: 'DEMO-SHIP', supplierId: supplier.id, supplierName: supplier.tradingName, registeredOn: '2026-12-12',
  currency: 'USD', manifest: [allocation], tracking: [event('Dispatched', '2026-12-13'), event('Arrived in Philippines', '2026-12-15')],
  estimates: [estimate('2026-12-15')], exceptions: [], cancelled: false }
const receipt = { id: 'receipt', reference: 'DEMO-RECEIPT', supplierId: supplier.id, supplierName: supplier.tradingName, shipmentId: shipment.id,
  receivedAt: time('2026-12-17'), versions: [{ counts: [{ allocation, physical: 6n, missing: 2n, damaged: 1n, incorrect: 0n }] }],
  inspections: [{ lineId: allocation.id, outcome: 'Accepted', units: 2n }, { lineId: allocation.id, outcome: 'Missing Components', units: 1n },
    { lineId: allocation.id, outcome: 'Quarantined', units: 1n }], postings: [{ lineId: allocation.id, units: 1n, events: [{ status: 'Posted' }] }], cases: [] }
const source = { today, suppliers: [supplier, other], products: [product], orders: [order], shipments: [shipment], receipts: [receipt], payables: emptyPayables,
  procurement: { quotes: [quote], rates: [fx] } }
const filters = defaultFilters(today)

test('delivery uses confirmed arrivals with a pre-arrival original estimate and excludes missing, cancelled and in-transit records', () => {
  const summary = deliveryPerformance([shipment, { ...shipment, tracking: shipment.tracking.slice(0, 1) }, { ...shipment, cancelled: true },
    { ...shipment, estimates: [] }, { ...shipment, estimates: [estimate('2026-12-15', '2026-12-16')] }])
  assert.deepEqual([summary.rows.length, summary.eligible, summary.onTime, summary.delayed, summary.excluded], [5, 1, 1, 0, 4])
  assert.deepEqual([summary.rate, summary.durationCount, summary.duration, summary.earliest, summary.latest], [100, 3, 2, '2026-12-15', '2026-12-15'])
})

test('revised arrival remains visible while lateness is measured against the original estimate for a consolidated shipment', () => {
  const delayed = { ...shipment, manifest: [allocation, { ...allocation, orderId: 'second' }],
    estimates: [estimate('2026-12-14'), estimate('2026-12-16', '2026-12-13')] }
  const summary = deliveryPerformance([delayed, shipment])
  assert.deepEqual([summary.eligible, summary.onTime, summary.delayed, summary.rate, summary.delay], [2, 1, 1, 50, 1])
  assert.deepEqual([summary.rows[0].original, summary.rows[0].revised, summary.rows[0].actual], ['2026-12-14', '2026-12-16', '2026-12-15'])
})

test('PO fulfillment distinguishes partial dispatch, physical partial receiving, administrative closure and unapproved records', () => {
  const summary = analyze({ ...source, orders: [{ ...order, status: 'Closed' }, { ...order, id: 'unfulfilled' }, { ...order, id: 'draft', status: 'Draft' }] }, filters)
  const f = summary.fulfillment
  assert.deepEqual([f.total, f.completed, f.partial, f.unfulfilled, f.approved, f.shipped, f.physical, f.outstanding, f.rate], [3, 0, 1, 1, 20n, 8n, 6n, 14n, 30])
  assert.deepEqual([f.accepted, f.rejected, f.missing, summary.missing], [2n, 1n, 2n, 2n])
  const complete = analyze({ ...source, orders: [{ ...order, versions: [{ ...order.versions[0], lines: [{ id: 'l1', units: 6n, quote }] }] }] }, filters)
  assert.equal(complete.fulfillment.completed, 1)
})

test('quality rates only use completed inspections and retain damage, shortage, pending and quarantine as distinct quantities', () => {
  const q = qualityPerformance(receiptLines([receipt, { ...receipt, cancelled: true }], () => true))
  assert.deepEqual([q.physical, q.completed, q.accepted, q.rejected, q.damaged, q.missingComponents, q.quarantined, q.awaiting, q.posted, q.excluded],
    [6n, 3n, 2n, 1n, 1n, 1n, 1n, 1n, 1n, 3n])
  assert.deepEqual([q.acceptance, q.rejection], [66.66, 33.33])
  assert.equal(qualityPerformance(receiptLines([{ ...receipt, inspections: [] }], () => true)).acceptance, undefined)
  assert.equal(analyze(source, { ...filters, artist: 'Unrelated', category: 'Albums' }).quality.physical, 0n)
})

test('quotation competition uses only exact variants and copied FX while preserving historical revisions', () => {
  const historical = { ...quote, id: 'old', version: 0, unitPrice: '0.01', fx: { ...fx, rate: '49' } }
  const revised = { ...quote, priorId: 'old' }
  const peer = { ...quote, id: 'q2', family: 'q2', supplierId: other.id, unitPrice: '0.03' }
  const different = { ...peer, id: 'q3', family: 'q3', variantId: 'standard', unitPrice: '0.01' }
  const comparisons = analyze({ ...source, procurement: { quotes: [historical, revised, peer, different], rates: [{ ...fx, rate: '1000' }] } }, filters)
  const group = comparisons.quote.groups.find(row => row.key === variantKey('album', 'limited'))
  assert.deepEqual([group.eligible.length, group.low, group.high, group.mean], [2, 100n, 150n, 125n])
  assert.deepEqual([group.history[0].unit, group.history[0].eligible, group.history[1].originalPrevious], [49n, false, '0.01'])
  assert.equal(scoreMeasures(comparisons.scorecards[1], comparisons.quote.groups, group.key).find(row => row.criterion === 'Quote competitiveness').value, 66.66)
})

test('finance projects verified and unapplied payments, overdue outstanding and credit effects in separate currencies', () => {
  const usd = { id: 'invoice1', reference: 'DEMO-USD', supplier: { id: supplier.id }, status: 'Approved',
    versions: [{ invoiceDay: '2026-12-10', dueDay: '2026-12-15', total: { currency: 'USD', amount: 50n } }] }
  const krw = { ...usd, id: 'invoice2', reference: 'DEMO-KRW', versions: [{ ...usd.versions[0], total: { currency: 'KRW', amount: 100n } }] }
  const payment = { id: 'payment', invoiceId: usd.id, supplierId: supplier.id, date: '2026-12-14', status: 'Verified', money: { currency: 'USD', amount: 25n } }
  const payables = { ...emptyPayables, invoices: [usd, krw], payments: [payment, { ...payment, id: 'pending', status: 'Pending verification' }],
    allocations: [{ id: 'allocation', paymentId: payment.id, invoiceId: usd.id, money: { amount: 20n } }],
    credits: [{ id: 'credit', status: 'Approved', invoiceId: usd.id, money: { amount: 5n } }] }
  const summary = analyze({ ...source, payables }, filters).finance
  assert.deepEqual(summary.balances.map(row => [row.currency, row.outstanding]), [['PHP', 0n], ['KRW', 100n], ['USD', 25n]])
  assert.deepEqual(summary.totals.at(-1), { currency: 'USD', verified: 25n, unapplied: 5n })
  assert.deepEqual([summary.timing, summary.timingCount, summary.invoices[0].label, summary.balances.at(-1).overdue], [4, 1, 'Partially paid', 1])
})

test('discrepancies retain latest investigation status, decisions and resolved duration without counting versions twice', () => {
  const entry = { id: '1', exceptionId: 'ex', reference: 'DEMO-CASE', reportedOn: '2026-12-14', category: 'Documentation discrepancy',
    status: 'Investigating', resolution: '', at: time('2026-12-15') }
  const resolved = { ...entry, id: '2', status: 'Resolved', resolution: 'Fictional documents reconciled', at: time('2026-12-17') }
  const receivable = { id: '3', caseId: 'rc', reference: 'DEMO-RC', at: time('2026-12-16'), status: 'Reported', line: allocation, category: 'Missing quantities' }
  const report = analyze({ ...source, shipments: [{ ...shipment, exceptions: [entry, resolved] }], receipts: [{ ...receipt, cases: [receivable] }] }, filters)
  assert.deepEqual([report.discrepancies.total, report.discrepancies.open, report.discrepancies.resolved, report.discrepancies.averageDays], [2, 1, 1, 3])
  assert.equal(report.discrepancies.cases[0].decision, resolved.resolution)
})

test('document metadata completeness distinguishes missing fields and expiry from independent review', () => {
  const summary = documentation({ ...supplier, documents: [
    { type: 'Business registration', reference: 'REF1', description: 'Demo registration', issuedOn: '2026-12-01', expiresOn: '' },
    { type: 'Supplier authorization', reference: 'REF2', description: 'Expired demo', issuedOn: '2025-01-01', expiresOn: '2026-12-01' },
  ] }, today)
  assert.deepEqual([summary.complete, summary.possible, summary.rate, summary.rows.filter(row => row.missing).length], [1, 4, 25, 2])
})

test('weights calculate only sufficient underlying measures and do not give an unobserved supplier a composite', () => {
  const result = analyze(source, filters)
  const measures = scoreMeasures(result.scorecards[0], result.quote.groups, '')
  const weighted = { ...initialWeights, 'Delivery reliability': 3, 'Inspection acceptance': 0 }
  assert.equal(weightedScore(measures, weighted), 90)
  assert.equal(weightedScore(measures, { ...weighted, 'Quote competitiveness': 1 }), undefined)
  assert.equal(weightedScore(scoreMeasures(result.scorecards[1], result.quote.groups, ''), initialWeights), undefined)
  assert.equal(weightedScore(measures, Object.fromEntries(criteria.map(key => [key, 0]))), undefined)
})

test('evaluation history snapshots values and accepts only verified Administrators without changing supplier status', () => {
  const report = analyze(source, filters)
  const card = report.scorecards[0]
  const details = { id: 'evaluation', at: time(today), filters: { ...filters }, weights: { ...initialWeights }, measures: scoreMeasures(card, report.quote.groups, ''),
    rows: reportRows(report, filters, []) }
  const input = { supplierId: supplier.id, outcome: 'Reviewed by Administrator', references: 'DEMO-PO', strengths: 'Private fictional note' }
  for (const actor of [{ ...admin, role: 'manager', branch: 'Bacolod' }, { ...admin, role: 'staff' }, { ...admin, verified: false }, undefined]) {
    assert.match(recordEvaluation([], input, details, card, actor, today).error, /Administrator/)
  }
  const saved = recordEvaluation([], input, details, card, admin, today)
  const score = saved.evaluation.score
  details.measures[0].value = 0
  details.weights['Delivery reliability'] = 10
  assert.equal(saved.history[0].measures[0].value, 100)
  assert.equal(saved.history[0].score, score)
  assert.equal(card.supplier.status, 'Active')
  assert.ok(recordEvaluation(saved.history, input, details, card, admin, today).error)
  assert.equal(periodStart(today, 'Quarterly'), '2026-10-01')
  assert.equal(periodStart(today, 'Monthly'), '2026-12-01')
  assert.equal(periodStart(today, 'Annual'), '2026-01-01')
  assert.ok(filterIssue({ ...filters, from: '2027-01-01' }, today))
})

test('CSV, Excel and PDF share the same filtered report rows and omit private contacts and notes', () => {
  const scoped = { ...filters, supplier: supplier.id }
  const exception = { id: 'ex', exceptionId: 'ex', reference: 'DEMO-EX', category: 'Documentation discrepancy', reportedOn: '2026-12-12',
    at: time(today), status: 'Resolved', resolution: 'Private case decision' }
  const rows = reportRows(analyze({ ...source, shipments: [{ ...shipment, exceptions: [exception] }] }, scoped), scoped,
    [{ supplierId: supplier.id, supplier: supplier.tradingName, filters, outcome: 'Recorded for review', strengths: 'Private note' }])
  const csv = exportReport(rows, 'csv').body
  const xlsx = Buffer.from(exportReport(rows, 'xlsx').body)
  const pdf = Buffer.from(exportReport(rows, 'pdf').body).toString()
  for (const exportText of [csv, xlsx.toString(), pdf]) {
    assert.match(exportText, /Physically received units/)
    assert.doesNotMatch(exportText, /Fictional Press|private@example\.invalid|Private note|Private case decision/)
  }
  assert.match(csv, /"Physically received units","6"/)
  assert.equal(xlsx.subarray(0, 2).toString(), 'PK')
  assert.ok(pdf.startsWith('%PDF-1.4'))
})
