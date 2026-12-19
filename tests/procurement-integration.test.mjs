import assert from 'node:assert/strict'
import test from 'node:test'
import { applySupplierCommand } from '../src/admin/suppliers/operations.ts'
import { applyProcurement, blankComparison, compareQuotes, emptyProcurement } from '../src/admin/suppliers/quotation.ts'
import { applyPoCommand, currentVersion, previewPoPolicy } from '../src/admin/purchase-orders/model.ts'
import { poTotals } from '../src/admin/purchase-orders/money.ts'
import { applyShipmentCommand } from '../src/admin/shipments/commands.ts'
import { lineBalance } from '../src/admin/shipments/manifest.ts'
import { applyReceivingCommand } from '../src/admin/receiving/commands.ts'
import { criteriaNames, currentCounts, lineClassification, postedInventory, receivingBalance } from '../src/admin/receiving/model.ts'
import { receivingReport } from '../src/admin/receiving/report.ts'
import { applyPayablesCommand } from '../src/admin/payables/commands.ts'
import { invoiceBalance, settlementLabel, unallocated } from '../src/admin/payables/ledger.ts'
import { defaultPaymentMethods, emptyPayables, invoiceVersion } from '../src/admin/payables/model.ts'
import { analyze, defaultFilters } from '../src/admin/supplier-performance/analytics.ts'
import { initialWeights, recordEvaluation, scoreMeasures } from '../src/admin/supplier-performance/evaluations.ts'
import { reportRows } from '../src/admin/supplier-performance/report.ts'

const today = '2026-12-18'
const at = today + 'T04:00:00.000Z'
const manila = today + 'T12:00'
const admin = { id: 'admin', name: 'Fictional Administrator', role: 'admin', branch: null, active: true, verified: true }
const staff = { ...admin, id: 'staff', name: 'Fictional Bacolod Staff', role: 'staff', branch: 'Bacolod' }
const manager = { ...staff, id: 'manager', name: 'Fictional Silay Manager', role: 'manager', branch: 'Silay' }
const catalog = [{ id: 'album', name: 'Fictional album', category: 'Albums', artist: 'Fictional group', variants: [{ id: 'blue', label: 'Blue' }, { id: 'red', label: 'Red' }] }]
const profile = { code: 'H15-SUP', legalName: 'Fictional Procurement Studio', tradingName: '', country: 'KR', type: 'Importer', currency: 'USD',
  contactPerson: '', email: '', phone: '', address: '', website: '', paymentMethods: '', paymentTerms: '', leadDays: '', minimum: '', notes: '', artists: '', categories: '', editions: '' }
const marks = Object.fromEntries(Object.keys(criteriaNames).map(key => [key, 'Pass']))
const money = { USD: { price: '0.02', part: '0.01', rate: '50.125', php: 100n, amount: 2n },
  PHP: { price: '0.02', part: '0.01', rate: '', php: 2n, amount: 2n },
  KRW: { price: '100', part: '50', rate: '0.04005', php: 401n, amount: 100n } }

