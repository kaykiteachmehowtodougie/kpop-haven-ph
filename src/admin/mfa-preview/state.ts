import { previewActor, previewManagerId, type Employee, type PreviewState } from '../branch-preview/preview.ts'
import { beginDevice, emptyLifecycle, endDevice, flagIncident, loadLifecycle, notify, openIncident, replayAssignments,
  touchDevice, updateIncident, type Lifecycle } from './lifecycle.ts'

export const fixtureCode = '246810'
const challengeDuration = 5 * 60 * 1000
export const previewSessionDuration = 8 * 60 * 60 * 1000
const storageKey = 'kph-fictional-mfa-v1'
const factorStatuses = ['unenrolled', 'enrolled', 'recovery-pending', 'replacement-required'] as const
type FactorStatus = typeof factorStatuses[number]
const activities = ['Challenge started', 'Verification rejected', 'Challenge expired', 'Authenticator enrolled',
  'Verification passed', 'Lost authenticator reported', 'Authenticator replacement required', 'Replacement authorized',
  'Replacement denied', 'Replacement verified', 'Preview session ended'] as const
type Activity = typeof activities[number]
type SecurityEvent = { subject: string; actor: string; activity: Activity; at: number }

export type MfaPreview = {
  accountId: string | null
  signedInAt?: number
  scope: string | null
  verified: boolean
  challengeUntil: number | null
  factors: Record<string, FactorStatus>
  events: SecurityEvent[]
  lifecycle: Lifecycle
}

export type MfaCommand = { type: 'start' } | { type: 'report-loss' } | { type: 'end-session' }
  | { type: 'verify'; code: string }
  | { type: 'authorize-replacement' | 'deny-replacement'; accountId: string }

export type AccountCommand = { type: 'sign-out-all' | 'expire-session' }
  | { type: 'request-reset' | 'verify-email' | 'complete-reset'; accountId: string }
  | { type: 'record-incident' | 'review-incident'; accountId: string; reason: string }

const result = (state: MfaPreview, ok: boolean, message: string) => ({ state, ok, message })

export function requiresPreviewMfa(employee?: Employee) {
  return employee?.role === 'admin' || employee?.role === 'manager'
}

function activeScope(employee?: Employee) {
  if (!employee?.active || (employee.role !== 'admin' && !employee.branch)) return null
  return JSON.stringify([employee.id, employee.role, employee.branch])
}

export function startPreviewSession(state: MfaPreview, employee?: Employee, now = Date.now()): MfaPreview {
  const scope = activeScope(employee)
  const accountId = scope && employee ? employee.id : null
  return { ...state, accountId, signedInAt: accountId ? now : undefined, scope, verified: false, challengeUntil: null,
    lifecycle: beginDevice(state.lifecycle, accountId, now) }
}

export function createMfaPreview(): MfaPreview {
  return { accountId: null, scope: null, verified: false, challengeUntil: null, events: [], lifecycle: emptyLifecycle(), factors: {
    [previewManagerId('Bacolod')]: 'enrolled', [previewManagerId('Talisay')]: 'enrolled',
  } }
}

export function expirePreviewSession(state: MfaPreview, now = Date.now()) {
  if (!state.accountId || state.signedInAt === undefined || now - state.signedInAt < previewSessionDuration) return state
  const lifecycle = endDevice(state.lifecycle, state.accountId, 'expired', false)
  return startPreviewSession({ ...state, lifecycle }, undefined, now)
}

export function factorStatus(state: MfaPreview, id: string): FactorStatus {
  return Object.hasOwn(state.factors, id) ? state.factors[id] : 'unenrolled'
}

export function canEnterPreview(state: MfaPreview, employee?: Employee) {
  const scope = activeScope(employee)
  return Boolean(employee && scope && state.accountId === employee.id && state.scope === scope &&
    !openIncident(state.lifecycle, employee.id) && hasCurrentDevice(state, employee.id) &&
    (!requiresPreviewMfa(employee) || (state.verified && factorStatus(state, employee.id) === 'enrolled')))
}

function hasCurrentDevice(state: MfaPreview, accountId: string) {
  return state.lifecycle.sessions.some(row => row.id === state.lifecycle.current && row.accountId === accountId && row.status === 'active')
}

export function refreshPreviewScope(state: MfaPreview, roster: PreviewState) {
  if (!state.accountId) return state
  const employee = previewActor(roster, state.accountId)
  return state.scope && state.scope === activeScope(employee) ? state : startPreviewSession(state)
}

function record(state: MfaPreview, subject: string, actor: string, activity: Activity, at: number): MfaPreview {
  const older = new Set(state.events.filter(event => event.subject === subject).slice(0, -29))
  return { ...state, events: [...state.events.filter(event => !older.has(event)), { subject, actor, activity, at }] }
}

