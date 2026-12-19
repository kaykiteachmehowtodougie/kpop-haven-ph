import assert from 'node:assert/strict'
import test from 'node:test'
import { calculate, distribute, initialOptions, priced, shipmentCosts } from '../src/admin/landed-cost/calculation.ts'
import { activeVersions, costApproval, emptyHistory, updateHistory } from '../src/admin/landed-cost/history.ts'
import { grossPreview, profitability } from '../src/admin/landed-cost/profit.ts'
import { exportCosts, reportRows } from '../src/admin/landed-cost/report.ts'
import { emptyPayables } from '../src/admin/payables/model.ts'

const today = '2026-12-18'
const at = today + 'T04:00:00.000Z'
const admin = { id: 'adm', name: 'Fictional Administrator', role: 'admin', branch: null, active: true, verified: true }
const fx = (base, rate) => ({ id: 'frozen-' + base, base, rate, target: 'PHP', source: 'Fictional rate source', effectiveOn: today, recordedAt: at })
const php = fx('PHP', '1')
const usd = fx('USD', '50.125')
const krw = fx('KRW', '0.04005')
const products = [{ id: 'album', name: 'Fictional album', category: 'Albums', artist: 'Group', price: 10, variants: [{ id: 'blue', label: 'Blue' }] },
  { id: 'card', name: 'Fictional card', category: 'Collectibles', artist: 'Group', price: 7, variants: [{ id: 'red', label: 'Red' }] }]
const entries = [
  { id: 'line-a', orderId: 'po-a', versionId: 'a-v1', lineId: 'a', orderReference: 'DEMO-PO-A', quoteId: 'qa', quoteReference: 'DEMO-Q-A',
    productId: 'album', variantId: 'blue', product: 'Fictional album', variant: 'Blue', units: 5n, ordered: 6n },
  { id: 'line-b', orderId: 'po-b', versionId: 'b-v1', lineId: 'b', orderReference: 'DEMO-PO-B', quoteId: 'qb', quoteReference: 'DEMO-Q-B',
    productId: 'card', variantId: 'red', product: 'Fictional card', variant: 'Red', units: 2n, ordered: 2n },
]
const orders = entries.map((line, index) => ({ id: line.orderId, supplier: { id: 's1' }, events: [{ action: 'approve', versionId: line.versionId }],
  versions: [{ id: line.versionId, lines: [{ id: line.lineId, units: line.ordered, quote: { id: line.quoteId, reference: line.quoteReference,
    productId: line.productId, variantId: line.variantId, currency: 'KRW', unitPrice: index === 0 ? '100' : '50', fx: krw } }] }] }))
const freight = { id: 'freight', category: 'International freight', type: 'Assessed', currency: 'PHP', amount: '1.03', source: 'DEMO-FREIGHT',
  verification: 'Verified in preview', fx: php, php: 103n }
const shipment = { id: 'ship', reference: 'DEMO-SHIP', registeredOn: today, supplierId: 's1', supplierName: 'Fictional supplier', branch: 'Bacolod',
  cancelled: false, tracking: [{ status: 'Dispatched', occurredAt: at }], manifest: entries, expenses: [freight], customs: [] }
const receipt = { id: 'receipt', reference: 'DEMO-RECEIPT', shipmentId: shipment.id, cancelled: false, versions: [{ counts: [
  { allocation: entries[0], physical: 4n, damaged: 1n, incorrect: 0n, missing: 1n }, { allocation: entries[1], physical: 2n, damaged: 0n, incorrect: 0n, missing: 0n },
] }], inspections: [{ lineId: 'line-a', units: 3n, outcome: 'Accepted' }, { lineId: 'line-b', units: 1n, outcome: 'Accepted' },
  { lineId: 'line-b', units: 1n, outcome: 'Rejected' }], postings: [{ lineId: 'line-a', units: 2n, events: [{ status: 'Posted', movement: 'DEMO-POST' }] }], cases: [] }
