import assert from 'node:assert/strict'
import test from 'node:test'
import { supplierFixtures } from '../src/admin/suppliers/fixtures.ts'
import { applySupplierCommand } from '../src/admin/suppliers/operations.ts'
import { applyProcurement, blankComparison, compareQuotes, effectiveQuoteStatus, emptyProcurement } from '../src/admin/suppliers/quotation.ts'
import { convertCentavos, formatCentavos } from '../src/admin/suppliers/quote-money.ts'

const product = { id: 'album', name: 'Sample album', variants: [{ id: 'standard', label: 'Standard' }, { id: 'special', label: 'Special' }] }
const catalog = [product]
const suppliers = supplierFixtures(catalog).map(item => ({
  ...item, status: 'Active', offers: item.offers.map(offer => ({ ...offer, status: 'Active' })),
}))
const [fable, orbit] = suppliers
const actor = { id: 'preview-administrator', role: 'admin', verified: true, active: true }
const today = '2026-12-17'
const context = { actor, catalog, suppliers, today, at: '2026-12-17T07:00:00Z', key: 'entry' }
const view = { ...blankComparison(today), productId: product.id, variantId: 'standard', units: '3' }
const fields = (values = {}) => ({
  reference: 'QUOTE-01', supplierId: fable.id, relationshipId: fable.offers[0].id, unitPrice: '70.00', currency: 'PHP', rateId: '',
  minimum: '2', available: '30', leadDays: '5', terms: 'Sample transfer', quotedOn: today, validFrom: today, validUntil: '2026-12-19',
  shippingInfo: 'Sample shipping', shipping: '0', handling: '5.50', other: '0', otherInfo: 'No additional sample fee',
  documentReference: '', supplierNotes: 'Fictional quote', evaluationNotes: '', status: 'Active', ...values,
})
const quote = (state, overrides, key = 'q1', priorId, extra) => applyProcurement(state,
  { type: 'quote', fields: fields(overrides), priorId }, { ...context, key, ...extra })
const rate = (state, input, key = 'fx', extra) => applyProcurement(state,
  { type: 'rate', fields: { base: 'KRW', rate: '0.04005', effectiveOn: today, source: 'Manual fictional sample',
    evidence: 'DEMO-01', ...input } }, { ...context, key, ...extra })

test('store distinct supplier codes for one product and variant and preserve edition and relationship changes', () => {
  const newOffer = { ...fable.offers[0], variantId: 'special', code: 'FABLE-SPECIAL', editions: 'Special',
    artists: 'Fictional group', categories: 'Albums' }
  const created = applySupplierCommand(suppliers, { type: 'offer', id: fable.id, fields: newOffer }, { ...context, key: 'special-offer' })
  assert.ok(created.ok)
  const revised = applySupplierCommand(created.records, { type: 'offer', id: fable.id, entryId: 'special-offer',
    fields: { ...newOffer, code: 'FABLE-SPECIAL-2' } }, context)
  assert.ok(revised.ok)
  assert.deepEqual(revised.records[0].offers.at(-1).history.map(event => event.values.code), ['FABLE-SPECIAL', 'FABLE-SPECIAL-2'])
  assert.equal(revised.records[0].offers.at(-1).editions, 'Special')
  assert.equal(applySupplierCommand(revised.records, { type: 'offer', id: fable.id, fields: newOffer }, context).ok, false)
  assert.equal(applySupplierCommand(revised.records, { type: 'offer', id: fable.id, entryId: 'special-offer',
    fields: { ...newOffer, variantId: 'standard' } }, context).ok, false)
  const first = quote(emptyProcurement).state
  const both = quote(first, { reference: 'QUOTE-02', supplierId: orbit.id, relationshipId: orbit.offers[0].id }, 'q2').state
  assert.equal(compareQuotes(both, context, view).length, 2)
  assert.equal(new Set(both.quotes.map(item => item.productId)).size, 1)
  assert.equal(new Set(both.quotes.map(item => item.supplierCode)).size, 2)
})

test('record rate validation and exact PHP, KRW and USD half-up centavo arithmetic', () => {
  assert.equal(convertCentavos('0.10', '1', 3n), 30n)
  assert.equal(convertCentavos('100', '0.04005'), 401n)
  assert.equal(convertCentavos('100', '0.04005', 3n), 1202n)
  assert.equal(convertCentavos('0.01', '52.50'), 53n)
  assert.equal(formatCentavos(123456n), 'PHP 1,234.56')
  for (const input of [{ source: '' }, { evidence: '' }, { rate: '0' }, { rate: '1e2' }, { base: 'EUR' },
    { effectiveOn: '2026-12-18' }, { effectiveOn: '2026-02-30' }, { base: 'PHP', rate: '2' }]) {
    assert.ok(rate(emptyProcurement, input).error)
  }
  assert.ok(rate(emptyProcurement, { base: 'USD', rate: '52.50' }).state)
})