export function applyMfaCommand(state: MfaPreview, roster: PreviewState, command: MfaCommand, now: number) {
  const actor = state.accountId ? previewActor(roster, state.accountId) : undefined
  if (command.type === 'end-session') {
    const next = startPreviewSession(state, undefined, now)
    return result(actor ? record(next, actor.id, actor.id, 'Preview session ended', now) : next, true, 'Fictional session ended.')
  }
  if (!actor || !state.scope || activeScope(actor) !== state.scope || !requiresPreviewMfa(actor) || !hasCurrentDevice(state, actor.id)) {
    return result(state, false, 'Choose an active privileged fixture at the preview login.')
  }

  const status = factorStatus(state, actor.id)
  const log = (next: MfaPreview, activity: Activity) => record(next, actor.id, actor.id, activity, now)
  if (command.type === 'authorize-replacement' || command.type === 'deny-replacement') {
    const target = previewActor(roster, command.accountId)
    if (actor.role !== 'admin' || !canEnterPreview(state, actor) || !target?.active || !target.branch ||
      target.role !== 'manager' || target.id === actor.id || factorStatus(state, target.id) !== 'recovery-pending') {
      return result(state, false, 'A verified Administrator must authorize replacement for an active Manager with a pending request.')
    }
    if (command.type === 'deny-replacement') return result(record(state, target.id, actor.id, 'Replacement denied', now), true, 'Fictional replacement denied. The account stays suspended.')
    const incident = openIncident(state.lifecycle, target.id)
    if (incident && !incident.passwordReset) return result(state, false, 'Complete the simulated password reset before approving replacement.')
    const next = { ...state, factors: { ...state.factors, [target.id]: 'replacement-required' as const },
      lifecycle: notify(state.lifecycle, target.id, 'MFA changed', 'Authenticator replacement authorized.', now) }
    return result(record(next, target.id, actor.id, 'Replacement authorized', now), true, 'Fictional replacement authorized. The Manager still needs to enroll and verify.')
  }
  if (command.type === 'report-loss') {
    if (status !== 'enrolled') return result(state, false, 'An enrolled fictional authenticator is required to report a loss.')
    const next = { ...state, verified: false, challengeUntil: null, factors: { ...state.factors, [actor.id]: 'recovery-pending' as const },
      lifecycle: notify(state.lifecycle, actor.id, 'MFA changed', 'Lost authenticator reported.', now) }
    return result(log(next, 'Lost authenticator reported'), true, 'Recovery request recorded. Workspace access is suspended.')
  }
  if (status === 'recovery-pending') return result(state, false, 'Workspace access is suspended pending an independent recovery review.')
  const incident = openIncident(state.lifecycle, actor.id)
  if (incident && (!incident.passwordReset || status !== 'replacement-required')) {
    return result(state, false, 'Only an authorized replacement challenge can proceed during incident containment.')
  }
  if (command.type === 'start') {
    if (state.verified) return result(state, false, 'This fictional session is already verified.')
    return result(log({ ...state, challengeUntil: now + challengeDuration }, 'Challenge started'), true, '')
  }
  if (state.verified || state.challengeUntil === null) return result(state, false, 'Start a new fictional challenge before verifying.')
  if (state.challengeUntil <= now) {
    return result(log({ ...state, challengeUntil: null }, 'Challenge expired'), false, 'The challenge expired. Start a new challenge.')
  }
  if (command.type !== 'verify') return result(state, false, 'Choose a verification action.')
  if (!/^[0-9]{6}$/.test(command.code)) return result(state, false, 'Enter exactly six digits.')
  if (command.code !== fixtureCode) return result(log({ ...state,
    lifecycle: notify(state.lifecycle, actor.id, 'Suspicious sign-in', 'A fictional verification code was rejected.', now) }, 'Verification rejected'), false, 'That code does not match the fictional authenticator. Try again.')

  let lifecycle = touchDevice(state.lifecycle, now)
  if (status !== 'enrolled') lifecycle = notify(lifecycle, actor.id, 'MFA changed', 'Fictional authenticator enrollment verified.', now)
  if (incident) lifecycle = updateIncident(lifecycle, actor.id, { mfaVerified: true })
  const next = { ...state, verified: true, challengeUntil: null, lifecycle, factors: { ...state.factors, [actor.id]: 'enrolled' as const } }
  return result(log(next, status === 'replacement-required' ? 'Replacement verified' : status === 'enrolled' ? 'Verification passed' : 'Authenticator enrolled'),
    true, incident ? 'Replacement verified. The incident still requires Administrator review.' : 'Fictional verification complete.')
}