function fixture(currency = 'USD') {
  const { price, rate, part, php, amount } = money[currency]
  const state = { suppliers: [], procurement: emptyProcurement, orders: [], shipments: [], receipts: [], payables: emptyPayables }
  let sequence = 0
  const context = (actor = admin) => ({ ...state, at, today, key: 'h15-' + ++sequence, actor, catalog, products: catalog, rates: state.procurement.rates,
    eligibleReviewers: [admin.id, staff.id, manager.id], responsibleIds: [admin.id, staff.id, manager.id], policy: previewPoPolicy, methods: defaultPaymentMethods })
  const run = (store, fn, property, command, actor, reject) => {
    const before = structuredClone(state[store])
    const result = fn(state[store], command, context(actor))
    if (reject) {
      assert.match(result.error ?? result.message ?? '', reject)
      assert.deepEqual(state[store], before)
      return
    }
    assert.ok(property in result, result.error ?? result.message)
    state[store] = result[property]
    return result
  }
  const supplier = (command, reject) => run('suppliers', applySupplierCommand, 'records', command, admin, reject)
  const procurement = (command, reject) => run('procurement', applyProcurement, 'state', command, admin, reject)
  const po = (command, actor, reject) => run('orders', applyPoCommand, 'orders', command, actor, reject)
  const shipping = (command, actor, reject) => run('shipments', applyShipmentCommand, 'shipments', command, actor, reject)
  const receiving = (command, actor, reject) => run('receipts', applyReceivingCommand, 'receipts', command, actor, reject)
  const payable = (command, actor, reject) => run('payables', applyPayablesCommand, 'state', { ...command, expected: state.payables.audit.length }, actor, reject)
  const find = (store, id) => state[store].find(item => item.id === id)
  const changePo = (id, type, actor, reject) => po({ id, type, expectedEvents: find('orders', id).events.length, reason: 'Fictional PO decision' }, actor, reject)
  const getShipment = id => find('shipments', id)
  const changeShipment = (id, command, actor) => shipping({ ...command, id, expected: getShipment(id).changes.length }, actor)
  const track = (id, status, actor) => changeShipment(id, { type: 'track', status, time: manila, location: 'Fictional terminal', description: status, support: 'H15-TRACK', notes: '' }, actor)
  const getReceipt = id => find('receipts', id)
  const changeReceipt = (id, command, actor, reject) => receiving({ ...command, id, expected: getReceipt(id).audit.length }, actor, reject)
  const recordRate = value => {
    procurement({ type: 'rate', fields: { base: currency, rate: value, effectiveOn: today, source: 'Fictional recorded source', evidence: 'H15-FX' } })
    return state.procurement.rates.at(-1).id
  }
  const createSupplier = () => supplier({ type: 'create', fields: { ...profile, currency } }).id
  const qualifySupplier = id => {
    supplier({ type: 'profile', id, fields: { ...profile, currency, tradingName: 'Fictional Studio' } })
    const primary = { name: 'Fictional Contact', position: 'Orders', email: 'contact@example.invalid', phone: '', method: 'Email', status: 'Active', primary: true }
    supplier({ type: 'contact', id, fields: primary })
    supplier({ type: 'contact', id, fields: { ...primary, name: 'Other Contact', email: 'other@example.invalid' } }, /primary/i)
    supplier({ type: 'contact', id, fields: { ...primary, primary: false, name: 'Other Contact', email: 'other@example.invalid' } })
    supplier({ type: 'document', id, fields: { type: 'Business registration', reference: 'H15-DOC', description: 'Fictional metadata', issuedOn: today, expiresOn: '' } })
    supplier({ type: 'status', id, status: 'Active', reason: 'Fictional approval' })
    for (const variantId of ['blue', 'red']) supplier({ type: 'offer', id, fields: { productId: 'album', variantId, code: 'H15-' + variantId,
      description: 'Fictional ' + variantId, currency, unitPrice: price, minimum: '1', leadDays: '', quotedOn: today, status: 'Active' } })
  }
  const addQuote = (supplierId, variant, rateId, priorId) => {
    const relationshipId = find('suppliers', supplierId).offers.find(item => item.variantId === variant).id
    procurement({ type: 'quote', priorId, fields: { reference: 'H15-Q-' + variant, supplierId, relationshipId, unitPrice: price, currency, rateId,
      minimum: '1', available: '12', leadDays: '', terms: 'Fictional terms', quotedOn: today, validFrom: today, validUntil: '2026-12-20', shippingInfo: '',
      shipping: '', packaging: '', handling: '0', other: '', otherInfo: '', documentReference: '', supplierNotes: '', evaluationNotes: '', status: 'Active' } })
    return state.procurement.quotes.at(-1)
  }
  const createPo = (supplierId, number, lines, actor = staff, reject) => po({ type: 'create', input: { reference: 'H15-PO-' + number, supplierId,
    destination: 'Bacolod', requestedOn: '2026-12-20', notes: '', internalNotes: 'Private fictional PO note', supportReference: 'H15-COMMERCIAL', lines } }, actor, reject)?.id
  const approvePo = id => { changePo(id, 'submit', staff); changePo(id, 'approve', admin) }
  const shipmentLine = (id, units) => {
    const version = currentVersion(find('orders', id))
    return { orderId: id, versionId: version.id, lineId: version.lines[0].id, units, packageReference: 'H15-BOX' }
  }
  const register = (supplierId, number, lines, reject) => shipping({ type: 'register', input: { reference: 'H15-SHIP-' + number, supplierId,
    branch: 'Bacolod', estimated: today, lines, registration: { supplierReference: 'H15-EXT', originCountry: 'KR', originLocation: 'Fictional origin',
      destinationLocation: 'Fictional PH terminal', method: 'Air freight', provider: '', tracking: '', billOfLading: '', airwayBill: '', container: '',
      estimatedTransit: '', commercialReference: 'H15-COMMERCIAL', notes: '', responsible: staff.id } } }, admin, reject)?.id
  const arrive = id => {
    track(id, 'Dispatched', admin)
    track(id, 'Arrived in Philippines', admin)
    changeShipment(id, { type: 'document', fields: { type: 'Commercial invoice', reference: 'H15-IMPORT', issuer: 'Fictional issuer', issueDay: today,
      expires: '', verification: 'Under review', notes: '', orderId: '' } }, admin)
    changeShipment(id, { type: 'customs', fields: { arrivalNotice: 'H15-ARRIVAL', documentation: 'Confirmed in preview', assessmentStatus: 'Referenced',
      additionalInformation: '', assessmentReference: 'H15-ASSESSMENT', paymentReference: '', clearanceReference: 'H15-CLEAR', releaseReference: 'H15-RELEASE', requirements: '' } }, admin)
    track(id, 'Customs Processing', admin)
    track(id, 'Customs Cleared', admin)
    changeShipment(id, { type: 'domestic', fields: { provider: 'Fictional carrier', tracking: 'H15-DOM', estimated: today, contact: 'Fictional receiver', notes: '' } }, staff)
    track(id, 'In Domestic Transit', admin)
    track(id, 'Arrived at Destination Branch', staff)
    track(id, 'Ready for Receiving', staff)
  }
  const count = (lineId, physical, extra = {}) => ({ lineId, physical, damaged: '', incorrect: '', missing: '', evidence: 'H15-COUNT', notes: 'Fictional count', ...extra })
  const receive = (shipmentId, number, counts, reject) => receiving({ type: 'register', reference: 'H15-RECEIPT-' + number, shipmentId, receivedAt: manila,
    deliveryReference: 'H15-DELIVERY', manifestReference: 'H15-MANIFEST', notes: '', counts }, staff, reject)?.id
  const inspect = (id, lineId, outcome) => changeReceipt(id, { type: 'inspect', lineId, units: '1', outcome, criteria: marks,
    notes: 'Fictional inspection', evidence: 'H15-INSPECT', proposedResolution: '' }, staff)
  const addInvoice = (orderId, shipmentId, receiptId, number, rateId, overrides = {}, reject) => {
    const version = currentVersion(find('orders', orderId))
    return payable({ type: 'invoice', reference: 'H15-INV-' + number, orderId, versionId: version.id, input: { supplierReference: 'H15-VENDOR-' + number,
      invoiceDay: today, dueDay: '2026-12-20', terms: '', notes: '', currency, rateId, shipmentIds: [shipmentId], receiptIds: [receiptId],
      lines: [{ lineId: version.lines[0].id, units: '1', price }], charges: [], ...overrides } }, admin, reject)?.id
  }
  const decide = (invoiceId, type, actor, reject) => payable({ type, invoiceId, reason: 'Fictional invoice decision' }, actor, reject)
  const payment = (invoiceId, number, rateId, paid = part, reject) => payable({ type: 'payment', reference: 'H15-PAY-' + number,
    invoiceId, transaction: 'H15-TXN-' + number, date: today, currency, rateId, amount: paid, method: 'Bank transfer', notes: '' }, admin, reject)?.id
  const verify = (paymentId, actor, reject) => payable({ type: 'verify-payment', paymentId, approve: true, reason: 'Fictional verification' }, actor, reject)
  const allocate = (paymentId, invoiceId, paid = part, reject) => payable({ type: 'allocate', paymentId, invoiceId, amount: paid, reason: 'Explicit allocation' }, admin, reject)?.id
  const invoice = id => state.payables.invoices.find(item => item.id === id)
  const balance = id => invoiceBalance(state.payables, invoice(id))
  const analyzeCurrent = () => analyze({ ...state, today, products: catalog }, defaultFilters(today))
  return { state, context, price, rate, part, php, amount, supplier, procurement, createSupplier, qualifySupplier, recordRate, addQuote, createPo,
    approvePo, changePo, find, shipmentLine, register, changeShipment, getShipment, arrive, getReceipt, changeReceipt, count, receive, inspect,
    addInvoice, decide, payment, verify, allocate, invoice, balance, payable, analyzeCurrent }
}

