import assert from 'node:assert/strict'
import test from 'node:test'
import { supplierFixtures } from '../src/admin/suppliers/fixtures.ts'
import { applyProcurement, emptyProcurement } from '../src/admin/suppliers/quotation.ts'
import { applyPoCommand, approvalFor, canAccessDestination, currentVersion, previewPoPolicy, quoteIssues } from '../src/admin/purchase-orders/model.ts'
import { lineAmounts, poTotals } from '../src/admin/purchase-orders/money.ts'
import { poDocumentFacts, purchaseOrderPdf } from '../src/admin/purchase-orders/document.ts'

const today = '2026-12-18'
const at = today + 'T02:00:00.000Z'
const catalog = [{ id: 'album', name: 'Sample album', variants: [{ id: 'normal', label: 'Normal' }, { id: 'limited', label: 'Limited' }] }]
const [base, inactive] = supplierFixtures(catalog).filter(item => item.status !== 'Under Review')
const supplier = { ...base, offers: [...base.offers, { ...base.offers[0], id: 'limited-offer', variantId: 'limited', code: 'LTD-1' }] }
const suppliers = [supplier, inactive]
const admin = { id: 'admin', name: 'Fictional Administrator', active: true, verified: true, role: 'admin', branch: null }
const staff = { ...admin, id: 'staff', name: 'Fictional Staff', role: 'staff', branch: 'Bacolod' }
const manager = { ...staff, id: 'manager', name: 'Fictional Manager', role: 'manager' }
const context = { actor: admin, today, at, key: 'po', catalog, suppliers, policy: previewPoPolicy }
const fields = { reference: 'QUOTE-1', supplierId: supplier.id, relationshipId: supplier.offers[0].id,
  unitPrice: '0.05', currency: 'USD', rateId: 'rate', minimum: '2', available: '12', leadDays: '3', terms: 'Sample transfer',
  quotedOn: today, validFrom: today, validUntil: '2026-12-19', shippingInfo: 'Sample delivery', shipping: '1.05', packaging: '0',
  handling: '0', other: '0', otherInfo: 'No other charge', documentReference: '', supplierNotes: '', evaluationNotes: '', status: 'Active' }
const quoteCommand = (state, key, extra = {}, priorId) => applyProcurement(state,
  { type: 'quote', fields: { ...fields, ...extra }, priorId }, { ...context, key }).state
const rate = applyProcurement(emptyProcurement, { type: 'rate', fields: {
  base: 'USD', rate: '50.5', effectiveOn: today, source: 'Fictional rate', evidence: 'TEST-RATE',
} }, { ...context, key: 'rate' }).state
const first = quoteCommand(rate, 'quote-1')
const procurement = quoteCommand(first, 'quote-2', { reference: 'QUOTE-2', relationshipId: 'limited-offer', unitPrice: '0.10' })
const baseInput = { reference: 'PO-EXAMPLE', supplierId: supplier.id, destination: 'Bacolod', requestedOn: '2026-12-23',
  notes: 'Fictional delivery', internalNotes: 'Internal-only message', supportReference: 'QUOTE-ATTACHMENT-REF',
  lines: [{ quoteId: 'quote-1', units: '3' }] }
const create = (input = {}, extra = {}, orders = []) => applyPoCommand(orders,
  { type: 'create', input: { ...baseInput, ...input } }, { ...context, procurement, ...extra })
const act = (result, type, extra = {}, reason = 'Fictional decision') => {
  const order = result.orders[0]
  return applyPoCommand(result.orders, { type, id: order.id, expectedEvents: order.events.length, reason }, {
    ...context, procurement, key: type, ...extra,
  })
}
const orderFrom = result => result.orders[0]

test('normalizes references and freezes supplier, preparer and the exact quoted variant on creation', () => {
  const created = create({ reference: ' po-example ' }, { actor: staff })
  const order = orderFrom(created)
  assert.equal(order.reference, 'PO-EXAMPLE')
  assert.equal(order.creator, staff.id)
  assert.equal(order.supplier.contact, 'Ari Sample')
  assert.equal(order.status, 'Draft')
  assert.equal(currentVersion(order).lines[0].quote.variantId, 'normal')
  assert.match(create({}, { key: 'another-id' }, created.orders).error, /unique/)
  assert.equal(order.events[0].action, 'create')
})

