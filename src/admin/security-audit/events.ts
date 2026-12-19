import { branches, type Branch } from '../model.ts'

export const auditActions = {
  'Sign in': 'Identity', 'MFA challenge': 'Identity', 'MFA enrollment': 'Identity', 'MFA recovery': 'Identity',
  'Password recovery': 'Identity', 'Session revocation': 'Identity', 'Session expiry': 'Identity',
  'Employee assignment': 'Employees', 'Employee activation': 'Employees', 'Incident review': 'Security',
  'Unauthorized operation': 'Authorization', 'Payment verification': 'Finance', 'Refund approval': 'Finance',
  'Store credit adjustment': 'Finance', 'Reconciliation approval': 'Finance', 'Stock transfer approval': 'Inventory',
  'Purchase order approval': 'Inventory', 'Inventory adjustment': 'Inventory', 'Return inspection': 'Fulfillment',
  'Return restocking': 'Fulfillment', 'Shipping configuration': 'Fulfillment', 'Sensitive report access': 'Reporting',
  'Report export': 'Reporting', 'Audit access': 'Reporting', 'Security configuration': 'Security', 'Emergency access review': 'Security',
  'Branch operation': 'Operations',
} as const
export type AuditAction = keyof typeof auditActions
export type AuditActor = { id: string; role: 'guest' | 'customer' | 'staff' | 'manager' | 'admin'; branch: Branch | null }
type AuditValue = number | 'active' | 'inactive' | 'staff' | 'manager' | 'admin' | Branch
export type AuditDraft = { key: string; at: number; actor: AuditActor; action: AuditAction; ok: boolean;
  target?: string; before?: readonly AuditValue[]; after?: readonly AuditValue[]; reason?: 'scope' | 'precondition' | 'fixture-review' }
export type AuditEvent = Omit<AuditDraft, 'key'> & { reference: string; correlation: string; category: (typeof auditActions)[AuditAction] }
type AuditJournal = { sequence: number; events: AuditEvent[] }

export const anonymousAuditActor: AuditActor = { id: 'guest', role: 'guest', branch: null }
export const auditStorageKey = 'kph-fictional-security-audit-v1'
const labels = ['active', 'inactive', 'staff', 'manager', 'admin', ...branches]
const safeTarget = /^(?:BM-|PAY-DEMO-|REC-ORDER-|RES-DEMO-|EX-DEMO-|DEMO-|preview-(?:staff|manager)-)[A-Za-z0-9-]{1,40}$/

function values(input?: readonly AuditValue[]) {
  return input?.filter(value => typeof value === 'number' ? Number.isSafeInteger(value) : labels.includes(value)).slice(0, 4)
}

export function recordAudit(journal: AuditJournal, draft: AuditDraft): AuditJournal {
  const correlation = draft.key
  if (!/^[a-z0-9-]{1,80}$/i.test(correlation) || !Object.hasOwn(auditActions, draft.action) ||
    !Number.isFinite(draft.at) || journal.events.some(item => item.correlation === correlation)) return journal
  const sequence = journal.sequence + 1
  const { role, branch, id } = draft.actor
  const actorId = /^preview-(?:administrator|(?:staff|manager)-(?:bacolod|silay|talisay))$/.test(id) ? id : role === 'customer' ? 'customer-fixture' : 'guest'
  const event: AuditEvent = { reference: `SEC-${String(sequence).padStart(5, '0')}`, correlation, category: auditActions[draft.action],
    actor: { id: actorId, role, branch: branch && branches.includes(branch) ? branch : null }, at: draft.at, action: draft.action, ok: draft.ok,
    target: draft.ok && draft.target && safeTarget.test(draft.target) ? draft.target : undefined,
    before: draft.ok ? values(draft.before) : undefined, after: draft.ok ? values(draft.after) : undefined,
    reason: draft.reason && ['scope', 'precondition', 'fixture-review'].includes(draft.reason) ? draft.reason : undefined }
  return { sequence, events: [...journal.events.slice(-499), event] }
}

