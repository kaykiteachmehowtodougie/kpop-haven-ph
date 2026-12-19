import { applyPreviewAction, previewActor, previewAdminId, type Employee, type PreviewAction, type PreviewState } from '../branch-preview/preview.ts'

const sessionStatuses = ['active', 'signed out', 'revoked', 'expired'] as const
type SessionStatus = typeof sessionStatuses[number]
export type FixtureSession = { id: string; accountId: string; device: string; browser: string; location: string;
  createdAt: number; lastActiveAt: number; status: SessionStatus }
export type Incident = { accountId: string; recordedBy: string; branch: Employee['branch']; scope: string; reason: string; at: number;
  passwordReset: boolean; mfaRequired: boolean; mfaVerified: boolean; review?: { actor: string; reason: string; at: number } }
type Assignment = { action: Extract<PreviewAction, { type: 'assign-employee' }>; at: string }
type PasswordFlow = { accountId: string; step: 'email-pending' | 'verified' | 'reset' }
const notificationKinds = ['New session', 'Password changed', 'MFA changed', 'Employee deactivated', 'Suspicious sign-in'] as const
type Notification = { accountId: string; kind: typeof notificationKinds[number]; detail: string; at: number }

export type Lifecycle = { current: string | null; sequence: number; sessions: FixtureSession[]; incidents: Incident[];
  password: PasswordFlow | null; notifications: Notification[]; assignments: Assignment[] }

export const emptyLifecycle = (): Lifecycle => ({ current: null, sequence: 0, sessions: [], incidents: [], password: null, notifications: [], assignments: [] })

export function notify(state: Lifecycle, accountId: string, kind: Notification['kind'], detail: string, at: number): Lifecycle {
  const older = new Set(state.notifications.filter(item => item.accountId === accountId).slice(0, -39))
  return { ...state, notifications: [...state.notifications.filter(item => !older.has(item)), { accountId, kind, detail, at }] }
}

export function endDevice(state: Lifecycle, accountId: string, status: Exclude<SessionStatus, 'active'>, all: boolean): Lifecycle {
  const affected = state.sessions.filter(row => row.accountId === accountId && row.status === 'active' && (all || row.id === state.current))
  return { ...state, current: affected.some(row => row.id === state.current) ? null : state.current,
    sessions: state.sessions.map(row => affected.includes(row) ? { ...row, status } : row) }
}

export function beginDevice(state: Lifecycle, accountId: string | null, at: number): Lifecycle {
  const current = state.sessions.find(row => row.id === state.current)
  const prior = current ? endDevice(state, current.accountId, 'signed out', false) : state
  if (!accountId) return prior
  const previous = prior.sessions.filter(row => row.accountId === accountId)
  const historical = new Set(previous.filter(row => row.id.startsWith('fixture-device-') && row.status !== 'active').slice(0, -14))
  const fixtureDevices: FixtureSession[] = previous.length ? [] : [
    { id: `${accountId}-phone`, accountId, device: 'Sample phone', browser: 'Mobile Safari', location: 'Negros Occidental · fixture',
      createdAt: at - 86400000, lastActiveAt: at - 3600000, status: 'active' },
    { id: `${accountId}-old`, accountId, device: 'Sample tablet', browser: 'Chrome', location: 'Western Visayas · fixture',
      createdAt: at - 172800000, lastActiveAt: at - 86400000, status: 'expired' },
  ]
  const id = `fixture-device-${prior.sequence + 1}`
  const row: FixtureSession = { id, accountId, device: 'Preview desktop', browser: 'Sample Chrome', location: 'Bacolod area · fixture',
    createdAt: at, lastActiveAt: at, status: 'active' }
  return notify({ ...prior, sequence: prior.sequence + 1, current: id,
    sessions: [...prior.sessions.filter(item => !historical.has(item)), ...fixtureDevices, row] }, accountId, 'New session', 'Fictional desktop session started.', at)
}

