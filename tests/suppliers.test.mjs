import assert from 'node:assert/strict'
import test from 'node:test'
import { supplierFixtures } from '../src/admin/suppliers/fixtures.ts'
import { canManageSuppliers, listSuppliers, procurementEligible, supplierClassification } from '../src/admin/suppliers/model.ts'
import { applySupplierCommand } from '../src/admin/suppliers/operations.ts'

const catalog = [
  { id: 'album', name: 'Sample album', variants: [{ id: 'blue', label: 'Blue' }, { id: 'red', label: 'Red' }] },
  { id: 'shirt', name: 'Sample shirt', variants: [{ id: 'medium', label: 'Medium' }] },
  { id: 'archived', name: 'Archived sample', archived: true, variants: [{ id: 'old', label: 'Old' }] },
]
const actor = { id: 'preview-administrator', role: 'admin', active: true, verified: true }
const context = { actor, catalog, at: '2026-12-17T11:00:00.000Z', key: 'new-supplier' }
const apply = (records, command, options) => applySupplierCommand(records, command, { ...context, ...options })
const fixtures = () => supplierFixtures(catalog)
const id = 'supplier-fable'
const defaultFilters = { query: '', type: '', country: '', currency: '', status: '', sort: 'name' }
const profile = overrides => ({
  code: 'test-15', legalName: '  Sample Company  ', tradingName: '', country: 'PH', type: 'Importer', currency: 'PHP',
  contactPerson: '', email: '', phone: '', address: '', website: '', paymentMethods: '', paymentTerms: '', leadDays: '',
  minimum: '', notes: '', artists: '', categories: '', editions: '', ...overrides,
})
const contact = overrides => ({ name: 'New Fictional Contact', email: 'new@example.test', phone: '+63 900 000 0000',
  position: 'Support', method: 'Email', status: 'Active', primary: false, ...overrides })
const offer = overrides => ({ productId: 'shirt', variantId: 'medium', code: 'QUOTED-01', description: 'Sample',
  unitPrice: '89.50', currency: 'USD', minimum: '1', leadDays: '0', quotedOn: '2026-12-15', status: 'Under Review', ...overrides })

test('create and edit a supplier with a stable ID and an append-only activity history', () => {
  const initial = fixtures()
  const created = apply(initial, { type: 'create', fields: profile() })
  assert.equal(created.ok, true)
  const newest = created.records.at(-1)
  assert.equal(newest.legalName, 'Sample Company')
  assert.equal(newest.code, 'TEST-15')
  assert.equal(newest.status, 'Under Review')
  assert.equal(initial.length, 3)
  const edited = apply(created.records, { type: 'profile', id: created.id, fields: profile({ country: 'KR', currency: 'KRW' }) })
  assert.equal(edited.ok, true)
  assert.equal(edited.id, created.id)
  assert.equal(supplierClassification(newest.country), 'Local')
  assert.equal(supplierClassification(edited.records.at(-1).country), 'International')
  assert.deepEqual(edited.records.at(-1).activity.map(row => row.action), ['Supplier created', 'Profile updated'])
})

test('reject duplicate codes including archived supplier codes and reject invalid contact, country and currency', () => {
  const initial = fixtures()
  const changed = apply(initial, { type: 'status', id, status: 'Archived', reason: 'Sample archival' })
  assert.equal(changed.ok, true)
  for (const fields of [
    profile({ code: ' demo-ph-01 ' }), profile({ legalName: '' }), profile({ type: 'Wrong' }),
    profile({ country: 'ZZ' }), profile({ currency: 'EUR' }), profile({ phone: 'no phone' }),
    profile({ email: 'broken@fixture' }), profile({ website: 'javascript:alert(1)' }), profile({ minimum: '0' }),
  ]) assert.equal(apply(changed.records, { type: 'create', fields }).ok, false)
})

test('combine search, type, country, currency and status filters and order by recent activity', () => {
  const suppliers = fixtures()
  assert.deepEqual(listSuppliers(suppliers, { ...defaultFilters, query: ' paper ', type: 'Music retailer', country: 'KR',
    currency: 'KRW', status: 'Under Review' }).map(row => row.id), ['supplier-paper'])
  assert.equal(listSuppliers(suppliers, { ...defaultFilters, query: 'DEMO-KR', country: 'PH' }).length, 0)
  assert.equal(listSuppliers(suppliers, defaultFilters)[0].id, 'supplier-cedar')
  assert.equal(listSuppliers(suppliers, { ...defaultFilters, sort: 'added' })[0].id, 'supplier-paper')
  assert.equal(listSuppliers(suppliers, { ...defaultFilters, sort: 'updated' })[0].id, 'supplier-cedar')
})

