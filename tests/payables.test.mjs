import assert from 'node:assert/strict'
import test from 'node:test'
import { applyPayablesCommand } from '../src/admin/payables/commands.ts'
import { accountRows, buildStatement, invoiceBalance, payableSummary, settlementLabel, unallocated } from '../src/admin/payables/ledger.ts'
import { canManagePayables, defaultPaymentMethods, emptyPayables, invoiceVersion } from '../src/admin/payables/model.ts'
import { reconcileInvoice } from '../src/admin/payables/reconciliation.ts'
import { supplierStatementPdf, statementDocument } from '../src/admin/payables/statement-document.ts'

const today = '2026-12-18'
const at = today + 'T04:00:00.000Z'
const admin = { id: 'admin', role: 'admin', name: 'Fictional Administrator', branch: null, active: true, verified: true }
const supplier = { id: 'supplier', code: 'SUP-1', tradingName: 'Fictional Supplier', legalName: 'Fictional Supplier Trading',
  address: 'Demo Office', contactPerson: 'Demo Contact', email: 'fictional@example.invalid', phone: '' }
const rate = { id: 'usd-1', base: 'USD', target: 'PHP', rate: '50.125', effectiveOn: '2026-12-01', recordedAt: at,
  actor: admin.id, source: 'Fictional source', evidence: 'DEMO-EVID', status: 'Active' }
function setup(currency = 'USD') {
  const amount = currency === 'KRW' ? '100' : '0.10'
  const fx = currency === 'KRW' ? { ...rate, id: 'krw-1', base: 'KRW', rate: '0.04005' } : rate
  const quote = { id: 'q1', reference: 'QT1:2', productId: 'product', variantId: 'variant', productName: 'Fictional album',
    variantName: 'Demo edition', currency, fx, unitPrice: amount, shipping: currency === 'KRW' ? '300' : '0.30', packaging: '', handling: '', other: '' }
  const poLine = { id: 'line', quote, units: 10n }
  const order = { id: 'po1', reference: 'DEMO-PO1', supplier: { ...supplier, name: supplier.tradingName, contact: supplier.contactPerson },
    destination: 'Bacolod', status: 'Approved', versions: [{ id: 'po-v1', currency, lines: [poLine], policy: { rounding: 'half-up' } }],
    events: [{ action: 'approve', versionId: 'po-v1' }] }
  const allocation = { id: 'manifest-line', orderId: order.id, versionId: 'po-v1', lineId: poLine.id, units: 8n }
  const shipment = { id: 'shipment', supplierId: supplier.id, branch: 'Bacolod', cancelled: false, manifest: [allocation],
    tracking: [{ status: 'Dispatched', occurredAt: at }] }
  const receipt = { id: 'receipt', shipmentId: shipment.id, supplierId: supplier.id, branch: 'Bacolod', cancelled: false,
    versions: [{ counts: [{ allocation, physical: 8n, incorrect: 1n, damaged: 0n }] }],
    inspections: [{ lineId: allocation.id, outcome: 'Accepted', units: 7n }], postings: [],
    cases: [{ caseId: 'case', reference: 'CASE-1', line: allocation, status: 'Reported' }] }
  const context = { actor: admin, methods: defaultPaymentMethods, rates: [fx, { ...rate, id: 'usd-new', rate: '52.50' }],
    orders: [order], suppliers: [supplier], receipts: [receipt], shipments: [shipment], today, at }
  const input = { supplierReference: 'VENDOR-01', invoiceDay: today, dueDay: '2026-12-22', currency, rateId: currency === 'PHP' ? '' : fx.id,
    terms: 'Fictional terms', notes: 'Fictional invoice', shipmentIds: ['shipment'], receiptIds: ['receipt'],
    lines: [{ lineId: 'line', units: '4', price: amount }], charges: [] }
  return { order, context, input }
}
const fixture = setup()
const run = (state, action, overrides = {}, source = fixture) => applyPayablesCommand(state, { ...action, expected: state.audit.length },
  { ...source.context, key: 'record-' + (state.audit.length + 1), ...overrides })
const add = (state = emptyPayables, input = {}, action = {}, overrides = {}, source = fixture) => run(state,
  { type: 'invoice', orderId: 'po1', versionId: 'po-v1', reference: 'DEMO-I1', input: { ...source.input, ...input }, ...action }, overrides, source)