export function touchDevice(state: Lifecycle, at: number): Lifecycle {
  return { ...state, sessions: state.sessions.map(row => row.id === state.current && row.status === 'active' ? { ...row, lastActiveAt: at } : row) }
}

export function openIncident(state: Lifecycle, accountId: string) {
  return state.incidents.find(row => row.accountId === accountId && !row.review)
}

export function flagIncident(state: Lifecycle, actor: Employee, target: Employee, reason: string, at: number): Lifecycle {
  const revoked = endDevice(state, target.id, 'revoked', true)
  const incident: Incident = { accountId: target.id, recordedBy: actor.id, branch: target.branch,
    scope: target.role === 'manager' ? 'Assigned branch operational queues and stock summaries' : 'Assigned staff operational duties',
    reason, at, passwordReset: false, mfaRequired: target.role === 'manager', mfaVerified: false }
  return notify({ ...revoked, password: revoked.password?.accountId === target.id ? null : revoked.password,
    incidents: [...revoked.incidents, incident] }, target.id, 'Suspicious sign-in', 'Compromise report opened. Fixture sessions were revoked.', at)
}

export function updateIncident(state: Lifecycle, accountId: string, change: Partial<Pick<Incident, 'passwordReset' | 'mfaVerified' | 'review'>>): Lifecycle {
  const incident = openIncident(state, accountId)
  return { ...state, incidents: state.incidents.map(row => row === incident ? { ...row, ...change } : row) }
}

export function replayAssignments(state: PreviewState, actions: Assignment[]): PreviewState {
  return actions.reduce((current, { action, at }) => applyPreviewAction(current, previewAdminId, action, at).state, state)
}

export function loadLifecycle(raw: unknown, roster: PreviewState): Lifecycle {
  if (!raw || typeof raw !== 'object') return emptyLifecycle()
  const saved = raw as Partial<Lifecycle>
  const known = (id: string) => !!previewActor(roster, id)
  const date = (value: number) => Number.isFinite(value) && value >= 0 && value < 8640000000000000
  const sessions = Array.isArray(saved.sessions) ? saved.sessions.filter(row => row && known(row.accountId) &&
    typeof row.id === 'string' && typeof row.device === 'string' && typeof row.browser === 'string' && typeof row.location === 'string' &&
    sessionStatuses.includes(row.status) && date(row.createdAt) && date(row.lastActiveAt)) : []
  const incidents = Array.isArray(saved.incidents) ? saved.incidents.filter(row => row && known(row.accountId) && row.recordedBy === previewAdminId &&
    date(row.at) && typeof row.reason === 'string' && typeof row.scope === 'string' && typeof row.passwordReset === 'boolean' &&
    typeof row.mfaRequired === 'boolean' && typeof row.mfaVerified === 'boolean' &&
    (!row.review || (row.review.actor === previewAdminId && typeof row.review.reason === 'string' && date(row.review.at)))) : []
  const password = saved.password && known(saved.password.accountId) && ['email-pending', 'verified', 'reset'].includes(saved.password.step) ? saved.password : null
  const notifications = Array.isArray(saved.notifications) ? saved.notifications.filter(row => row && known(row.accountId) &&
    notificationKinds.includes(row.kind) && typeof row.detail === 'string' && date(row.at)) : []
  const assignments = Array.isArray(saved.assignments) ? saved.assignments.filter(row => row && row.action?.type === 'assign-employee' &&
    known(row.action.id) && typeof row.action.reason === 'string' && typeof row.at === 'string' && Number.isFinite(Date.parse(row.at))) : []
  return { current: sessions.some(row => row.id === saved.current && row.status === 'active') ? saved.current ?? null : null,
    sequence: Math.max(0, ...sessions.map(row => /^fixture-device-(\d+)$/.test(row.id) ? Number(row.id.slice(15)) || 0 : 0)),
    sessions, incidents, password, notifications, assignments }
}