test('rejects inactive or mismatched suppliers and incompatible or retired catalog relationships', () => {
  assert.match(create({ supplierId: inactive.id }).error, /active supplier/)
  assert.match(create({ lines: [{ quoteId: 'unknown', units: '3' }] }).error, /supplier/)
  assert.match(create({}, { catalog: [{ ...catalog[0], archived: true }] }).error, /variant/)
  assert.match(create({}, { suppliers: [{ ...supplier, offers: [{ ...supplier.offers[0], variantId: 'limited' }] }] }).error, /relationship/)
})

test('validates positive whole quantities, MOQ and stated available quantity', () => {
  for (const units of ['0', '-1', '1.5']) assert.match(create({ lines: [{ quoteId: 'quote-1', units }] }).error, /positive whole/)
  assert.match(create({ lines: [{ quoteId: 'quote-1', units: '1' }] }).error, /minimum/)
  assert.match(create({ lines: [{ quoteId: 'quote-1', units: '13' }] }).error, /availability/)
})

test('allows multiple distinct variants, rejects duplicate variants and mixed currencies', () => {
  const lines = [...baseInput.lines, { quoteId: 'quote-2', units: '4' }]
  assert.equal(currentVersion(orderFrom(create({ lines }))).lines.length, 2)
  assert.match(create({ lines: [...baseInput.lines, ...baseInput.lines] }).error, /only once/)
  const mixed = quoteCommand(first, 'quote-2', { reference: 'QUOTE-2', currency: 'PHP', rateId: '', relationshipId: 'limited-offer' })
  assert.match(create({ lines }, { procurement: mixed }).error, /one quotation currency/)
})

test('calculates original, PHP and explicitly known charges using integer arithmetic', () => {
  const version = currentVersion(orderFrom(create()))
  assert.deepEqual(poTotals(version), { merchandise: 15n, quoted: 120n, php: 6061n, missing: 0, estimate: 6061n })
  assert.equal(lineAmounts(version.lines[0], { rounding: 'half-even' }).phpMerchandise, 758n)
  const incomplete = quoteCommand(rate, 'quote-1', { packaging: '', available: '' })
  const order = orderFrom(create({}, { procurement: incomplete }))
  assert.equal(poTotals(currentVersion(order)).estimate, undefined)
  assert.equal(poTotals(currentVersion(order)).quoted, 120n)
  const krwRate = applyProcurement(rate, { type: 'rate', fields: {
    base: 'KRW', rate: '0.04005', effectiveOn: today, source: 'Fictional rate', evidence: 'KRW-FIXTURE',
  } }, { ...context, key: 'krw-rate' }).state
  const krw = quoteCommand(krwRate, 'quote-1', { currency: 'KRW', rateId: 'krw-rate', unitPrice: '100', shipping: '0' })
  assert.equal(poTotals(currentVersion(orderFrom(create({}, { procurement: krw })))).php, 1202n)
  const php = quoteCommand(rate, 'quote-1', { currency: 'PHP', rateId: '', shipping: '0' })
  assert.equal(poTotals(currentVersion(orderFrom(create({}, { procurement: php })))).php, 15n)
})

test('flags expired or superseded quotations at submission without substituting prices or FX', () => {
  const created = create()
  const version = currentVersion(orderFrom(created))
  const tomorrow = { today: '2026-12-20' }
  assert.match(create({}, tomorrow).error, /Expired/)
  assert.match(act(created, 'submit', tomorrow).error, /Expired/)
  const newer = quoteCommand(procurement, 'revised-quote', { unitPrice: '7' }, 'quote-1')
  assert.match(act(created, 'submit', { procurement: newer }).error, /Superseded/)
  const retired = { ...procurement, rates: procurement.rates.map(item => ({ ...item, rate: '70', status: 'Retired' })) }
  assert.equal(currentVersion(orderFrom(act(created, 'submit', { procurement: retired }))).lines[0].quote.fx.rate, '50.5')
  assert.equal(version.lines[0].quote.unitPrice, '0.05')
})

test('preserves history for inactive suppliers and prevents approval after eligibility changes', () => {
  const pending = act(create(), 'submit')
  const unavailable = { ...context, procurement, suppliers: [{ ...supplier, status: 'Inactive' }] }
  assert.match(quoteIssues(unavailable, currentVersion(orderFrom(pending)))[0], /no longer active/)
  assert.match(act(pending, 'approve', unavailable).error, /no longer active/)
  assert.equal(orderFrom(pending).supplier.name, supplier.tradingName)
  assert.equal(currentVersion(orderFrom(pending)).lines[0].quote.reference, 'QUOTE-1')
})

