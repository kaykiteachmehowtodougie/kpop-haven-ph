import { useEffect, useState, useSyncExternalStore } from 'react'
import { Outlet } from 'react-router'
import { useCatalogWorkspace } from './catalog/useCatalogWorkspace'
import { adminContext } from './context'
import { demoCustomers, demoProducts, demoVouchers } from './demo'
import { changePreviewOrders, changePreviewStock, readPreviewOrders, readPreviewStock, subscribePreviewOrders } from '../features/checkout/preview-orders'
import { branches, type Role } from './model'
import { useAuth } from '../services/auth-context'
import { applyPreviewAction, createBranchPreview, previewActor,
  readBranchWork, readEmployeeManagement, readStaffActivity, type PreviewAction, type PreviewResult } from './branch-preview/preview'
import { syncPreorderCatalog } from '../features/preorders/store'
import { applyAccountCommand, applyMfaCommand, canEnterPreview, expirePreviewSession, factorStatus, loadMfaPreview, previewSessionDuration, refreshPreviewScope, requiresPreviewMfa,
  saveMfaPreview, startPreviewSession, type AccountCommand, type MfaCommand, type MfaPreview } from './mfa-preview/state'
import { endDevice, notify, openIncident, replayAssignments, touchDevice } from './mfa-preview/lifecycle'
import { anonymousAuditActor, attachAuditActor, commitAudit, type AuditAction, type AuditDraft } from './security-audit/events'
import { mergeScopedRows } from './security-audit/authorization'
import type { Order, StockRow } from './model'
import type { Employee } from './branch-preview/preview'

type BranchSession = {
  state: ReturnType<typeof createBranchPreview>
  mfa: MfaPreview
  result?: Pick<PreviewResult, 'ok' | 'message'>
  securityResult?: Pick<PreviewResult, 'ok' | 'message'>
  audit?: AuditDraft[]
}

function auditActor(account?: Employee) {
  return account ? { id: account.id, branch: account.branch, role: account.role } : anonymousAuditActor
}

function withAudit(current: BranchSession, event: AuditDraft): BranchSession {
  return { ...current, audit: [...(current.audit ?? []).slice(-63), event] }
}