test('preserve revision dates, prices, currency, rate snapshots and validity across revisions and later rate changes', () => {
  let state = rate(emptyProcurement).state
  state = quote(state, { unitPrice: '100', currency: 'KRW', rateId: 'fx', handling: '5' }).state
  state = rate(state, { base: 'USD', rate: '52.50' }, 'usd').state
  state = applyProcurement(state, { type: 'retire', id: 'fx' }, context).state
  state = rate(state, { rate: '0.06000' }, 'new-krw').state
  state = quote(state, { unitPrice: '0.01', currency: 'USD', rateId: 'usd', validUntil: '2026-12-21' }, 'q2', 'q1').state
  const [old, newer] = state.quotes
  assert.equal(old.reference, 'QUOTE-01')
  assert.equal(newer.reference, 'QUOTE-01:2')
  assert.equal(newer.priorId, old.id)
  assert.equal(old.currency, 'KRW')
  assert.equal(old.validUntil, '2026-12-19')
  assert.equal(old.fx.status, 'Active')
  assert.equal(old.fx.rate, '0.04005')
  assert.equal(newer.fx.rate, '52.50')
  assert.equal(newer.recordedAt, context.at)
  assert.equal(effectiveQuoteStatus(state, old, today), 'Superseded')
  assert.equal(compareQuotes(state, context, view)[0].unit, 53n)
  assert.ok(quote(state, { reference: old.reference }, 'other').error)
  assert.ok(quote(state, { unitPrice: '3' }, 'stale', 'q1').error)
})

test('reject invalid quote data, wrong relationship, stale supplier, and missing or unsuitable FX', () => {
  let state = rate(emptyProcurement).state
  state = rate(state, { base: 'USD', rate: '52.50' }, 'usd').state
  for (const values of [{ supplierId: 'missing' }, { supplierId: orbit.id }, { relationshipId: 'missing' },
    { currency: 'EUR' }, { unitPrice: '0' }, { unitPrice: '-1' }, { minimum: '0' }, { minimum: '1.5' }, { available: '-1' },
    { leadDays: '1.5' }, { quotedOn: '2026-02-30' }, { validUntil: '2026-12-16' }, { status: 'Unknown' },
    { unitPrice: '2', currency: 'KRW' }, { unitPrice: '2', currency: 'KRW', rateId: 'usd' },
    { unitPrice: '2', currency: 'KRW', rateId: 'fx', quotedOn: '2026-12-16' }, { documentReference: 'unsupported' }]) {
    assert.ok(quote(state, values).error, JSON.stringify(values))
  }
  for (const status of ['Inactive', 'Archived', 'Under Review']) {
    assert.ok(quote(state, {}, 'q', undefined, { suppliers: [{ ...fable, status }, orbit] }).error)
  }
})

test('exclude inactive suppliers, expired quotations, and inactive relationships by default but preserve history', () => {
  const state = quote(emptyProcurement).state
  const future = { ...view, date: '2026-12-20' }
  assert.equal(compareQuotes(state, context, future).length, 0)
  assert.equal(compareQuotes(state, context, { ...future, historical: true })[0].validity, 'Expired')
  const dormant = { ...context, suppliers: [{ ...fable, status: 'Inactive' }] }
  assert.equal(compareQuotes(state, dormant, view).length, 0)
  assert.equal(compareQuotes(state, dormant, { ...view, historical: true })[0].supplierStatus, 'Inactive')
  const inactiveLink = { ...context, suppliers: [{ ...fable, offers: [{ ...fable.offers[0], status: 'Inactive' }] }] }
  assert.equal(compareQuotes(state, inactiveLink, view).length, 0)
  const draft = quote(state, { status: 'Draft', unitPrice: '99.99' }, 'draft', 'q1').state
  assert.equal(compareQuotes(draft, context, view)[0].quote.id, 'q1')
})

test('calculate comparable costs independently of missing charges; retain confirmed zero and validate quantity', () => {
  const priced = quote(emptyProcurement).state
  const full = compareQuotes(priced, context, view)[0]
  assert.equal(full.merchandise, 21000n)
  assert.equal(full.shipping, 0n)
  assert.equal(full.estimate, 21550n)
  assert.equal(compareQuotes(priced, context, { ...view, units: '1' })[0].estimate, undefined)
  assert.equal(compareQuotes(priced, context, { ...view, units: '31' })[0].feasible, false)
  const missing = quote(emptyProcurement, { shipping: '' }).state
  const row = compareQuotes(missing, context, view)[0]
  assert.equal(row.shipping, undefined)
  assert.equal(row.knownTotal, 21550n)
  assert.equal(row.estimate, undefined)
  assert.ok(row.missing.includes('Shipping charge'))
})