const approve = (state, id = state.invoices.at(-1).id, source = fixture) => {
  const reviewed = run(state, { type: 'review', invoiceId: id, reason: 'Review evidence' }, {}, source).state
  return run(reviewed, { type: 'approve-invoice', invoiceId: id, reason: 'Confirmed fictional liability' }, {}, source)
}
const invoiceState = () => approve(add().state).state
const payment = (state, extra = {}, source = fixture) => run(state, { type: 'payment', reference: 'DEMO-P1',
  invoiceId: state.invoices[0].id, transaction: 'TX-01', date: today, currency: source.input.currency, rateId: source.input.rateId,
  amount: '0.15', method: 'Bank transfer', notes: 'Fictional payment', ...extra }, {}, source)
const verify = (state, id = state.payments.at(-1).id, source = fixture) => run(state,
  { type: 'verify-payment', paymentId: id, approve: true, reason: 'Fictional verification' }, {}, source)
const allocate = (state, amount = '0.15', invoiceId = state.invoices[0].id, paymentId = state.payments[0].id, source = fixture) =>
  run(state, { type: 'allocate', invoiceId, paymentId, amount, reason: 'Explicit invoice allocation' }, {}, source)
const credit = (state, extra = {}) => run(state, { type: 'credit', invoiceId: state.invoices[0].id, reference: 'CR-01',
  caseId: 'case', amount: '0.05', document: 'DEMO-CREDIT', reason: 'Fictional approved price adjustment review', category: 'Incorrect merchandise', ...extra })
const authorize = (state, approve = true) => run(state, { type: 'review-credit', creditId: state.credits.at(-1).id, approve, reason: 'Reviewed proposal' })

test('registers an invoice draft against the precise approved PO and separates proposed totals from obligations', () => {
  const state = add().state
  const invoice = state.invoices[0]
  assert.equal(invoice.poVersionId, 'po-v1')
  assert.equal(invoiceVersion(invoice).total.amount, 40n)
  assert.equal(invoiceBalance(state, invoice).outstanding, 0n)
  assert.match(add(emptyPayables, {}, { versionId: 'stale' }).error, /exact current/)
  assert.match(add(emptyPayables, { receiptIds: ['unrelated'] }).error, /receiving references/)
  assert.match(add(emptyPayables, { receiptIds: ['receipt'], shipmentIds: [] }).error, /including the shipment/)
})

test('normalizes invoice references, rejects duplicate vendor references and retains prior invoice revisions', () => {
  const a = add().state
  assert.match(add(a, { supplierReference: 'VENDOR-02' }, { reference: ' demo-i1 ' }).error, /unique invoice/)
  assert.match(add(a, { supplierReference: ' vendor-01 ' }, { reference: 'DEMO-I2' }).error, /unique supplier invoice/)
  const updated = run(a, { type: 'revise', invoiceId: a.invoices[0].id, input: { ...fixture.input, supplierReference: 'VENDOR-03', notes: 'Corrected' },
    reason: 'Fictional reference correction' }).state
  assert.deepEqual(updated.invoices[0].versions.map(item => item.supplierReference), ['VENDOR-01', 'VENDOR-03'])
  assert.match(add(updated, { supplierReference: 'VENDOR-01' }, { reference: 'DEMO-I2' }).error, /unique supplier invoice/)
  assert.equal(updated.audit.at(-1).action, 'Invoice modification')
})

test('reconciles approved order, shipment, accepted receipt and invoice quantities, exact prices and documented charges', () => {
  const a = add().state
  const review = reconcileInvoice(a, fixture.context, a.invoices[0])
  const row = review.rows[0]
  assert.deepEqual([row.ordered, row.shipped, row.received, row.accepted, row.invoiced], [10n, 8n, 8n, 7n, 4n])
  assert.equal(row.quote, 'QT1:2')
  for (const [input, problem] of [
    [{ lines: [{ lineId: 'line', units: '9', price: '0.10' }] }, /exceeds linked/],
    [{ lines: [{ lineId: 'line', units: '4', price: '0.11' }] }, /Unit price differs/],
    [{ shipmentIds: [], receiptIds: [] }, /Missing receiving/],
    [{ currency: 'PHP', rateId: '' }, /currency differs/],
    [{ charges: [{ category: 'handling', amount: '1', reference: 'OTHER1', description: 'Unauthorized' }] }, /Unapproved additional/],
  ]) {
    const state = add(emptyPayables, input).state
    const problems = reconcileInvoice(state, fixture.context, state.invoices[0]).issues.join(' ')
    assert.match(problems, problem)
    assert.ok(approve(state).error)
  }
  assert.match(add(emptyPayables, { lines: [fixture.input.lines[0], fixture.input.lines[0]] }).error, /Duplicate invoice lines/)
  const charged = add(emptyPayables, { charges: [{ category: 'shipping', amount: '0.30', reference: 'SHIP1', description: 'Quoted shipping' }] }).state
  assert.equal(invoiceBalance(approve(charged).state, charged.invoices[0]).approved, 0n)
  assert.equal(invoiceBalance(approve(charged).state, approve(charged).state.invoices[0]).approved, 70n)
})