export function orderedAudit(events: readonly AuditEvent[]) {
  return [...events].sort((a, b) => b.at - a.at || Number(b.reference.slice(4)) - Number(a.reference.slice(4)))
}

function loadJournal(): AuditJournal {
  const empty = { sequence: 0, events: [] }
  try {
    const input = JSON.parse(sessionStorage.getItem(auditStorageKey) ?? 'null') as AuditJournal | null
    if (!input || !Number.isSafeInteger(input.sequence) || !Array.isArray(input.events)) return empty
    const events = input.events.slice(-500).flatMap(item => {
      if (!item?.actor || !/^SEC-\d+$/.test(item.reference) || typeof item.correlation !== 'string' ||
        typeof item.ok !== 'boolean' || !['guest', 'customer', 'staff', 'manager', 'admin'].includes(item.actor.role)) return []
      return recordAudit({ sequence: Number(item.reference.slice(4)) - 1, events: [] }, {
        ...item, key: item.correlation, target: typeof item.target === 'string' ? item.target : undefined,
        before: Array.isArray(item.before) ? item.before : undefined, after: Array.isArray(item.after) ? item.after : undefined,
      }).events
    })
    return { sequence: Math.max(input.sequence, ...events.map(item => Number(item.reference.slice(4)))), events }
  } catch { return empty }
}

let journal: AuditJournal = loadJournal()
const listeners = new Set<() => void>()
let operator: AuditActor | undefined

export function attachAuditActor(actor: AuditActor) {
  operator = actor
  return () => { if (operator === actor) operator = undefined }
}

export function commitAudit(draft: AuditDraft) {
  if (typeof window === 'undefined') return
  const next = recordAudit(journal, draft)
  if (next === journal) return
  journal = next
  try { sessionStorage.setItem(auditStorageKey, JSON.stringify(journal)) } catch { /* Keep the current preview history in memory. */ }
  listeners.forEach(listener => listener())
}

export const auditSnapshot = () => journal.events
export function subscribeAudit(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function auditFixtureAction(action: AuditAction, ok: boolean, target?: string, reason?: AuditDraft['reason'], change?: Pick<AuditDraft, 'before' | 'after'>) {
  if (operator) commitAudit({ key: crypto.randomUUID(), at: Date.now(), actor: operator, action, ok, target, reason, ...change })
}

export function auditedPreview<T extends object>(service: T, methods: Partial<Record<keyof T, AuditAction | ((args: unknown[]) => AuditAction | undefined)>>): T {
  return new Proxy(service, { get(target, key, receiver) {
    const method = Reflect.get(target, key, receiver)
    const rule: AuditAction | ((args: unknown[]) => AuditAction | undefined) | undefined = methods[key as keyof T]
    if (!rule || typeof method !== 'function') return method
    return (...args: unknown[]) => {
      const actor = operator
      const action = typeof rule === 'function' ? rule(args) : rule
      const key = actor && action ? crypto.randomUUID() : ''
      const write = (ok: boolean) => {
        if (key && action) commitAudit({ key, at: Date.now(), actor: actor ?? anonymousAuditActor, action, ok,
          target: typeof args[1] === 'string' ? args[1] : undefined, reason: ok ? undefined : 'precondition' })
      }
      try {
        if (typeof window !== 'undefined' && action) {
          const viewer = args[0]
          const claimedRole = typeof viewer === 'string' ? viewer : viewer && typeof viewer === 'object' && 'role' in viewer ? viewer.role : undefined
          if (!actor || (claimedRole && claimedRole !== actor.role) ||
            (actor.role === 'staff' && viewer && typeof viewer === 'object' && 'branch' in viewer && viewer.branch !== actor.branch)) {
            commitAudit({ key: key || crypto.randomUUID(), at: Date.now(), actor: actor ?? anonymousAuditActor, action, ok: false, reason: 'scope' })
            throw new Error('This fictional session is not authorized for that operation.')
          }
        }
        const output: unknown = Reflect.apply(method, target, args)
        if (output instanceof Promise) return output.then(value => { write(true); return value }, error => { write(false); throw error })
        write(true)
        return output
      } catch (error) { write(false); throw error }
    }
  } })
}