test('compare MOQ, lead, availability, terms, authenticity dates and quote data completeness', () => {
  const verifiedSupplier = { ...fable, documents: [{
    id: 'doc', reference: 'AUTH-SAMPLE', type: 'Authenticity certificate', issuedOn: '2026-12-01', expiresOn: '2026-12-18',
  }] }
  const proofContext = { ...context, suppliers: [verifiedSupplier, orbit] }
  let state = quote(emptyProcurement, { documentReference: 'AUTH-SAMPLE' }, 'documented', undefined, proofContext).state
  state = quote(state, { reference: 'QUOTE-02', minimum: '1', leadDays: '2', available: '10', terms: 'Sample prepay' }, 'quick').state
  assert.equal(compareQuotes(state, proofContext, { ...view, sort: 'minimum' })[0].quote.id, 'quick')
  assert.equal(compareQuotes(state, proofContext, { ...view, sort: 'lead' })[0].quote.id, 'quick')
  assert.equal(compareQuotes(state, proofContext, { ...view, maxLead: '2', terms: 'prepay' }).length, 1)
  assert.equal(compareQuotes(state, proofContext, { ...view, minAvailable: '20', authenticity: 'Reference recorded', completeness: 'Complete' }).length, 1)
  assert.equal(compareQuotes(state, proofContext, { ...view, date: '2026-12-19', authenticity: 'Outside document dates' }).length, 1)
  assert.equal(compareQuotes(state, context, { ...view, authenticity: 'Reference recorded' }).length, 1,
    'A changed supplier document list leaves the captured quotation metadata intact.')
})

test('require an explicit recorded equivalence for comparison of different variants', () => {
  const special = { ...fable.offers[0], id: 'special', variantId: 'special' }
  const selectedContext = { ...context, suppliers: [{ ...fable, offers: [fable.offers[0], special] }] }
  let state = quote(emptyProcurement, {}, 'standard', undefined, selectedContext).state
  state = quote(state, { reference: 'QUOTE-02', relationshipId: 'special' }, 'special', undefined, selectedContext).state
  assert.equal(compareQuotes(state, selectedContext, view).length, 1)
  assert.equal(compareQuotes(state, selectedContext, { ...view, equivalenceId: 'forged' }).length, 0)
  const command = { type: 'equivalence', productId: product.id, variantId: 'standard', equivalentId: 'special', reason: 'Sample approved equivalence' }
  assert.ok(applyProcurement(state, { ...command, reason: ' ' }, selectedContext).error)
  state = applyProcurement(state, command, { ...selectedContext, key: 'equivalent' }).state
  assert.equal(compareQuotes(state, selectedContext, view).length, 1)
  assert.equal(compareQuotes(state, selectedContext, { ...view, equivalenceId: 'equivalent' }).length, 2)
})

test('save reproducible comparison results and a justified preference under verified admin access', () => {
  const state = quote(emptyProcurement).state
  const command = { type: 'comparison', input: view, preference: { quoteId: 'q1', reason: 'Fictional terms review' } }
  for (const principal of [{ ...actor, role: 'staff' }, { ...actor, role: 'manager' }, { ...actor, verified: false },
    { ...actor, active: false }, undefined]) {
    assert.ok(applyProcurement(state, command, { ...context, actor: principal }).error)
    assert.ok(rate(state, {}, 'fx', { actor: principal }).error)
    assert.ok(quote(state, {}, 'q', undefined, { actor: principal }).error)
    assert.deepEqual(compareQuotes(state, { ...context, actor: principal }, view), [])
  }
  assert.ok(applyProcurement(state, { ...command, preference: { quoteId: 'q1', reason: '' } }, context).error)
  assert.ok(applyProcurement(state, { ...command, input: { ...view, units: '1' } }, context).error)
  const saved = applyProcurement(state, command, context).state
  assert.equal(saved.preferences[0].reason, command.preference.reason)
  assert.equal(saved.preferences[0].quoteId, saved.comparisons[0].rows[0].quote.id)
  assert.equal(saved.comparisons[0].rows[0].quote.fx.rate, '1')
  assert.equal(saved.comparisons[0].rows[0].estimate, 21550n)
})