test('reserves approved receipt evidence once and prevents cumulative over-invoicing', () => {
  const a = invoiceState()
  assert.equal(a.invoices[0].approval.evidence[0].units, 4n)
  const extra = { reference: 'DEMO-I2' }
  const second = add(a, { supplierReference: 'VENDOR-02' }, extra).state
  assert.match(approve(second).error, /unused accepted evidence/)
  const partial = add(a, { supplierReference: 'VENDOR-02', lines: [{ lineId: 'line', units: '3', price: '0.10' }] }, extra).state
  const approved = approve(partial).state
  assert.equal(approved.invoices[1].approval.evidence[0].units, 3n)
  assert.equal(approved.invoices[0].approval.rows[0].available, 7n)
  assert.match(run(approved, { type: 'revise', invoiceId: approved.invoices[0].id, input: fixture.input, reason: 'Too late' }).error, /unapproved/)
})

test('separates payment verification from allocation and settles multiple payments exactly', () => {
  const a = invoiceState()
  const recorded = payment(a).state
  assert.equal(invoiceBalance(recorded, recorded.invoices[0]).outstanding, 40n)
  assert.match(allocate(recorded).error, /verified payment/)
  const verified = verify(recorded).state
  assert.equal(unallocated(verified, verified.payments[0]), 15n)
  const partial = allocate(verified).state
  assert.equal(invoiceBalance(partial, partial.invoices[0]).outstanding, 25n)
  assert.equal(settlementLabel(partial, partial.invoices[0]), 'Partially paid')
  const second = payment(partial, { reference: 'DEMO-P2', transaction: 'TX-02', amount: '0.25' }).state
  const full = allocate(verify(second).state, '0.25', a.invoices[0].id, second.payments[1].id).state
  assert.equal(invoiceBalance(full, full.invoices[0]).outstanding, 0n)
  assert.equal(settlementLabel(full, full.invoices[0]), 'Fully paid')
  assert.match(payment(full).error, /outstanding/)
})

test('allocates one payment explicitly to multiple invoices and rejects replay, excess and duplicate allocations', () => {
  let a = invoiceState()
  a = approve(add(a, { supplierReference: 'VENDOR-02', lines: [{ lineId: 'line', units: '3', price: '0.10' }] },
    { reference: 'DEMO-I2' }).state).state
  assert.match(payment(a, { amount: '0.71' }).error, /eligible outstanding/)
  let b = payment(a, { amount: '0.65' }).state
  assert.match(payment(b, { reference: 'DEMO-P2', amount: '0.01' }).error, /already been recorded/)
  b = verify(b).state
  assert.match(allocate(b, '0.41').error, /fit both/)
  b = allocate(b, '0.40').state
  assert.match(allocate(b, '0.01').error, /active allocation/)
  b = allocate(b, '0.25', b.invoices[1].id).state
  assert.deepEqual(b.invoices.map(item => invoiceBalance(b, item).outstanding), [0n, 5n])
  assert.equal(unallocated(b, b.payments[0]), 0n)
  assert.match(run(b, { type: 'allocate', invoiceId: b.invoices[1].id, paymentId: b.payments[0].id, amount: '0.01',
    reason: 'Replay' }, { key: b.audit.at(-1).id }).error, /already recorded/)
})

test('preserves original currency and historical FX, including exact USD, KRW and PHP comparisons', () => {
  const a = invoiceState()
  const b = payment(a, { amount: '0.10' }).state
  const c = verify(b).state
  const changed = { ...fixture, context: { ...fixture.context, rates: [{ ...rate, rate: '70' }] } }
  const applied = allocate(c, '0.10', a.invoices[0].id, b.payments[0].id, changed).state
  assert.equal(applied.payments[0].money.fx.rate, '50.125')
  assert.equal(applied.allocations[0].money.php, 501n)
  assert.equal(invoiceVersion(a.invoices[0]).total.php, 2005n)
  assert.match(payment(a, { currency: 'PHP', rateId: '' }).error, /its currency/)
  assert.match(add(emptyPayables, { rateId: '' }).error, /FX snapshot/)
  const krw = setup('KRW')
  const original = approve(add(emptyPayables, {}, {}, {}, krw).state, undefined, krw).state
  const won = payment(original, { amount: '100' }, krw).state
  assert.equal(won.payments[0].money.php, 401n)
  const php = setup('PHP')
  const pesos = approve(add(emptyPayables, {}, {}, {}, php).state, undefined, php).state
  assert.equal(invoiceVersion(pesos.invoices[0]).total.php, 40n)
})