test('Phase 15H scenarios A–M use one continuous fictional supplier and its command-produced records', async t => {
  const f = fixture()
  let supplier, quote, rate, po1, po2, shipment, second, blue, other, receipt1, receipt2, receipt3, invoice, payment2
  const audit = () => f.state.payables.audit.map(row => row.action)
  await t.test('A · create, edit and qualify a supplier, record quotes, then approve its two-line PO', () => {
    supplier = f.createSupplier()
    f.qualifySupplier(supplier)
    rate = f.recordRate(f.rate)
    const original = f.addQuote(supplier, 'blue', rate)
    quote = f.addQuote(supplier, 'blue', rate, original.id)
    const red = f.addQuote(supplier, 'red', rate)
    po1 = f.createPo(supplier, '01', [{ quoteId: quote.id, units: '6' }, { quoteId: red.id, units: '2' }])
    f.changePo(po1, 'submit', staff)
    f.changePo(po1, 'approve', staff, /unavailable/i)
    f.changePo(po1, 'approve', { ...manager, branch: 'Bacolod' }, /unavailable/i)
    f.changePo(po1, 'approve', admin)
    f.changePo(po1, 'approve', admin, /unavailable/i)
    const selected = f.find('orders', po1)
    const version = currentVersion(selected)
    assert.deepEqual(version.lines.map(row => [row.quote.variantId, row.units]), [['blue', 6n], ['red', 2n]])
    assert.equal(poTotals(version).merchandise, 16n)
    assert.deepEqual(selected.events.map(row => row.action), ['create', 'submit', 'approve'])
    assert.equal(f.find('suppliers', supplier).contacts.filter(row => row.primary).length, 1)
    assert.equal(original.fx.id, quote.fx.id)
    assert.equal(compareQuotes(f.state.procurement, f.context(), { ...blankComparison(today), productId: 'album', variantId: 'blue' })[0].unit, 100n)
  })
  await t.test('B · consolidate two approved Bacolod POs under one shipment and commercial reference', () => {
    po2 = f.createPo(supplier, '02', [{ quoteId: quote.id, units: '2' }])
    f.register(supplier, '01', [f.shipmentLine(po1, '3'), f.shipmentLine(po2, '1')], /approved orders/i)
    f.approvePo(po2)
    shipment = f.register(supplier, '01', [f.shipmentLine(po1, '3'), f.shipmentLine(po2, '1')])
    blue = f.getShipment(shipment).manifest[0]
    other = f.getShipment(shipment).manifest[1]
    assert.deepEqual([blue.orderId, blue.versionId, blue.quoteId, blue.variantId, blue.units], [po1, currentVersion(f.find('orders', po1)).id, quote.id, 'blue', 3n])
    assert.deepEqual([other.orderId, other.units], [po2, 1n])
  })
  await t.test('C · partial allocation plus second prepared shipment exhaust PO1 blue capacity', () => {
    second = f.register(supplier, '02', [f.shipmentLine(po1, '3')])
    assert.deepEqual(lineBalance(f.state.shipments, po1, blue.lineId, 6n), { allocated: 6n, shipped: 0n, unshipped: 6n, available: 0n })
    f.register(supplier, '03', [f.shipmentLine(po1, '1')], /unallocated balance/i)
    assert.equal(f.getShipment(second).stage, 'Shipment Prepared')
  })
  await t.test('D · verify arrival, customs and domestic handoff then record two receipt batches', () => {
    f.receive(shipment, '01', [f.count(blue.id, '1')], /receiving/i)
    f.changeShipment(shipment, { type: 'estimate', day: '2026-12-19', reason: 'Fictional revised estimate' }, admin)
    f.changeShipment(shipment, { type: 'expense', fields: { category: 'International freight', type: 'Quoted', currency: 'USD', amount: '0.13',
      source: 'Fictional freight quote', rateId: rate, verification: 'Unconfirmed' } }, admin)
    f.arrive(shipment)
    assert.deepEqual(postedInventory(f.state.receipts), [])
    receipt1 = f.receive(shipment, '01', [f.count(blue.id, '1')])
    receipt2 = f.receive(shipment, '02', [f.count(blue.id, '1', { damaged: '1', missing: '1' }), f.count(other.id, '1')])
    assert.deepEqual(lineBalance(f.state.shipments, po1, blue.lineId, 6n), { allocated: 6n, shipped: 3n, unshipped: 3n, available: 0n })
    assert.deepEqual(receivingBalance(f.state.receipts, shipment, blue), { received: 2n, remaining: 1n, missing: 1n, unreported: 0n })
    assert.deepEqual(postedInventory(f.state.receipts), [])
    assert.equal(f.getShipment(shipment).customs.at(-1).assessmentReference, 'H15-ASSESSMENT')
  })
  await t.test('E · accept one unit, retain one damaged and quarantine another, and post only the accepted unit', () => {
    f.inspect(receipt1, blue.id, 'Accepted')
    f.inspect(receipt2, other.id, 'Quarantined')
    f.changeReceipt(receipt2, { type: 'submit', lineId: blue.id, units: '1', reason: 'Attempt damaged item posting' }, staff, /accepted/i)
    f.changeReceipt(receipt1, { type: 'submit', lineId: blue.id, units: '1', reason: 'Fictional posting request' }, staff)
    const requestId = f.getReceipt(receipt1).postings[0].id
    f.changeReceipt(receipt1, { type: 'approve', requestId, reason: 'Unauthorized attempt' }, staff, /Administrator/)
    f.changeReceipt(receipt1, { type: 'approve', requestId, reason: 'Fictional Administrator decision' }, admin)
    assert.deepEqual(postedInventory(f.state.receipts), [])
    f.changeReceipt(receipt1, { type: 'post', requestId, reason: 'Fictional posting' }, admin)
    assert.deepEqual(postedInventory(f.state.receipts).map(row => [row.branch, row.units]), [['Bacolod', 1n]])
    assert.equal(lineClassification(f.getReceipt(receipt2), currentCounts(f.getReceipt(receipt2))[0]).damaged, 1n)
    assert.equal(lineClassification(f.getReceipt(receipt2), currentCounts(f.getReceipt(receipt2))[1]).quarantined, 1n)
    assert.match(receivingReport(f.getReceipt(receipt1)).approval.at(-1).at(-1), /DEMO-IN-/)
  })
  await t.test('F · preserve a missing unit and its unresolved receiving discrepancy', () => {
    f.changeReceipt(receipt2, { type: 'discrepancy', lineId: blue.id, reference: 'H15-SHORT', category: 'Missing quantities', actual: '2', units: '1',
      description: 'One fictional unit missing', evidence: 'H15-SHORT-EVIDENCE', reviewer: admin.id }, staff)
    assert.equal(f.getReceipt(receipt2).cases[0].status, 'Reported')
    const { quality, missing, discrepancies } = f.analyzeCurrent()
    assert.deepEqual([quality.physical, quality.accepted, quality.damaged, quality.quarantined, quality.completed, missing, discrepancies.open], [3n, 1n, 1n, 1n, 1n, 1n, 1])
  })
  await t.test('G · approve an exact invoice only against the original accepted unit and PO version', () => {
    invoice = f.addInvoice(po1, shipment, receipt1, '01', rate)
    assert.equal(f.balance(invoice).approved, 0n)
    f.decide(invoice, 'review', admin)
    f.decide(invoice, 'approve-invoice', admin)
    assert.deepEqual(f.invoice(invoice).approval.evidence.map(row => [row.receiptId, row.manifestId, row.units]), [[receipt1, blue.id, 1n]])
    assert.deepEqual([f.invoice(invoice).poVersionId, invoiceVersion(f.invoice(invoice)).total.php, f.balance(invoice).outstanding], [blue.versionId, 100n, 2n])
  })
  await t.test('H · settle the USD invoice only after two verified explicit partial allocations', () => {
    const first = f.payment(invoice, '01', rate)
    f.verify(first, admin)
    assert.equal(f.balance(invoice).outstanding, 2n)
    f.allocate(first, invoice)
    assert.equal(f.balance(invoice).outstanding, 1n)
    f.payment(invoice, '01', rate, f.part, /already/i)
    payment2 = f.payment(invoice, '02', rate)
    f.verify(payment2, admin)
    f.allocate(payment2, invoice)
    assert.deepEqual(f.balance(invoice), { approved: 2n, paid: 2n, credit: 0n, outstanding: 0n })
    assert.equal(settlementLabel(f.state.payables, f.invoice(invoice)), 'Fully paid')
  })
  await t.test('I · reverse one allocation, approve a noncash credit, and reconcile a zero closing statement', () => {
    const allocation = f.state.payables.allocations.find(item => item.paymentId === payment2)
    f.payable({ type: 'reverse', target: 'allocation', targetId: allocation.id, reason: 'Fictional correction', evidence: 'H15-REV' }, admin)
    assert.equal(unallocated(f.state.payables, f.state.payables.payments.find(item => item.id === payment2)), 1n)
    // The unapplied verified cent still needs an eligible obligation. Add valid accepted receipt evidence via the same shipment.
    receipt3 = f.receive(shipment, '03', [f.count(blue.id, '1')])
    f.inspect(receipt3, blue.id, 'Accepted')
    const secondInvoice = f.addInvoice(po1, shipment, receipt3, '02', rate)
    f.decide(secondInvoice, 'review', admin)
    f.decide(secondInvoice, 'approve-invoice', admin)
    const credit = f.payable({ type: 'credit', reference: 'H15-CREDIT', invoiceId: invoice, caseId: '', amount: f.part,
      category: 'Shipping discrepancy', reason: 'Fictional credit review', document: 'H15-CREDIT-PROOF' }, admin).id
    assert.equal(f.balance(invoice).outstanding, 1n)
    f.payable({ type: 'review-credit', creditId: credit, approve: true, reason: 'Fictional Administrator decision' }, admin)
    assert.deepEqual(f.balance(invoice), { approved: 2n, paid: 1n, credit: 1n, outstanding: 0n })
    assert.equal(f.state.payables.payments.length, 2)
    f.allocate(payment2, secondInvoice)
    const third = f.payment(secondInvoice, '03', rate)
    f.verify(third, admin)
    f.allocate(third, secondInvoice)
    f.payable({ type: 'statement', supplierId: supplier, from: today, through: today }, admin)
    const statement = f.state.payables.statements[0]
    assert.equal(statement.balances.find(row => row.currency === 'USD').closing, 0n)
    assert.deepEqual(statement.outstanding, [])
    const usd = f.analyzeCurrent().finance.balances.find(row => row.currency === 'USD')
    assert.deepEqual([usd.approved, usd.paid, usd.credits, usd.outstanding], [4n, 3n, 1n, 0n])
    assert.ok(audit().includes('Account adjustment') && audit().includes('Credit approval'))
  })
  await t.test('J · append a new FX rate without rewriting quotation, PO, invoice or allocation provenance', () => {
    const before = structuredClone([f.state.procurement.quotes, f.state.orders, f.state.payables])
    const next = f.recordRate('52.25')
    assert.notEqual(rate, next)
    assert.deepEqual([f.state.procurement.quotes, f.state.orders, f.state.payables], before)
    assert.equal(f.getShipment(shipment).expenses[0].php, 652n)
    const commitments = f.state.orders.map(order => poTotals(currentVersion(order)))
    assert.deepEqual(commitments.map(row => [row.merchandise, row.php, row.estimate]), [[16n, 803n, undefined], [4n, 201n, undefined]])
  })
  await t.test('K · save evaluation, add a real local inspection to the chain, then compare live and frozen metrics', () => {
    const filters = defaultFilters(today)
    const snapshot = f.analyzeCurrent()
    const measures = scoreMeasures(snapshot.scorecards[0], snapshot.quote.groups, '')
    const captured = recordEvaluation([], { supplierId: supplier, strengths: '', weaknesses: '', references: 'H15-SHIP-01', recommendations: '', outcome: 'Recorded for review' },
      { id: 'evaluation', at, filters, weights: initialWeights, measures, rows: reportRows(snapshot, filters, []) }, snapshot.scorecards[0], admin, today).evaluation
    const before = structuredClone(captured)
    f.changeShipment(second, { type: 'estimate', day: '2026-12-19', reason: 'Fictional revised estimate' }, admin)
    f.arrive(second)
    const allocation = f.getShipment(second).manifest[0]
    const fourth = f.receive(second, '04', [f.count(allocation.id, '2')])
    f.inspect(fourth, allocation.id, 'Rejected')
    const live = f.analyzeCurrent()
    assert.deepEqual([snapshot.quality.physical, live.quality.physical, snapshot.quality.rejection, live.quality.rejection, live.quality.awaiting], [4n, 6n, 0, 33.33, 1n])
    assert.deepEqual([live.delivery.onTime, live.delivery.eligible, live.fulfillment.approved, live.fulfillment.shipped, live.fulfillment.outstanding], [2, 2, 10n, 7n, 4n])
    assert.deepEqual([live.quality.accepted, live.quality.rejected, live.quality.damaged, live.quality.quarantined, live.quality.approved, live.missing], [2n, 1n, 1n, 1n, 1n, 0n])
    assert.deepEqual(captured, before)
    assert.equal(postedInventory(f.state.receipts)[0].units, 1n)
  })
  await t.test('L · deny branch and role escalation, then exclude inactive and archived suppliers from new orders', () => {
    f.createPo(supplier, 'DENIED', [{ quoteId: quote.id, units: '1' }], manager, /destination|branch/i)
    for (const actor of [staff, manager, { ...admin, verified: false }]) f.decide(invoice, 'approve-invoice', actor, /Administrator/)
    for (const status of ['Inactive', 'Archived']) {
      f.supplier({ type: 'status', id: supplier, status, reason: 'Fictional lifecycle step' })
      f.createPo(supplier, 'DENIED', [{ quoteId: quote.id, units: '1' }], staff, /active supplier/i)
      assert.equal(f.find('orders', po1).supplier.id, supplier)
      assert.equal(f.find('suppliers', supplier).documents[0].reference, 'H15-DOC')
    }
  })
  await t.test('M · reject duplicate shipment, receipt, posting and invoice requests in addition to the payment guard in H', () => {
    f.register(supplier, '01', [f.shipmentLine(po1, '1')], /already|unique/i)
    f.receive(shipment, '01', [f.count(blue.id, '1')], /already|unique/i)
    f.receive(shipment, '05', [f.count(blue.id, '1')], /exceed/i)
    f.addInvoice(po1, shipment, receipt1, '01', rate, {}, /unique/i)
    const requestId = f.getReceipt(receipt1).postings[0].id
    f.changeReceipt(receipt1, { type: 'post', requestId, reason: 'Fictional replay' }, admin, /approved|posted/i)
    assert.equal(postedInventory(f.state.receipts)[0].units, 1n)
    t.diagnostic('Recorded identity chain H15-SUP / H15-Q-BLUE v2 / H15-PO-01 / H15-SHIP-01 / H15-RECEIPT-01 / H15-INV-01 / H15-PAY-01 and H15-PAY-02')
  })
})

