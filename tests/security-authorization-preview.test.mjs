import assert from 'node:assert/strict'
import test from 'node:test'
import { branches } from '../src/admin/model.ts'
import { administrativePermissions, branchPermissions, mergeScopedRows, permitsFixture } from '../src/admin/security-audit/authorization.ts'
import { orderedAudit, recordAudit } from '../src/admin/security-audit/events.ts'
import { createBranchPreview, applyPreviewAction, previewManagerId, previewAdminId } from '../src/admin/branch-preview/preview.ts'
import { createPaymentPreview, paymentCustomer } from '../src/features/payment-preview/service.ts'
import { createReservationPreview } from '../src/features/reservations/service.ts'
import { createSupportPreview } from '../src/features/support/preview-service.ts'
import { createDeliveryExceptions } from '../src/features/delivery-exceptions/service.ts'

const now = () => new Date('2026-12-17T08:00:00.000Z')
const identity = (role, branch = null, verified = true) => ({ role, branch, verified, active: true })

test('every Staff and Manager branch pair is enforced at the declared capability boundary', () => {
  for (const role of ['staff', 'manager']) for (const branch of branches) for (const target of branches) {
    const sameBranch = branch === target
    for (const permission of branchPermissions) assert.equal(permitsFixture(identity(role, branch), permission, { branch: target }), sameBranch)
    assert.equal(permitsFixture(identity(role, branch), 'purchase-draft', { branch: target }), role === 'manager' && sameBranch)
    for (const permission of administrativePermissions) assert.equal(permitsFixture(identity(role, branch), permission, { branch: target }), false)
  }
  for (const permission of [...branchPermissions, ...administrativePermissions]) {
    assert.equal(permitsFixture(identity('admin'), permission), true)
    assert.equal(permitsFixture(identity('admin', null, false), permission), false)
    assert.equal(permitsFixture(identity('manager', 'Silay', false), permission, { branch: 'Silay' }), false)
    for (const role of ['guest', 'customer', 'omnispace']) assert.equal(permitsFixture(identity(role), permission), false)
  }
})

test('actual Staff services filter reservations, payments, support and return records for every branch pairing', async () => {
  const payment = createPaymentPreview()
  const reservations = createReservationPreview({ now })
  const support = createSupportPreview()
  const delivery = createDeliveryExceptions({ now })
  const admin = { role: 'admin' }
  const allPayments = await payment.queue(admin)
  const allTickets = await support.list(admin)
  const allReturns = delivery.operations(admin)
  for (const branch of branches) {
    const staff = { role: 'staff', branch }
    const paymentRows = await payment.queue(staff)
    const ticketRows = await support.list({ role: 'staff', branches: [branch] })
    const returnRows = delivery.operations(staff)
    for (const target of branches) {
      assert.deepEqual(paymentRows.map(row => row.reference), allPayments.filter(row => row.branch === branch).map(row => row.reference))
      assert.deepEqual(ticketRows.map(row => row.id), allTickets.filter(row => row.queue === branch).map(row => row.id))
      assert.deepEqual(returnRows.map(row => row.source.order), allReturns.filter(row => row.source.branch === branch).map(row => row.source.order))
      assert.deepEqual(reservations.stock(staff, target), target === branch ? reservations.stock(admin, branch) : [])
    }
  }
})

test('wrong customer, guest and sync fixture cannot read private evidence or inherit operational access', async () => {
  const payment = createPaymentPreview()
  assert.equal(await payment.evidence(paymentCustomer, 'PAY-DEMO-102', 'PROOF-2'), null)
  assert.equal(await payment.evidence({ role: 'staff', branch: 'Talisay' }, 'PAY-DEMO-102', 'PROOF-2'), null)
  for (const permission of ['customer-account', 'customer-order', 'customer-evidence']) {
    assert.ok(permitsFixture({ ...identity('customer'), owner: 'fixture-owner-a' }, permission, { owner: 'fixture-owner-a' }))
    assert.equal(permitsFixture({ ...identity('customer'), owner: 'fixture-owner-a' }, permission, { owner: 'fixture-owner-b' }), false)
    assert.equal(permitsFixture(identity('guest'), permission, { owner: 'fixture-owner-a' }), false)
    assert.equal(permitsFixture(identity('omnispace'), permission, { owner: 'fixture-owner-a' }), false)
  }
})

