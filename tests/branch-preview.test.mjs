import assert from 'node:assert/strict'
import test from 'node:test'
import { branches } from '../src/admin/model.ts'
import { applyPreviewAction, canOpenBranchPreview, canReadBranch, createBranchPreview, previewActor, previewAdminId,
  previewManagerId, previewStaffId, readBranchWork, readEmployeeManagement, readStaffActivity } from '../src/admin/branch-preview/preview.ts'

const at = '2026-12-17T05:00:00.000Z'
const assignment = (id, options = {}) => ({ type: 'assign-employee', id, role: 'manager', branch: 'Silay', active: true,
  reason: 'Fictional coverage rotation', ...options })
const apply = (state, actor, action) => applyPreviewAction(state, actor, action, at)

test('the organization Administrator can read every branch and the employee roster', () => {
  const state = createBranchPreview()
  assert.ok(canOpenBranchPreview(previewActor(state, previewAdminId)))
  assert.deepEqual(readBranchWork(state, previewAdminId).map(item => item.branch), branches)
  assert.equal(readEmployeeManagement(state, previewAdminId).employees.length, 7)
  for (const work of state.branches) assert.ok(apply(state, previewAdminId, { type: 'process-order', branch: work.branch, id: work.orders[0].id }).ok)
})

for (const branch of branches) {
  test(`${branch} Manager is isolated from all foreign branch routes, records and actions`, () => {
    const state = createBranchPreview()
    const id = previewManagerId(branch)
    assert.ok(canOpenBranchPreview(previewActor(state, id)))
    assert.deepEqual(readBranchWork(state, id).map(item => item.branch), [branch])
    assert.equal(readStaffActivity(state, id, branch).length, 1)
    assert.equal(readEmployeeManagement(state, id), undefined)
    for (const foreign of state.branches.filter(item => item.branch !== branch)) {
      assert.deepEqual(readStaffActivity(state, id, foreign.branch), [])
      for (const target of [foreign.branch, branch]) {
        const result = apply(state, id, { type: 'process-order', branch: target, id: foreign.orders[0].id })
        assert.equal(result.ok, false)
        assert.equal(result.state, state)
      }
    }
  })
}

test('Staff remain branch scoped and neither Staff nor customer fixture IDs can open or mutate the Manager preview', () => {
  const state = createBranchPreview()
  const staff = previewActor(state, previewStaffId)
  assert.ok(canReadBranch(staff, 'Talisay'))
  assert.equal(canReadBranch(staff, 'Silay'), false)
  for (const id of [previewStaffId, 'customer-one', 'customer-two']) {
    assert.equal(canOpenBranchPreview(previewActor(state, id)), false)
    assert.deepEqual(readBranchWork(state, id), [])
    assert.equal(readEmployeeManagement(state, id), undefined)
    assert.equal(apply(state, id, assignment(previewStaffId)).state, state)
    assert.equal(apply(state, id, { type: 'review-ticket', branch: 'Talisay', id: state.branches[1].tickets[0].id }).state, state)
  }
})

test('Manager order processing and receipt review preserve settlement and discrepancies', () => {
  let state = createBranchPreview()
  const branch = 'Bacolod'
  const id = previewManagerId(branch)
  const { orders, evidence } = readBranchWork(state, id)[0]
  const action = (type, record) => ({ type, branch, id: record.id })
  assert.equal(apply(state, id, action('process-order', orders[1])).ok, false)
  assert.equal(apply(state, id, action('verify-evidence', evidence[1])).ok, false)
  state = apply(state, id, action('verify-evidence', evidence[0])).state
  assert.equal(readBranchWork(state, id)[0].evidence[0].review, 'Facts verified')
  assert.equal(readBranchWork(state, id)[0].orders[1].payment, 'Evidence pending')
  assert.equal(apply(state, id, action('verify-evidence', evidence[0])).ok, false)
  state = apply(state, id, action('process-order', orders[0])).state
  assert.equal(readBranchWork(state, id)[0].orders[0].fulfillment, 'Processing')
  assert.equal(apply(state, id, action('process-order', orders[0])).ok, false)
})

test('branch operational actions record scoped work without posting inventory or financial changes', () => {
  let state = createBranchPreview()
  const branch = 'Silay'
  const id = previewManagerId(branch)
  const original = readBranchWork(state, id)[0]
  for (const type of ['review-ticket', 'escalate-ticket']) state = apply(state, id, { type, branch, id: original.tickets[0].id }).state
  for (const type of ['record-count', 'request-transfer', 'draft-purchase']) {
    const action = { type, branch, id: original.stock[0].id, units: 4, reason: 'Observed branch need' }
    assert.equal(apply(state, id, { ...action, units: -1 }).ok, false)
    const result = apply(state, id, action)
    assert.ok(result.ok)
    state = result.state
  }
  const work = readBranchWork(state, id)[0]
  assert.equal(work.tickets[0].status, 'Escalated')
  assert.equal(work.stock[0].count.units, 4)
  assert.equal(work.stock[0].onHand, original.stock[0].onHand)
  assert.equal(work.stock[0].held, original.stock[0].held)
  assert.equal(work.transfers.length, 1)
  assert.equal(work.drafts.length, 1)
  assert.equal(work.events.length, original.events.length + 5)
  for (const field of ['reconciliation', 'returnStatus', 'delivery', 'reservation']) assert.equal(work[field], original[field])
  for (const type of ['approve-refund', 'adjust-credit', 'approve-transfer', 'approve-purchase', 'approve-reconciliation', 'approve-restock']) {
    const result = apply(state, id, { type, id: 'any' })
    assert.equal(result.state, state)
    assert.match(result.message, /reserved for the Organization Administrator/)
  }
})

test('assignment changes validate one branch, prevent self-promotion, and apply deactivate/reassign privileges immediately', () => {
  let state = createBranchPreview()
  const manager = previewManagerId('Bacolod')
  for (const actor of [manager, previewStaffId]) assert.equal(apply(state, actor, assignment(actor)).ok, false)
  for (const options of [{ branch: '' }, { branch: 'Bacolod,Silay' }, { role: 'admin' }, { reason: '' }, { active: 1 }]) {
    assert.equal(apply(state, previewAdminId, assignment(manager, options)).state, state)
  }
  assert.equal(apply(state, previewAdminId, assignment(previewAdminId)).state, state)
  state = apply(state, previewAdminId, assignment(manager, { active: false })).state
  assert.equal(canOpenBranchPreview(previewActor(state, manager)), false)
  assert.deepEqual(readBranchWork(state, manager), [])
  state = apply(state, previewAdminId, assignment(manager)).state
  assert.deepEqual(readBranchWork(state, manager).map(item => item.branch), ['Silay'])
  state = apply(state, previewAdminId, assignment(previewStaffId)).state
  assert.deepEqual(readBranchWork(state, previewStaffId).map(item => item.branch), ['Silay'])
  const { history } = readEmployeeManagement(state, previewAdminId)
  assert.deepEqual(history.map(({ before, after }) => [before.role, before.branch, before.active, after.role, after.branch, after.active]), [
    ['manager', 'Bacolod', true, 'manager', 'Silay', false], ['manager', 'Silay', false, 'manager', 'Silay', true],
    ['staff', 'Talisay', true, 'manager', 'Silay', true],
  ])
  assert.ok(history.every(entry => entry.at === at && entry.actor === 'Fictional Organization Administrator' && entry.reason))
})
