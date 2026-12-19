import assert from 'node:assert/strict'
import test from 'node:test'
import { createBranchPreview, previewActor, previewAdminId, previewManagerId, previewStaffId, readBranchWork } from '../src/admin/branch-preview/preview.ts'
import { applyAccountCommand, applyMfaCommand, canEnterPreview, createMfaPreview, expirePreviewSession, factorStatus, fixtureCode, previewSessionDuration, refreshPreviewScope,
  requiresPreviewMfa, startPreviewSession } from '../src/admin/mfa-preview/state.ts'

const at = 1800000000000
const roster = createBranchPreview()
const admin = previewActor(roster, previewAdminId)
const staff = previewActor(roster, previewStaffId)
const manager = branch => previewActor(roster, previewManagerId(branch))
const command = (session, action, now = at) => applyMfaCommand(session, roster, action, now)
const started = session => command(session, { type: 'start' }).state
const verify = (session, code = fixtureCode) => command(session, { type: 'verify', code })
const administratorSession = () => startPreviewSession(createMfaPreview(), admin, at)

test('Administrator verification expires with the session and never carries into a new login', () => {
  const verified = verify(started(administratorSession())).state
  assert.equal(canEnterPreview(verified, admin), true)
  for (const closed of [
    expirePreviewSession(verified, at + previewSessionDuration),
    applyAccountCommand(verified, roster, { type: 'sign-out-all' }, at).state,
  ]) {
    assert.equal(canEnterPreview(closed, admin), false)
    const fresh = startPreviewSession(closed, admin, at + previewSessionDuration + 1)
    assert.equal(canEnterPreview(fresh, admin), false)
  }
})

test('fresh workspaces are signed out and the explicit fixture session has an absolute expiry', () => {
  const base = createMfaPreview()
  assert.equal(base.accountId, null)
  assert.equal(base.lifecycle.current, null)
  assert.equal(canEnterPreview(base, admin), false)
  assert.equal(canEnterPreview(base, staff), false)
  const active = startPreviewSession(base, staff, at)
  assert.equal(expirePreviewSession(active, at + previewSessionDuration - 1), active)
  const expired = expirePreviewSession(active, at + previewSessionDuration)
  assert.equal(expired.accountId, null)
  assert.equal(expired.lifecycle.sessions.find(row => row.id === active.lifecycle.current).status, 'expired')
})

test('only active Administrator and Manager fixture classes require privileged verification', () => {
  const base = createMfaPreview()
  for (const employee of [admin, ...['Bacolod', 'Silay', 'Talisay'].map(manager)]) {
    assert.equal(requiresPreviewMfa(employee), true)
    assert.equal(canEnterPreview(startPreviewSession(base, employee), employee), false)
  }
  assert.equal(requiresPreviewMfa(staff), false)
  assert.equal(requiresPreviewMfa(undefined), false)
  assert.equal(canEnterPreview(startPreviewSession(base, staff), staff), true)
  assert.equal(canEnterPreview(startPreviewSession(base), admin), false)
})

test('initial enrollment accepts only the exact fixture code during a valid challenge', () => {
  const base = administratorSession()
  assert.equal(verify(base).ok, false)
  const challenge = started(base)
  for (const code of ['', '12345', '1234567', ' 246810', 'abcdef', '２４６８１０']) {
    assert.match(verify(challenge, code).message, /exactly six digits/)
    assert.equal(verify(challenge, code).state, challenge)
  }
  const failure = verify(challenge, '111111')
  assert.equal(failure.ok, false)
  assert.equal(failure.state.events.at(-1).activity, 'Verification rejected')
  assert.equal(canEnterPreview(failure.state, admin), false)
  const enrolled = verify(failure.state)
  assert.ok(enrolled.ok)
  assert.equal(factorStatus(enrolled.state, admin.id), 'enrolled')
  assert.equal(canEnterPreview(enrolled.state, admin), true)
  assert.equal(verify(enrolled.state).ok, false)
  assert.doesNotMatch(JSON.stringify(enrolled.state), /111111|246810/)
})

test('expiry clears a challenge and fresh sessions cannot borrow earlier verification', () => {
  const first = started(administratorSession())
  const expired = command(first, { type: 'verify', code: fixtureCode }, at + 300000)
  assert.match(expired.message, /expired/)
  assert.equal(expired.state.challengeUntil, null)
  assert.equal(canEnterPreview(expired.state, admin), false)
  const verified = verify(started(expired.state)).state
  assert.equal(canEnterPreview(startPreviewSession(verified, admin), admin), false)
  assert.equal(canEnterPreview(verified, manager('Silay')), false)
  const ended = command(verified, { type: 'end-session' }).state
  assert.equal(ended.accountId, null)
  assert.equal(ended.events.at(-1).activity, 'Preview session ended')
})

test('verified Managers keep branch restrictions and changed or inactive assignments invalidate the session', () => {
  for (const branch of ['Bacolod', 'Silay', 'Talisay']) {
    const employee = manager(branch)
    const verified = verify(started(startPreviewSession(createMfaPreview(), employee, at))).state
    assert.equal(canEnterPreview(verified, employee), true)
    assert.deepEqual(readBranchWork(roster, employee.id).map(row => row.branch), [branch])
    for (const changed of [{ ...employee, branch: null }, { ...employee, active: false }, { ...employee, role: 'staff' }]) {
      assert.equal(canEnterPreview(verified, changed), false)
      const updated = { ...roster, employees: roster.employees.map(row => row.id === employee.id ? changed : row) }
      assert.equal(refreshPreviewScope(verified, updated).verified, false)
    }
  }
  const verified = verify(started(administratorSession())).state
  assert.equal(canEnterPreview(verified, admin), true)
  assert.equal(readBranchWork(roster, admin.id).length, 3)
})

test('Manager loss blocks challenge and self-approval until an independently verified Admin authorizes replacement', () => {
  const employee = manager('Bacolod')
  const base = startPreviewSession(createMfaPreview(), employee, at)
  const locked = command(base, { type: 'report-loss' }).state
  assert.equal(factorStatus(locked, employee.id), 'recovery-pending')
  assert.equal(canEnterPreview(locked, employee), false)
  assert.equal(command(locked, { type: 'start' }).ok, false)
  assert.equal(verify(locked).ok, false)
  const authorize = { type: 'authorize-replacement', accountId: employee.id }
  assert.equal(command(locked, authorize).ok, false)
  const adminSession = startPreviewSession(locked, admin)
  assert.equal(command(adminSession, authorize).ok, false)
  const replaced = command(verify(started(adminSession)).state, authorize)
  assert.ok(replaced.ok)
  assert.equal(factorStatus(replaced.state, employee.id), 'replacement-required')
  const fresh = startPreviewSession(replaced.state, employee)
  assert.equal(canEnterPreview(fresh, employee), false)
  assert.ok(canEnterPreview(verify(started(fresh)).state, employee))
})

test('loss of the sole Administrator fixture stays suspended and cannot be self-authorized', () => {
  const verified = verify(started(administratorSession())).state
  const locked = command(verified, { type: 'report-loss' }).state
  assert.equal(canEnterPreview(locked, admin), false)
  assert.equal(command(locked, { type: 'authorize-replacement', accountId: admin.id }).ok, false)
  assert.equal(verify(startPreviewSession(locked, admin)).ok, false)
})