test('support multiple contacts, edit existing contacts, and reject duplicate contacts or a second primary', () => {
  const inputs = fixtures()
  const created = apply(inputs, { type: 'contact', id, fields: contact() })
  assert.equal(created.ok, true)
  assert.equal(created.records[0].contacts.length, 3)
  const saved = apply(created.records, { type: 'contact', id, entryId: context.key, fields: contact({ position: 'Sales' }) })
  assert.equal(saved.records[0].contacts.at(-1).position, 'Sales')
  for (const fields of [contact({ primary: true }), contact({ email: 'ARI@fable-island.example' }),
    contact({ name: 'ari sample' }), contact({ name: '' }), contact({ primary: true, status: 'Inactive' })]) {
    assert.equal(apply(inputs, { type: 'contact', id, fields }).ok, false)
  }
  assert.equal(apply(created.records, { type: 'contact', id, fields: contact({ name: 'Another', email: '', phone: '+63 (900) 000-0000' }) }).ok, false)
})

test('status changes require a reason, preserve records, and determine procurement eligibility', () => {
  const initial = fixtures()
  assert.equal(procurementEligible(initial[0]), true)
  for (const status of ['Inactive', 'Archived', 'Invalid']) {
    assert.equal(apply(initial, { type: 'status', id, status, reason: ' ' }).ok, false)
  }
  const inactive = apply(initial, { type: 'status', id, status: 'Inactive', reason: 'Sample inactive reason' })
  const updated = apply(inactive.records, { type: 'status', id, status: 'Archived', reason: 'Sample archival' })
  const archived = updated.records[0]
  assert.equal(archived.status, 'Archived')
  assert.equal(procurementEligible(archived), false)
  assert.deepEqual(archived.history, initial[0].history)
  assert.deepEqual(archived.offers, initial[0].offers)
  assert.deepEqual(archived.documents, initial[0].documents)
  assert.equal(archived.activity.at(-1).reason, 'Sample archival')
  assert.equal(listSuppliers(updated.records, { ...defaultFilters, status: 'Archived' })[0].id, id)
})

test('associate a variant with multiple suppliers and reject wrong, archived, duplicate or malformed quote references', () => {
  const initial = fixtures()
  const newOffer = apply(initial, { type: 'offer', id, fields: offer() })
  assert.equal(newOffer.ok, true)
  const parallel = apply(newOffer.records, { type: 'offer', id: 'supplier-paper', fields: offer({ currency: 'KRW', unitPrice: '12000' }) })
  assert.equal(parallel.ok, true)
  assert.equal(parallel.records[0].offers.at(-1).variantId, parallel.records[1].offers.at(-1).variantId)
  assert.equal(parallel.records[1].offers.at(-1).supplierId, 'supplier-paper')
  const revised = apply(parallel.records, { type: 'offer', id, entryId: context.key, fields: offer({ unitPrice: '90.00' }) })
  assert.equal(revised.records[0].offers.at(-1).unitPrice, '90.00')
  for (const fields of [offer(), offer({ variantId: 'blue' }), offer({ productId: 'archived', variantId: 'old' }),
    offer({ currency: 'KRW', unitPrice: '1.25' }), offer({ unitPrice: '-1' }), offer({ quotedOn: '2026-02-31' })]) {
    assert.equal(apply(parallel.records, { type: 'offer', id, fields }).ok, false)
  }
})

test('validate document metadata and deny writes for Staff, Manager, Guest and unverified or inactive Administrator', () => {
  const initial = fixtures()
  const fields = { type: 'Authenticity certificate', reference: 'PREVIEW-CERT-01', description: '', issuedOn: '2026-12-01', expiresOn: '2027-12-01' }
  const command = { type: 'document', id, fields }
  assert.equal(apply(initial, command).ok, true)
  assert.equal(apply(initial, { ...command, fields: { ...fields, expiresOn: '2026-11-01' } }).ok, false)
  for (const unauthorized of [undefined, { ...actor, role: 'staff' }, { ...actor, role: 'manager' },
    { ...actor, role: 'customer' }, { ...actor, role: 'guest' }, { ...actor, verified: false }, { ...actor, active: false }]) {
    assert.equal(Boolean(canManageSuppliers(unauthorized)), false)
    assert.equal(apply(initial, command, { actor: unauthorized }).ok, false)
    assert.equal(apply(initial, { type: 'create', fields: profile() }, { actor: unauthorized }).ok, false)
  }
})