const source = { orders, products, payables: emptyPayables, receipts: [receipt] }
const inputs = shipmentCosts(shipment, source)
const options = { ...initialOptions, selected: ['freight'] }
const run = (history, command, key, value = inputs, actor = admin) => updateHistory(history, command, actor, { at, key, source: value, expected: history.events.length })
const save = (history = emptyHistory, key = 'version1', value = inputs, settings = options) => run(history, { type: 'save', options: settings,
  reason: 'Fictional cost review', explanations: Object.fromEntries(calculate(value, settings).issues.map(item => [item.key, 'Reviewed fictional evidence'])) }, key, value)
const approve = (history, id = 'version1', key = 'approve', value = inputs, actor = admin) => run(history, { type: 'approve', versionId: id, checks: true,
  reason: 'Verify inputs and allocation' }, key, value, actor)
const chosenShares = result => result.allocations[0].shares.map(item => item.amount)

test('frozen currency provenance supports PHP, USD and whole KRW with half-up at subtotal', () => {
  assert.equal(priced(103n, 'PHP', php).php, 103n)
  assert.equal(priced(1n, 'USD', usd).php, 50n)
  assert.equal(priced(100n, 'KRW', krw).php, 401n)
  assert.equal(priced(300n, 'KRW', krw).php, 1202n)
  assert.equal(priced(100n, 'KRW', usd).php, undefined)
  assert.equal(priced(100n, 'KRW', { ...krw, source: '' }).php, undefined)
  assert.equal(priced(100n, 'KRW').php, undefined)
})

test('local mixed-product allocations conserve cents for all alternate documented bases', () => {
  for (const [method, expected] of [['Equal per unit', [77n, 26n]], ['Product quantity', [74n, 29n]],
    ['Merchandise value', [88n, 15n]], ['Weight', [26n, 77n]], ['Volume', [69n, 34n]], ['Manual PHP amounts', [60n, 43n]]]) {
    const result = calculate(inputs, { ...options, method, measurementEvidence: 'DEMO-MEASURE',
      measures: method === 'Weight' ? { 'line-a': '1', 'line-b': '3' } : { 'line-a': '2', 'line-b': '1' }, manual: { freight: { 'line-a': '0.60', 'line-b': '0.43' } } })
    assert.deepEqual(chosenShares(result), expected, method)
    assert.equal(result.allocations[0].difference, 0n)
    assert.equal(result.total, 1505n)
  }
  assert.deepEqual(distribute(2n, [1n, 1n, 1n]), [{ amount: 1n, residual: 1n }, { amount: 1n, residual: 1n }, { amount: 0n, residual: 0n }])
  assert.deepEqual(calculate(inputs, options).allocations[0].shares.map(item => item.residual), [0n, 1n])
})

test('missing measurements and incorrect manual totals remain blocking without made-up expense shares', () => {
  for (const extra of [{ method: 'Weight', measures: { 'line-a': '4' }, measurementEvidence: 'DEMO-WEIGHT' },
    { method: 'Volume', measures: { 'line-a': '4', 'line-b': '2' } }, { method: 'Manual PHP amounts', manual: { freight: { 'line-a': '0.20', 'line-b': '0.20' } } }]) {
    const result = calculate(inputs, { ...options, ...extra })
    assert.deepEqual(result.allocations, [])
    assert.equal(result.issues.find(row => row.key === 'basis-freight').blocking, true)
  }
})

test('restricts expenses to known FX, valid evidence and unique references', () => {
  const invalid = { ...freight, id: 'unknown-fx', source: 'FX missing', currency: 'KRW', amount: '100', fx: undefined }
  const duplicate = { ...freight, id: 'duplicate', source: ' demo-freight ', amount: '2.03' }
  const provisional = { ...freight, id: 'quote', source: 'DEMO-HANDLING', type: 'Quoted', verification: 'Under review' }
  const pending = shipmentCosts({ ...shipment, expenses: [freight, invalid, duplicate, provisional] }, source)
  const result = calculate(pending, { ...options, selected: pending.expenses.map(item => item.id) })
  assert.deepEqual(result.allocations.map(item => item.expense.id), ['freight', 'quote'])
  assert.deepEqual(result.issues.filter(item => item.blocking).map(item => item.key), ['expense-unknown-fx', 'duplicate-duplicate', 'verification-quote'])
  assert.equal(calculate(pending, { ...options, selected: ['freight', 'freight'] }).issues.find(item => item.key === 'selection').blocking, true)
})