function AdminStateProvider({ workspaceRole, scope, loadCatalog = false }: { workspaceRole?: Role; scope?: string[]; loadCatalog?: boolean }) {
  const connected = workspaceRole != null
  const [branchSession, setBranchSession] = useState<BranchSession | undefined>(() => {
    if (connected) return
    const state = createBranchPreview()
    const mfa = loadMfaPreview(state)
    return { state: replayAssignments(state, mfa.lifecycle.assignments), mfa }
  })
  const previewState = branchSession?.state
  const mfa = branchSession?.mfa
  const actorId = mfa?.accountId ?? ''
  const actor = previewState && previewActor(previewState, actorId)
  const entryAllowed = !!mfa && canEnterPreview(mfa, actor)
  const role = workspaceRole ?? (actor?.role === 'admin' ? 'admin' : 'staff')
  useEffect(() => { if (mfa) saveMfaPreview(mfa) }, [mfa])
  useEffect(() => {
    if (mfa?.signedInAt === undefined) return
    const timer = window.setTimeout(() => setBranchSession(current =>
      current && { ...current, mfa: expirePreviewSession(current.mfa) }),
    Math.max(0, mfa.signedInAt + previewSessionDuration - Date.now()))
    return () => window.clearTimeout(timer)
  }, [mfa?.signedInAt])
  useEffect(() => { branchSession?.audit?.forEach(commitAudit) }, [branchSession?.audit])
  useEffect(() => { if (actor && entryAllowed) return attachAuditActor(auditActor(actor)) }, [actor, entryAllowed])

  function signIn(id: string) {
    const now = Date.now()
    const key = crypto.randomUUID()
    setBranchSession(current => {
      const account = current && previewActor(current.state, id)
      if (!current) return current
      const logged = withAudit(current, { key, at: now, actor: auditActor(account), action: 'Sign in', ok: !!account?.active, reason: account?.active ? undefined : 'scope' })
      if (!account?.active) return { ...logged, securityResult: { ok: false, message: 'This fictional account is unavailable.' } }
      return { ...logged, mfa: startPreviewSession(current.mfa, account, now), result: undefined, securityResult: undefined }
    })
  }
  function submit(action: PreviewAction) {
    const now = Date.now()
    const at = new Date(now).toISOString()
    const key = crypto.randomUUID()
    setBranchSession(current => {
      if (!current) return current
      const employee = previewActor(current.state, actorId)
      if (current.mfa.accountId !== actorId || !canEnterPreview(current.mfa, employee)) return withAudit({ ...current,
        result: { ok: false, message: 'This fictional session cannot perform that operation.' } },
      { key, at: now, actor: auditActor(employee), action: 'Unauthorized operation', ok: false, reason: 'scope' })
      if (action.type === 'assign-employee' && openIncident(current.mfa.lifecycle, action.id)) {
        return { ...current, result: { ok: false, message: 'Complete the incident review before changing this assignment.' } }
      }
      const { state, ok, message } = applyPreviewAction(current.state, actorId, action, at)
      let lifecycle = ok ? touchDevice(current.mfa.lifecycle, now) : current.mfa.lifecycle
      if (ok && action.type === 'assign-employee') {
        lifecycle = endDevice({ ...lifecycle, assignments: [...lifecycle.assignments, { action, at }] }, action.id, 'revoked', true)
        if (!action.active) lifecycle = notify(lifecycle, action.id, 'Employee deactivated', 'Fictional access disabled. Prior sessions revoked.', now)
      }
      const change = action.type === 'assign-employee' && ok ? state.assignmentHistory.at(-1) : undefined
      const categories: Partial<Record<PreviewAction['type'], AuditAction>> = { 'assign-employee': 'Employee assignment', 'verify-evidence': 'Payment verification',
        'approve-refund': 'Refund approval', 'approve-transfer': 'Stock transfer approval', 'approve-purchase': 'Purchase order approval',
        'adjust-credit': 'Store credit adjustment', 'approve-restock': 'Return restocking', 'approve-reconciliation': 'Reconciliation approval', 'record-count': 'Inventory adjustment' }
      return withAudit({ ...current, state, mfa: refreshPreviewScope({ ...current.mfa, lifecycle }, state), result: { ok, message } },
        { key, at: now, actor: auditActor(employee), action: change && change.before.active !== change.after.active ? 'Employee activation'
          : categories[action.type] ?? 'Branch operation', ok, target: action.id, reason: ok ? 'fixture-review' : 'scope',
          before: change ? [change.before.role, ...(change.before.branch ? [change.before.branch] : []), change.before.active ? 'active' : 'inactive'] : undefined,
          after: change ? [change.after.role, ...(change.after.branch ? [change.after.branch] : []), change.after.active ? 'active' : 'inactive'] : undefined })
    })
  }
  function submitSecurity(command: MfaCommand) {
    const now = Date.now()
    const key = crypto.randomUUID()
    setBranchSession(current => {
      if (!current || (current.mfa.accountId ?? '') !== actorId) return current
      const outcome = applyMfaCommand(current.mfa, current.state, command, now)
      const event = outcome.state.events.at(-1)
      const category = command.type === 'verify' && event?.activity === 'Authenticator enrolled' ? 'MFA enrollment'
        : command.type === 'start' || command.type === 'verify' ? 'MFA challenge' : command.type === 'end-session' ? 'Session revocation' : 'MFA recovery'
      return withAudit({ ...current, mfa: outcome.state, securityResult: { ok: outcome.ok, message: outcome.message } },
        { key, at: now, actor: auditActor(previewActor(current.state, actorId)), action: category,
          ok: outcome.ok && command.type !== 'deny-replacement', target: 'accountId' in command ? command.accountId : actorId,
          reason: outcome.ok ? 'fixture-review' : 'precondition' })
    })
  }
  function submitAccount(command: AccountCommand) {
    const now = Date.now()
    const key = crypto.randomUUID()
    setBranchSession(current => {
      if (!current || (current.mfa.accountId ?? '') !== actorId) return current
      const outcome = applyAccountCommand(current.mfa, current.state, command, now)
      const action = command.type === 'expire-session' ? 'Session expiry' : command.type === 'sign-out-all' ? 'Session revocation'
        : command.type === 'record-incident' || command.type === 'review-incident' ? 'Incident review' : 'Password recovery'
      return withAudit({ ...current, mfa: outcome.state, securityResult: { ok: outcome.ok, message: outcome.message } },
        { key, at: now, actor: auditActor(previewActor(current.state, actorId)), action, ok: outcome.ok,
          target: 'accountId' in command ? command.accountId : actorId, reason: outcome.ok ? 'fixture-review' : 'precondition' })
    })
  }
  const isVerifiedAdmin = entryAllowed && actor?.role === 'admin'
  const preview = previewState && mfa && {
    actor, managers: previewState.employees.filter(employee => employee.active && employee.branch && employee.role === 'manager'), signIn,
    staff: previewState.employees.filter(employee => employee.active && employee.branch && employee.role === 'staff'),
    work: entryAllowed ? readBranchWork(previewState, actorId) : [],
    staffActivity: (branch: (typeof branches)[number]) => entryAllowed ? readStaffActivity(previewState, actorId, branch) : [],
    management: entryAllowed ? readEmployeeManagement(previewState, actorId) : undefined, submit, result: branchSession?.result,
    security: {
      entryAllowed, required: requiresPreviewMfa(actor), status: factorStatus(mfa, actorId), challengeActive: mfa.challengeUntil !== null,
      events: mfa.events.filter(event => event.subject === actorId)
        .map(event => ({ activity: event.activity, at: event.at, actor: previewActor(previewState, event.actor)?.name ?? 'Fictional account' })),
      pendingRecovery: entryAllowed && actor?.role === 'admin' ? previewState.employees.filter(employee =>
        employee.active && employee.role === 'manager' && employee.branch && factorStatus(mfa, employee.id) === 'recovery-pending') : [],
      submit: submitSecurity, result: branchSession?.securityResult,
      accountAction: submitAccount,
      verified: mfa.verified,
      incident: openIncident(mfa.lifecycle, actorId),
      incidents: isVerifiedAdmin ? mfa.lifecycle.incidents.map(incident => ({ ...incident,
        account: previewActor(previewState, incident.accountId)?.name ?? 'Fictional employee',
        reviewer: incident.review && previewActor(previewState, incident.review.actor)?.name })) : [],
      sessions: entryAllowed ? mfa.lifecycle.sessions.filter(row => row.accountId === actorId) : [],
      currentSession: mfa.lifecycle.current,
      notifications: entryAllowed ? mfa.lifecycle.notifications.filter(row => row.accountId === actorId) : [],
      deactivationNotices: isVerifiedAdmin ? mfa.lifecycle.notifications.filter(row => row.kind === 'Employee deactivated')
        .map(row => ({ ...row, account: previewActor(previewState, row.accountId)?.name ?? 'Fictional employee' })) : [],
      password: mfa.lifecycle.password,
      recoveryAccounts: previewState.employees.filter(employee => employee.active).map(({ id, name }) => ({ id, name })),
    },
  }
  const catalogState = useCatalogWorkspace(loadCatalog, role === 'admin')
  const managerSession = !!preview && (!actor?.active || actor.role === 'manager')
  const hideLegacy = !!preview && (!entryAllowed || managerSession)
  const staffBranch = preview && actor?.role === 'staff' ? actor.branch : undefined
  const locations = managerSession || staffBranch ? (actor?.active && actor.branch ? [actor.branch] : [])
    : scope ? branches.filter((name) => scope.includes(name.toLowerCase())) : branches
  const availableBranches = catalogState.catalog ? locations.filter((name) => catalogState.catalog?.branchIds[name]) : locations
  const [products, setProducts] = useState(() => connected ? [] : demoProducts)
  useEffect(() => { if (!connected) syncPreorderCatalog(products) }, [connected, products])
  const stock = useSyncExternalStore(subscribePreviewOrders, readPreviewStock)
  const previewOrders = useSyncExternalStore(subscribePreviewOrders, readPreviewOrders)
  const orders = connected ? [] : previewOrders
  const [customers, setCustomers] = useState(() => connected ? [] : demoCustomers)
  const [vouchers, setVouchers] = useState(() => connected ? [] : demoVouchers)
  const visibleOrders = scope || staffBranch ? orders.filter((row) => row.branch && availableBranches.includes(row.branch)) : orders
  const orderScope = (row: Order) => row.branch === staffBranch
  const stockScope = (row: StockRow) => row.branch === staffBranch

  return <adminContext.Provider value={{
    ...catalogState, connected, role, preview, availableBranches,
    procurementCatalog: !connected && entryAllowed ? products.map(product => ({
      id: product.id, name: product.name, description: product.description, archived: product.archived,
      variants: product.variants.map(variant => ({ id: variant.id, label: variant.label })),
    })) : [],
    products: connected ? catalogState.catalog?.products.filter((product) => !product.archived) ?? [] : hideLegacy ? [] : products,
    setProducts: value => { if (!hideLegacy && !staffBranch) setProducts(value) },
    stock: connected ? catalogState.catalog?.stock ?? [] : hideLegacy ? [] : staffBranch ? stock.filter(stockScope) : stock,
    setInventory: value => { if (!connected && !hideLegacy) changePreviewStock(rows => staffBranch ? mergeScopedRows(rows, stockScope, scoped => typeof value === 'function' ? value(scoped) : value) : typeof value === 'function' ? value(rows) : value) },
    orders: hideLegacy ? [] : visibleOrders,
    setOrders: value => {
      if (connected || hideLegacy) return
      changePreviewOrders(rows => staffBranch ? mergeScopedRows(rows, orderScope, scoped => {
        const changed = typeof value === 'function' ? value(scoped) : value
        return changed.map(row => ({ ...row, payment: scoped.find(previous => previous.id === row.id)?.payment ?? 'Pending' }))
      }, row => row.id) : typeof value === 'function' ? value(rows) : value)
    },
    customers: hideLegacy ? [] : scope || staffBranch ? customers.filter(({ id }) => visibleOrders.some((order) => order.customerId === id)) : customers,
    setCustomers: value => { if (!hideLegacy && !staffBranch) setCustomers(value) },
    vouchers: hideLegacy ? [] : vouchers, setVouchers: value => { if (!hideLegacy && !staffBranch) setVouchers(value) },
  }}><Outlet /></adminContext.Provider>
}

export default function AdminProvider() {
  const auth = useAuth()
  if (auth.mode === 'demo') return <AdminStateProvider />
  const access = auth.access ?? auth.previousAccess
  const role = access?.role === 'admin' ? 'admin' : 'staff'
  const scope = role === 'admin' ? undefined : access?.branchCodes ?? []
  const permitted = Boolean(auth.session && (access?.role === 'admin' || access?.role === 'staff'))
  return <AdminStateProvider key={auth.session?.user.id + ':' + role + ':' + scope?.join(',')}
    workspaceRole={role} scope={scope} loadCatalog={permitted} />
}