test('Manager branch actions reject all foreign targets and administrative approvals at the command boundary', () => {
  const state = createBranchPreview()
  const at = now().toISOString()
  for (const branch of branches) {
    const id = previewManagerId(branch)
    for (const target of branches) {
      const result = applyPreviewAction(state, id, { type: 'process-order', branch: target, id: `BM-${target.toUpperCase()}-01` }, at)
      assert.equal(result.ok, target === branch)
      if (target !== branch) assert.equal(result.state, state)
    }
    for (const type of ['approve-refund', 'adjust-credit', 'approve-transfer', 'approve-purchase', 'approve-reconciliation', 'approve-restock']) {
      const result = applyPreviewAction(state, id, { type, id: 'DEMO-TEST' }, at)
      assert.equal(result.ok, false)
      assert.equal(result.state, state)
    }
    assert.equal(applyPreviewAction(state, id, { type: 'assign-employee', id, role: 'admin', branch, active: true, reason: 'Fixture' }, at).ok, false)
  }
  assert.equal(applyPreviewAction(state, previewAdminId, { type: 'approve-purchase', id: 'DEMO-PO-TEST' }, at).ok, false, 'Procurement approval is still deferred')
})

test('scoped updates reject foreign writes and collisions with another branch order reference', () => {
  const own = { id: 'a', branch: 'Silay' }
  const foreign = { id: 'b', branch: 'Bacolod' }
  const rows = [own, foreign]
  const scope = item => item.branch === 'Silay'
  const key = item => item.id
  assert.equal(mergeScopedRows(rows, scope, visible => [...visible, foreign], key), rows)
  assert.equal(mergeScopedRows(rows, scope, visible => [...visible, { ...foreign, branch: 'Silay' }], key), rows)
  assert.deepEqual(mergeScopedRows(rows, scope, visible => visible.map(item => ({ ...item, status: 'Processing' })), key), [foreign, { ...own, status: 'Processing' }])
})

test('audit projection is append-only, duplicate-safe, sorted, attributed and closed to secrets', () => {
  const draft = { key: 'event-one', at: now().getTime(), actor: { id: 'preview-manager-silay', role: 'manager', branch: 'Silay' },
    action: 'Employee assignment', ok: true, target: 'preview-staff-silay', before: ['staff', 'Silay'], after: ['manager', 'Bacolod'], reason: 'fixture-review',
    password: 'do-not-store', code: '111111', token: 'secret-token' }
  const empty = { events: [], sequence: 0 }
  const start = recordAudit(empty, draft)
  assert.equal(empty.events.length, 0)
  assert.equal(recordAudit(start, draft), start)
  const updated = recordAudit(start, { ...draft, key: 'event-two', at: draft.at - 40, ok: false, target: 'DEMO-PRIVATE-REFERENCE' })
  const last = recordAudit(updated, { ...draft, key: 'event-three', actor: { id: 'preview-staff-bacolod', role: 'staff', branch: 'Bacolod' }, after: ['private-token'] })
  assert.deepEqual(orderedAudit(last.events).map(row => row.reference), ['SEC-00003', 'SEC-00001', 'SEC-00002'])
  assert.deepEqual(last.events[0].before, ['staff', 'Silay'])
  assert.deepEqual(last.events[0].after, ['manager', 'Bacolod'])
  assert.equal(last.events[0].actor.branch, 'Silay')
  assert.equal(last.events[2].actor.role, 'staff')
  assert.equal(last.events[1].target, undefined)
  assert.doesNotMatch(JSON.stringify(last), /do-not-store|111111|secret-token|private-token|PRIVATE-REFERENCE/)
})
