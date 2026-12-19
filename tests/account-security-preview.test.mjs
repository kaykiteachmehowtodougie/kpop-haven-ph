import assert from 'node:assert/strict'
import test from 'node:test'
import { applyPreviewAction, createBranchPreview, previewActor, previewAdminId, previewManagerId, previewStaffId } from '../src/admin/branch-preview/preview.ts'
import { applyAccountCommand, applyMfaCommand, canEnterPreview, createMfaPreview, factorStatus,
  fixtureCode, startPreviewSession } from '../src/admin/mfa-preview/state.ts'
import { endDevice, openIncident, replayAssignments } from '../src/admin/mfa-preview/lifecycle.ts'

const roster = createBranchPreview()
const admin = previewActor(roster, previewAdminId)
const manager = previewActor(roster, previewManagerId('Bacolod'))
const staff = previewActor(roster, previewStaffId)
const at = 1800000000000
const initial = () => startPreviewSession(createMfaPreview(), admin, at)
const select = (state, actor) => startPreviewSession(state, actor, at)
const action = (state, command) => applyAccountCommand(state, roster, command, at)
const factor = (state, command) => applyMfaCommand(state, roster, command, at)
const verify = (state) => factor(factor(state, { type: 'start' }).state, { type: 'verify', code: fixtureCode })
const incidentCommand = { type: 'record-incident', accountId: manager.id, reason: 'Fictional device loss' }
const reset = (state, accountId) => ['request-reset', 'verify-email', 'complete-reset'].reduce((current, type) => {
  const update = action(current, { type, accountId })
  assert.ok(update.ok, update.message)
  return update.state
}, state)

test('fictional sessions expose labels and times, and expiry or all-device revocation blocks the old session', () => {
  const first = select(initial(), staff)
  const own = (state) => state.lifecycle.sessions.filter(item => item.accountId === staff.id)
  assert.equal(own(first).filter(item => item.status === 'active').length, 2)
  assert.ok(own(first).every(item => item.location.includes('fixture') && item.device && item.browser && item.lastActiveAt >= item.createdAt))
  const expired = action(first, { type: 'expire-session' }).state
  assert.equal(expired.lifecycle.current, null)
  assert.equal(canEnterPreview(expired, staff), false)
  assert.equal(own(expired).find(row => row.id === first.lifecycle.current).status, 'expired')
  assert.equal(own(expired).filter(item => item.status === 'active').length, 1)
  const active = select(expired, staff)
  const currentOut = factor(active, { type: 'end-session' }).state
  assert.equal(own(currentOut).find(row => row.id === active.lifecycle.current).status, 'signed out')
  assert.equal(own(currentOut).filter(row => row.status === 'active').length, 1)
  const allOut = action(select(currentOut, staff), { type: 'sign-out-all' }).state
  assert.equal(own(allOut).filter(row => row.status === 'active').length, 0)
  assert.ok(allOut.lifecycle.sessions.some(row => row.accountId === admin.id && row.status === 'active'))
  let afterManySignIns = allOut
  for (let index = 0; index < 20; index++) afterManySignIns = select(afterManySignIns, staff)
  assert.ok(own(afterManySignIns).some(row => row.device === 'Sample phone' && row.status === 'revoked'))
})

test('password recovery binds the verified fictional inbox to one account, revokes sessions, and preserves MFA', () => {
  const first = verify(select(initial(), manager)).state
  const requested = action(first, { type: 'request-reset', accountId: manager.id }).state
  assert.equal(action(requested, { type: 'verify-email', accountId: staff.id }).ok, false)
  assert.equal(action(requested, { type: 'complete-reset', accountId: manager.id }).ok, false)
  const updated = reset(requested, manager.id)
  assert.equal(factorStatus(updated, manager.id), 'enrolled')
  assert.equal(updated.accountId, null)
  assert.equal(canEnterPreview(updated, manager), false)
  assert.ok(updated.lifecycle.notifications.some(item => item.accountId === manager.id && item.kind === 'Password changed'))
  assert.equal(canEnterPreview(select(updated, manager), manager), false)
  assert.ok(canEnterPreview(verify(select(updated, manager)).state, manager))
})