export function applyAccountCommand(state: MfaPreview, roster: PreviewState, command: AccountCommand, now: number) {
  const actor = state.accountId ? previewActor(roster, state.accountId) : undefined
  const allowed = canEnterPreview(state, actor)
  const lifecycle = state.lifecycle
  if (command.type === 'sign-out-all' || command.type === 'expire-session') {
    if (!actor || !allowed) return result(state, false, 'Open an active workspace session to manage fictional devices.')
    const all = command.type === 'sign-out-all'
    const ended = endDevice(lifecycle, actor.id, all ? 'revoked' : 'expired', all)
    const next = startPreviewSession({ ...state, lifecycle: ended }, undefined, now)
    return result(record(next, actor.id, actor.id, 'Preview session ended', now), true, all ? 'All fictional sessions revoked.' : 'Current fictional session expired.')
  }
  const target = 'accountId' in command ? previewActor(roster, command.accountId) : undefined
  if (!target?.active) return result(state, false, 'Choose an active fictional account.')

  if (command.type === 'record-incident' || command.type === 'review-incident') {
    const reason = command.reason.trim()
    if (!allowed || actor?.role !== 'admin' || target.role === 'admin' || target.id === actor.id || !reason || reason.length > 180) {
      return result(state, false, 'A verified Administrator must select another active employee and provide a reason.')
    }
    const incident = openIncident(lifecycle, target.id)
    if (command.type === 'record-incident') {
      if (incident) return result(state, false, 'An open incident already exists for this employee.')
      const next = { ...state, lifecycle: flagIncident(lifecycle, actor, target, reason, now),
        factors: target.role === 'manager' ? { ...state.factors, [target.id]: 'recovery-pending' as const } : state.factors }
      return result(target.role === 'manager' ? record(next, target.id, actor.id, 'Authenticator replacement required', now) : next,
        true, 'Incident recorded. Workspace access is suspended and all fictional sessions were revoked.')
    }
    if (!incident?.passwordReset || (incident.mfaRequired && !incident.mfaVerified)) return result(state, false, 'Required password and MFA recovery must finish before review.')
    const reviewed = updateIncident(lifecycle, target.id, { review: { actor: actor.id, reason, at: now } })
    return result({ ...state, lifecycle: endDevice(reviewed, target.id, 'revoked', true) }, true, 'Post-incident review recorded. The employee can start a fresh sign-in.')
  }

  if (command.type === 'request-reset') {
    return result({ ...state, lifecycle: { ...lifecycle, password: { accountId: target.id, step: 'email-pending' } } }, true, 'Fictional verification message prepared. No message was sent.')
  }
  const flow = lifecycle.password
  if (flow?.accountId !== target.id) return result(state, false, 'Start recovery for this account before continuing.')
  if (command.type === 'verify-email' && flow.step === 'email-pending') {
    return result({ ...state, lifecycle: { ...lifecycle, password: { ...flow, step: 'verified' } } }, true, 'Fictional email verified.')
  }
  if (command.type !== 'complete-reset' || flow.step !== 'verified') return result(state, false, 'Complete fictional email verification first.')
  const revoked = endDevice(lifecycle, target.id, 'revoked', true)
  const reset = notify(updateIncident({ ...revoked, password: { ...flow, step: 'reset' } }, target.id, { passwordReset: true }),
    target.id, 'Password changed', 'Fictional password reset recorded. Prior preview sessions revoked.', now)
  const next = { ...state, lifecycle: reset }
  return result(actor?.id === target.id ? startPreviewSession(next, undefined, now) : next, true, 'Simulated reset complete. Start a new sign-in. Existing MFA requirements still apply.')
}

export function loadMfaPreview(roster: PreviewState): MfaPreview {
  const initial = createMfaPreview()
  try {
    const raw = sessionStorage.getItem(storageKey)
    if (!raw) return initial
    const saved: Partial<MfaPreview> | null = JSON.parse(raw)
    if (!saved || !Array.isArray(saved.events) || !saved.factors || typeof saved.factors !== 'object') return initial
    const known = new Set(roster.employees.map(employee => employee.id))
    const factors = { ...initial.factors, ...Object.fromEntries(Object.entries(saved.factors)
      .filter(([id, status]) => known.has(id) && factorStatuses.includes(status))) }
    const events = saved.events.filter(event => event && known.has(event.actor) && known.has(event.subject) &&
      activities.includes(event.activity) && Number.isFinite(event.at))
      .map(({ actor, subject, activity, at }) => ({ actor, subject, activity, at }))
    const lifecycle = loadLifecycle(saved.lifecycle, roster)
    const employee = typeof saved.accountId === 'string' ? previewActor(replayAssignments(roster, lifecycle.assignments), saved.accountId) : undefined
    const base = { ...initial, factors, events, lifecycle }
    const scope = activeScope(employee)
    if (!employee || !scope) return startPreviewSession(base)
    if (saved.scope !== scope || typeof saved.signedInAt !== 'number' ||
      !Number.isFinite(saved.signedInAt) || saved.signedInAt > Date.now()) return startPreviewSession(base)
    const session = { ...base, accountId: employee.id, scope, signedInAt: saved.signedInAt }
    if (!hasCurrentDevice(session, employee.id)) return startPreviewSession(session)
    return expirePreviewSession({ ...session, verified: saved.verified === true && factorStatus(session, employee.id) === 'enrolled',
      challengeUntil: typeof saved.challengeUntil === 'number' && Number.isFinite(saved.challengeUntil) ? saved.challengeUntil : null })
  } catch { return initial }
}

export function saveMfaPreview(state: MfaPreview) {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(state))
    sessionStorage.removeItem('kph-fictional-manager-session')
  } catch { /* The fictional preview remains usable in memory. */ }
}