test('restricts branch preparation and organization-wide access to authorized sessions', () => {
  for (const actor of [staff, manager]) {
    assert.equal(canAccessDestination(actor, 'Bacolod'), true)
    assert.match(create({ destination: 'Silay' }, { actor }).error, /destination/)
    assert.match(create({ destination: 'Organization-wide' }, { actor }).error, /destination/)
  }
  for (const actor of [{ ...admin, role: 'guest' }, { ...admin, role: 'customer' },
    { ...manager, verified: false }, { ...staff, active: false }]) assert.match(create({}, { actor }).error, /authorized/)
  assert.equal(orderFrom(create({ destination: 'Organization-wide' })).destination, 'Organization-wide')
  const created = create()
  assert.match(act(created, 'submit', { actor: { ...manager, branch: 'Silay' } }).error, /assignment/)
})

test('enforces Administrator decisions, requires a reason and rejects duplicate or stale transitions', () => {
  const created = create({}, { actor: staff })
  assert.match(act(created, 'approve').error, /unavailable/)
  const pending = act(created, 'submit', { actor: staff })
  for (const actor of [staff, manager]) {
    assert.match(act(pending, 'approve', { actor }).error, /unavailable/)
    assert.match(act(pending, 'reject', { actor }).error, /unavailable/)
  }
  const review = act(pending, 'review')
  assert.match(act(review, 'approve', {}, ' ').error, /reason/)
  const approved = act(review, 'approve')
  const order = orderFrom(approved)
  assert.equal(approvalFor(order, currentVersion(order)).actor, admin.id)
  assert.equal(approvalFor(order, currentVersion(order)).from, 'Under Review')
  assert.match(act(approved, 'approve').error, /unavailable/)
  assert.match(applyPoCommand(approved.orders, { type: 'approve', id: order.id, expectedEvents: 2, reason: 'Again' },
    { ...context, procurement }).error, /has changed/)
  assert.equal(orderFrom(act(approved, 'close')).status, 'Closed')
})

test('revisions retain former quantities, prices, decisions and stable line identities before reapproval', () => {
  const approved = act(act(create(), 'submit'), 'approve')
  const revise = result => applyPoCommand(result.orders, {
    type: 'revise', id: 'po', expectedEvents: orderFrom(result).events.length, reason: 'Increase fictional quantity',
    details: { ...baseInput, notes: 'Revised delivery note' }, lines: [{ quoteId: 'quote-1', units: '4' }],
  }, { ...context, procurement, key: 'revised', actor: manager })
  assert.match(revise(approved).error, /Request a revision/)
  const revised = revise(act(approved, 'request-revision'))
  assert.equal(orderFrom(revised).status, 'Draft')
  const [previous, current] = orderFrom(revised).versions
  assert.equal(previous.lines[0].units, 3n)
  assert.equal(current.lines[0].units, 4n)
  assert.equal(previous.lines[0].id, current.lines[0].id)
  assert.equal(approvalFor(orderFrom(revised), previous).actor, admin.id)
  assert.equal(approvalFor(orderFrom(revised), current), undefined)
  assert.equal(orderFrom(act(act(revised, 'submit', { actor: manager }), 'approve')).status, 'Approved')
  const rejected = act(act(create(), 'submit'), 'reject', {}, 'Supplier confirmation needed')
  assert.equal(orderFrom(rejected).events.at(-1).reason, 'Supplier confirmation needed')
  assert.equal(orderFrom(revise(rejected)).versions.length, 2)
  assert.equal(orderFrom(act(create(), 'cancel', { actor: staff })).status, 'Cancelled')
})

test('renders exact supplier and approval data in the local PDF with internal notes excluded', () => {
  const order = orderFrom(act(act(create(), 'submit'), 'approve'))
  const version = currentVersion(order)
  assert.ok(poDocumentFacts(order, version).some(([label, value]) => label === 'Authorized Administrator' && value.includes('admin')))
  const pdf = new TextDecoder().decode(purchaseOrderPdf(order, version))
  assert.match(pdf, /^%PDF-1\.4/)
  assert.match(pdf, /Fictional purchase order preview/)
  assert.match(pdf, /QUOTE-1/)
  assert.match(pdf, /USD 1\.20/)
  assert.doesNotMatch(pdf, /Internal-only message/)
})