test('only verified Admin can record and review an incident, with branch footprint captured and sessions revoked', () => {
  let state = select(initial(), staff)
  assert.equal(action(state, incidentCommand).ok, false)
  state = select(state, admin)
  assert.equal(action(state, incidentCommand).ok, false)
  state = select(select(state, manager), admin)
  state = verify(state).state
  assert.equal(action(state, { ...incidentCommand, accountId: admin.id }).ok, false)
  const contained = action(state, incidentCommand)
  assert.ok(contained.ok)
  const incident = openIncident(contained.state.lifecycle, manager.id)
  assert.equal(incident.branch, 'Bacolod')
  assert.match(incident.scope, /Assigned branch/)
  assert.equal(contained.state.events.at(-1).activity, 'Authenticator replacement required')
  assert.ok(contained.state.lifecycle.sessions.filter(item => item.accountId === manager.id).every(item => item.status !== 'active'))
  assert.equal(action(contained.state, incidentCommand).ok, false)
  assert.equal(action(contained.state, { ...incidentCommand, type: 'review-incident' }).ok, false)
})

test('Manager containment requires password reset, replacement authorization, verification and independent review', () => {
  let state = action(verify(initial()).state, incidentCommand).state
  const approval = { type: 'authorize-replacement', accountId: manager.id }
  assert.equal(factor(state, approval).ok, false)
  const denied = factor(state, { ...approval, type: 'deny-replacement' })
  assert.equal(denied.state.events.at(-1).activity, 'Replacement denied')
  assert.equal(factorStatus(denied.state, manager.id), 'recovery-pending')
  state = reset(denied.state, manager.id)
  assert.equal(factorStatus(state, manager.id), 'recovery-pending')
  state = factor(state, approval).state
  assert.equal(factorStatus(state, manager.id), 'replacement-required')
  state = verify(select(state, manager)).state
  assert.equal(state.events.at(-1).activity, 'Replacement verified')
  assert.equal(openIncident(state.lifecycle, manager.id).mfaVerified, true)
  assert.equal(canEnterPreview(state, manager), false)
  const review = { ...incidentCommand, type: 'review-incident', reason: 'Reset and replacement confirmed' }
  assert.equal(action(state, review).ok, false)
  state = action(verify(select(state, admin)).state, review).state
  assert.equal(openIncident(state.lifecycle, manager.id), undefined)
  assert.equal(state.lifecycle.incidents.at(-1).review.reason, review.reason)
  assert.equal(canEnterPreview(select(state, manager), manager), false)
  assert.equal(canEnterPreview(verify(select(state, manager)).state, manager), true)
})

test('Staff containment requires independent review after reset and retains ordinary Staff authentication', () => {
  const first = action(verify(initial()).state, { ...incidentCommand, accountId: staff.id }).state
  const resetState = reset(first, staff.id)
  assert.equal(canEnterPreview(select(resetState, staff), staff), false)
  const reviewed = action(resetState, { ...incidentCommand, type: 'review-incident', accountId: staff.id, reason: 'Confirmed fixture reset' })
  assert.ok(reviewed.ok)
  assert.equal(canEnterPreview(select(reviewed.state, staff), staff), true)
})

test('assignment replay preserves reasons and rejects unauthorized role escalation, with old device records revoked', () => {
  const atIso = new Date(at).toISOString()
  const assignment = { type: 'assign-employee', id: manager.id, branch: 'Silay', role: 'manager', active: false, reason: 'Fictional offboarding' }
  const rejected = applyPreviewAction(roster, manager.id, assignment, atIso)
  assert.equal(rejected.ok, false)
  const changed = replayAssignments(roster, [{ action: assignment, at: atIso }, { action: { ...assignment, role: 'admin' }, at: atIso }])
  assert.equal(changed.assignmentHistory.length, 1)
  assert.equal(changed.assignmentHistory[0].reason, assignment.reason)
  const employee = previewActor(changed, manager.id)
  assert.equal(employee.branch, 'Silay')
  assert.equal(employee.active, false)
  const state = verify(select(initial(), manager)).state
  assert.equal(canEnterPreview(state, employee), false)
  assert.equal(canEnterPreview({ ...state, lifecycle: endDevice(state.lifecycle, manager.id, 'revoked', true) }, manager), false)
})