for (const currency of ['PHP', 'KRW']) test('Phase 15H independent ' + currency + ' invoice and exact full settlement through approved receipt', () => {
  const f = fixture(currency)
  const supplier = f.createSupplier()
  f.qualifySupplier(supplier)
  const rate = f.rate ? f.recordRate(f.rate) : ''
  const quote = f.addQuote(supplier, 'blue', rate)
  const split = currency === 'PHP'
  const units = split ? '2' : '1'
  const po = f.createPo(supplier, 'FX', [{ quoteId: quote.id, units }])
  f.approvePo(po)
  const shipment = f.register(supplier, 'FX', [f.shipmentLine(po, units)])
  f.arrive(shipment)
  const line = f.getShipment(shipment).manifest[0]
  const receipt = f.receive(shipment, 'FX', [f.count(line.id, units)])
  f.inspect(receipt, line.id, 'Accepted')
  const invoice = f.addInvoice(po, shipment, receipt, 'FX', rate)
  f.decide(invoice, 'review', admin)
  f.decide(invoice, 'approve-invoice', admin)
  assert.equal(invoiceVersion(f.invoice(invoice)).total.php, f.php)
  let second
  if (split) {
    f.inspect(receipt, line.id, 'Accepted')
    second = f.addInvoice(po, shipment, receipt, 'FX2', rate)
    f.decide(second, 'review', admin)
    f.decide(second, 'approve-invoice', admin)
  }
  const payment = f.payment(invoice, 'FX', rate, split ? '0.04' : f.price)
  f.verify(payment, admin)
  f.allocate(payment, invoice, f.price)
  assert.deepEqual(f.balance(invoice), { approved: f.amount, paid: f.amount, credit: 0n, outstanding: 0n })
  if (split) {
    assert.equal(f.balance(second).outstanding, 2n)
    f.allocate(payment, second, f.price)
    assert.equal(f.balance(second).outstanding, 0n)
    assert.equal(unallocated(f.state.payables, f.state.payables.payments[0]), 0n)
  }
  const totals = f.analyzeCurrent().finance.balances.filter(row => row.approved > 0n)
  const expected = split ? 2n * f.amount : f.amount
  assert.deepEqual(totals.map(row => [row.currency, row.approved, row.paid]), [[currency, expected, expected]])
})