test('keeps physical, damaged, rejected, missing, accepted and posted quantities distinct', () => {
  const accepted = calculate(inputs, options)
  assert.deepEqual(accepted.rows.map(row => [row.ordered, row.dispatched, row.physical, row.units, row.posted, row.damaged, row.rejected, row.missing]),
    [[6n, 5n, 4n, 3n, 2n, 1n, 0n, 1n], [2n, 2n, 2n, 1n, 0n, 0n, 1n, 0n]])
  assert.deepEqual(accepted.rows.map(row => row.unit), [426n, 226n])
  const damaged = calculate(inputs, { ...options, treatment: 'Spread damaged and rejected merchandise' })
  assert.equal(damaged.units, 4n)
  assert.equal(damaged.merchandise, 2003n)
  const posted = calculate(inputs, { ...options, basis: 'Posted units' })
  assert.deepEqual([posted.units, posted.expenses, posted.rows[1].unit], [2n, 103n, undefined])
  assert.deepEqual(posted.rows[0].postingRefs, ['DEMO-POST'])
  const transit = calculate(shipmentCosts(shipment, { ...source, receipts: [] }), options)
  assert.equal(transit.units, 0n)
  assert.ok(transit.issues.some(item => item.key === 'quantity' && item.blocking))
})

test('uses approved invoice evidence once and compares but never capitalizes payment FX and pending credits', () => {
  const newer = fx('KRW', '0.05')
  const invoice = { id: 'invoice', reference: 'DEMO-INVOICE', status: 'Approved', orderId: 'po-a', poVersionId: 'a-v1',
    approval: { evidence: [{ manifestId: 'line-a', receiptId: 'receipt', units: 1n }] }, versions: [{ shipmentIds: ['ship'],
      lines: [{ lineId: 'a', price: 100n }], charges: [], total: { currency: 'KRW', amount: 100n, fx: newer, php: 500n } }] }
  const state = { ...emptyPayables, invoices: [invoice], payments: [{ id: 'paid', reference: 'DEMO-PAY', status: 'Verified' }],
    allocations: [{ id: 'allocation', invoiceId: 'invoice', paymentId: 'paid', money: { currency: 'KRW', amount: 100n, php: 600n, fx: fx('KRW', '0.06') } }],
    credits: [{ id: 'pending', invoiceId: 'invoice', status: 'Pending review', money: { amount: 50n } }] }
  const linked = shipmentCosts(shipment, { ...source, payables: state })
  const result = calculate(linked, options)
  assert.deepEqual([result.rows[0].merchandise, result.rows[0].invoice[0].quoteVariance, linked.settlement[0].variance], [1301n, 99n, 100n])
  assert.equal(result.rows[0].estimate.amount, 200n)
  assert.equal(linked.settlement[0].balance.credit, 0n)
  const posted = calculate(linked, { ...options, basis: 'Posted units' })
  assert.ok(posted.issues.some(item => item.key === 'posting-line-a' && item.blocking))
})

test('rejects ambiguous invoice charges split across shipment references', () => {
  const invoice = { id: 'invoice', reference: 'DEMO-INVOICE', status: 'Approved', orderId: 'po-a', poVersionId: 'a-v1',
    approval: { evidence: [{ manifestId: 'line-a', receiptId: 'receipt', units: 1n }] }, versions: [{ shipmentIds: ['ship', 'another'],
      lines: [{ lineId: 'a', price: 100n }], charges: [{ category: 'shipping', amount: 80n, reference: 'DEMO-SHARED' }],
      total: { currency: 'KRW', amount: 180n, fx: krw, php: 721n } }] }
  const linked = shipmentCosts(shipment, { ...source, payables: { ...emptyPayables, invoices: [invoice] } })
  const draft = calculate(linked, { ...options, selected: ['invoice:0'] })
  assert.deepEqual(draft.allocations, [])
  assert.ok(draft.issues.some(item => item.key === 'expense-invoice:0' && item.blocking))
})