test('excludes proposed credits until approval and keeps exact, bounded balances after credit review', () => {
  const a = invoiceState()
  assert.match(credit(a, { caseId: 'other' }).error, /exact approved PO/)
  const proposed = credit(a).state
  assert.equal(invoiceBalance(proposed, proposed.invoices[0]).outstanding, 40n)
  assert.match(credit(proposed).error, /unique credit/)
  const approved = authorize(proposed).state
  assert.equal(invoiceBalance(approved, approved.invoices[0]).outstanding, 35n)
  assert.match(authorize(approved).error, /pending/)
  const oversized = credit(a, { amount: '0.41' }).state
  assert.match(authorize(oversized).error, /exceed/)
  assert.equal(invoiceBalance(authorize(oversized, false).state, a.invoices[0]).outstanding, 40n)
})

test('retains auditable compensating entries without rewriting earlier payments or reducing supplier cash', () => {
  const a = invoiceState()
  const verified = verify(payment(a).state).state
  const posted = allocate(verified).state
  const reverse = { type: 'reverse', target: 'allocation', targetId: posted.allocations[0].id, reason: 'Correct fictional application', evidence: 'ADJ-01' }
  const corrected = run(posted, reverse).state
  assert.equal(corrected.allocations.length, 1)
  assert.equal(corrected.payments[0].status, 'Verified')
  assert.equal(unallocated(corrected, corrected.payments[0]), 15n)
  assert.equal(invoiceBalance(corrected, corrected.invoices[0]).outstanding, 40n)
  assert.match(run(corrected, reverse).error, /unreversed/)
  assert.ok(accountRows(corrected, supplier.id).some(item => item.kind === 'Allocation reversal' && item.delta === 15n))
})

test('projects supplier account history, separate reporting currencies and complete frozen printable statements', () => {
  const a = invoiceState()
  const b = allocate(verify(payment(a).state).state).state
  const c = authorize(credit(b).state).state
  const summary = payableSummary(c, c.invoices, '2026-12-24', '2027-01-07').find(item => item.currency === 'USD')
  assert.deepEqual([summary.approved, summary.paid, summary.credits, summary.outstanding, summary.overdue], [40n, 15n, 5n, 20n, 1])
  const statement = run(c, { type: 'statement', supplierId: supplier.id, from: today, through: today }).state.statements[0]
  assert.equal(statement.outstanding[0].amount, 20n)
  const nextDay = buildStatement(c, c.invoices[0].supplier, '2026-12-19', '2026-12-19', { id: 'later', at, actor: admin.id, actorName: admin.name })
  assert.equal(nextDay.balances.find(item => item.currency === 'USD').opening, 20n)
  const document = statementDocument(statement)
  assert.ok(document.rows.some(row => row.includes('Approval') || row.includes('Approved obligation')))
  const pdf = new TextDecoder().decode(supplierStatementPdf(statement))
  assert.match(pdf, /^%PDF-1\.4/)
  for (const label of ['DEMO-I1', 'DEMO-P1', 'CR-01', 'USD 0.20']) assert.ok(pdf.includes(label))
  assert.equal(c.audit.some(item => item.action === 'Statement generation'), false)
})

test('enforces Administrator-only supplier finance commands and stale decision guards', () => {
  for (const role of ['staff', 'manager', 'guest', 'customer']) {
    const actor = { ...admin, role, branch: 'Bacolod' }
    assert.equal(canManagePayables(actor), false)
    assert.match(add(emptyPayables, {}, {}, { actor }).error, /Administrator/)
  }
  assert.match(add(emptyPayables, {}, {}, { actor: { ...admin, verified: false } }).error, /Administrator/)
  const a = add().state
  assert.match(applyPayablesCommand(a, { type: 'review', invoiceId: a.invoices[0].id, reason: 'Stale', expected: 0 },
    { ...fixture.context, key: 'fresh-key' }).error, /stale/)
})