test('preserves historical FX, versions and review records and rejects stale approvals', () => {
  const original = save().history
  const changed = shipmentCosts({ ...shipment, expenses: [{ ...freight, amount: '1.06' }] }, source)
  assert.match(approve(original, 'version1', 'stale', changed).error, /changed/)
  const approved = approve(original).history
  assert.equal(costApproval(approved, 'version1').actorName, admin.name)
  const next = save(approved, 'version2', changed).history
  assert.equal(next.versions[1].revision, 2)
  assert.equal(next.versions[0].calculation.expenses, 103n)
  assert.equal(next.versions[0].calculation.rows[0].estimate.fx.rate, '0.04005')
  assert.equal(next.versions[1].calculation.expenses, 106n)
  assert.equal(activeVersions(next)[0].id, 'version1')
  assert.equal(activeVersions(approve(next, 'version2', 'approval2', changed).history)[0].id, 'version2')
  assert.ok(next.events.some(row => row.action === 'Discrepancy reviewed'))
  assert.match(approve(next).error, /changed/)
})

test('rejects cross-shipment source reuse and disallows unverified Administrator, Staff and Manager approvals', () => {
  const original = save().history
  for (const actor of [{ ...admin, role: 'staff', branch: 'Bacolod' }, { ...admin, role: 'manager', branch: 'Bacolod' }, { ...admin, verified: false }]) {
    assert.match(approve(original, 'version1', 'deny', inputs, actor).error, /Administrator/)
  }
  const first = approve(original).history
  const other = { ...inputs, shipment: { ...shipment, id: 'ship2', reference: 'SECOND' } }
  const draft = save(first, 'version-other', other).history
  assert.match(approve(draft, 'version-other', 'approve-other', other).error, /already allocated/)
})

test('keeps paid fixture revenue, branch simulation, voucher and refund assumptions and transferred quantities distinct', () => {
  const history = approve(save().history).history
  const line = { productId: 'album', variantId: 'blue', name: products[0].name, variant: 'Blue', price: 10, quantity: 2 }
  const bacolod = { id: 'DEMO-SALE', date: today, branch: 'Bacolod', status: 'Shipped', payment: 'Paid', lines: [line] }
  const transfer = { id: 'DEMO-XFER', source: 'Bacolod', destination: 'Silay', dispatched: true,
    receipts: [{ event: { at }, lines: [{ ...line, accepted: 1 }] }] }
  const reservation = { id: 'DEMO-RES', day: today, branch: 'Silay', productId: 'album', variantId: 'blue', units: 1, subtotal: 1000, discount: 100, shipping: 200 }
  const scope = { from: '', through: today, branch: '', product: '', variant: '', artist: '', category: '' }
  const report = profitability([bacolod, { ...bacolod, id: 'DEMO-CANCEL', status: 'Cancelled' }], products, activeVersions(history), [transfer], [reservation], scope)
  assert.deepEqual(report.sales.map(row => row.revenue), [2000n])
  assert.equal(report.reservationRows[0].netMerchandise, 900n)
  assert.deepEqual(report.moved.map(row => [row.units, row.customerTransferCharge]), [[1, 0n]])
  assert.ok(report.projections.every(row => row.branch === 'Bacolod'))
  const projection = report.projections.find(row => row.productId === 'album')
  const adjusted = grossPreview(projection.price, 1n, projection.basis, 100n, 50n, 70n)
  assert.deepEqual([adjusted.net, adjusted.acquisition, adjusted.gross, adjusted.afterOutbound, adjusted.margin], [850n, 426n, 424n, 354n, 4988n])
  assert.equal(grossPreview(100n, 1n, undefined).gross, undefined)
})

test('exports filtered dashboard totals through all existing document formats', () => {
  const result = calculate(inputs, options)
  const report = reportRows([{ source: inputs, result, label: 'Provisional' }], { sales: [], projections: [], moved: [], reservationRows: [] },
    emptyHistory, row => row.line.productId === 'album', 'Fictional filter')
  const csv = exportCosts(report, 'csv').body
  const pdf = Buffer.from(exportCosts(report, 'pdf').body).toString()
  const excel = Buffer.from(exportCosts(report, 'xlsx').body).toString()
  assert.equal(report.find(row => row.measure === 'Known acquisition cost').value, 'PHP 12.79')
  assert.match(csv, /"Known acquisition cost","PHP 12\.79"/)
  assert.match(pdf, /Known acquisition cost \| PHP 12\.79/)
  assert.match(excel, /PHP 12\.79/)
  assert.doesNotMatch(csv, /Fictional card/)
})
