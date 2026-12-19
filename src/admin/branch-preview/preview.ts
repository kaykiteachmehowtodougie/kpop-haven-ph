import { branches, type Branch } from '../model.ts'
import { permitsFixture } from '../security-audit/authorization.ts'

export const branchPages = [
  { path: '', label: 'Branch overview', icon: 'grid' },
  { path: 'orders', label: 'Branch orders', icon: 'bag' },
  { path: 'inventory', label: 'Branch inventory', icon: 'box' },
  { path: 'support', label: 'Branch support', icon: 'ticket' },
  { path: 'payments', label: 'Payment evidence', icon: 'ticket' },
  { path: 'transfers', label: 'Stock transfers', icon: 'box' },
  { path: 'staff', label: 'Staff activity', icon: 'users' },
  { path: 'delivery', label: 'Delivery and returns', icon: 'box' },
  { path: 'procurement', label: 'Purchase order drafts', icon: 'bag' },
  { path: 'reports', label: 'Branch reports', icon: 'chart' },
] as const
export type BranchPage = (typeof branchPages)[number]['path']

export type Employee = { id: string; name: string; role: 'admin' | 'manager' | 'staff'; branch: Branch | null; active: boolean }
export const previewAdminId = 'preview-administrator'
export const previewStaffId = 'preview-staff-talisay'
export const previewManagerId = (branch: Branch) => 'preview-manager-' + branch.toLowerCase()
type Assignment = Pick<Employee, 'role' | 'branch' | 'active'>
type AssignmentEvent = { actor: string; employee: string; at: string; before: Assignment; after: Assignment; reason: string }

type Work = {
  branch: Branch
  orders: { id: string; amount: number; payment: 'Settled' | 'Evidence pending'; fulfillment: 'Pending' | 'Processing'; tender: string }[]
  evidence: { id: string; order: string; method: string; reported: number; expected: number; review: 'Pending' | 'Facts verified' | 'Finance review' }[]
  stock: { id: string; product: string; onHand: number; held: number; count?: { units: number; reason: string } }[]
  tickets: { id: string; subject: string; status: 'Open' | 'In review' | 'Escalated' }[]
  transfers: { id: string; item: string; units: number; reason: string }[]
  drafts: { id: string; item: string; units: number; reason: string }[]
  events: { actor: string; item: string; action: string; at: string }[]
  reservation: string
  delivery: string
  returnStatus: string
  reconciliation: string
}

export type PreviewState = {
  employees: Employee[]; assignmentHistory: AssignmentEvent[]; branches: Work[]
}

export function createBranchPreview(): PreviewState {
  return {
    employees: [
      { id: previewAdminId, name: 'Fictional Organization Administrator', role: 'admin', branch: null, active: true },
      ...branches.flatMap(branch => [
        { id: previewManagerId(branch), name: `${branch} Manager fixture`, role: 'manager' as const, branch, active: true },
        { id: 'preview-staff-' + branch.toLowerCase(), name: `${branch} Staff fixture`, role: 'staff' as const, branch, active: true },
      ]),
    ],
    assignmentHistory: [],
    branches: branches.map((branch, index) => {
      const prefix = 'BM-' + branch.toUpperCase()
      const amount = 120000 + index * 25000
      return {
        branch,
        orders: [
          { id: prefix + '-01', amount, payment: 'Settled', fulfillment: 'Pending', tender: 'Electronic receipt' },
          { id: prefix + '-02', amount: 95000, payment: 'Evidence pending', fulfillment: 'Pending', tender: 'Electronic receipt' },
          { id: prefix + '-03', amount: 180000, payment: 'Evidence pending', fulfillment: 'Pending', tender: 'Electronic receipt and store credit' },
        ],
        evidence: [
          { id: prefix + '-GCASH', order: prefix + '-02', method: 'GCash', reported: 95000, expected: 95000, review: 'Pending' },
          { id: prefix + '-MAYA', order: prefix + '-03', method: 'Maya', reported: 75000, expected: 125000, review: 'Finance review' },
        ],
        stock: [
          { id: 'daydream', product: 'DAYDREAM · Standard', onHand: 14 + index, held: 2 },
          { id: 'army-bomb', product: 'ARMY BOMB · Standard', onHand: 3 + index, held: 2 },
        ],
        tickets: [{ id: prefix + '-CASE', subject: 'Fictional pickup timing enquiry', status: 'Open' }],
        transfers: [], drafts: [], events: [{ actor: `${branch} Staff fixture`, item: prefix + '-CASE', action: 'logged-pickup-enquiry', at: '2026-12-17T01:00:00.000Z' }],
        reservation: prefix + '-03 · Two units held while payment evidence is reviewed',
        delivery: prefix + '-03 · Assigned fulfillment leg awaiting stock preparation',
        returnStatus: prefix + '-RETURN · One inspected unit in quarantine, pending Admin disposition',
        reconciliation: 'One settled receipt. The partial receipt is awaiting Finance review.',
      }
    }),
  }
}

export function previewActor(state: PreviewState, actorId: string) {
  return state.employees.find(employee => employee.id === actorId)
}

export function canOpenBranchPreview(actor: Employee | undefined) {
  return Boolean(actor?.active && (actor.role === 'admin' || (actor.role === 'manager' && actor.branch)))
}

export function canReadBranch(actor: Employee | undefined, branch: Branch) {
  return !!actor && permitsFixture({ ...actor, verified: true }, 'dashboard', { branch })
}

export function readBranchWork(state: PreviewState, actorId: string) {
  const actor = previewActor(state, actorId)
  if (!canOpenBranchPreview(actor)) return []
  return state.branches.filter(work => canReadBranch(actor, work.branch))
}

export function readEmployeeManagement(state: PreviewState, actorId: string) {
  const actor = previewActor(state, actorId)
  if (!actor?.active || actor.role !== 'admin') return undefined
  return { employees: state.employees, history: state.assignmentHistory }
}

export function readStaffActivity(state: PreviewState, actorId: string, branch: Branch) {
  const actor = previewActor(state, actorId)
  if (!canOpenBranchPreview(actor) || !canReadBranch(actor, branch)) return []
  const work = state.branches.find(item => item.branch === branch)
  return state.employees.filter(employee => employee.role === 'staff' && employee.branch === branch)
    .map(({ id, name, active }) => ({ id, name, activity: active ? 'Assigned to branch operations' : 'Inactive assignment',
      recent: work?.events.filter(event => event.actor === name).at(-1) }))
}

type BranchAction =
  | { type: 'process-order' | 'verify-evidence' | 'review-ticket' | 'escalate-ticket'; id: string; branch: Branch }
  | { type: 'record-count' | 'request-transfer' | 'draft-purchase'; id: string; branch: Branch; units: number; reason: string }

export type PreviewAction = BranchAction
  | { type: 'assign-employee'; id: string; role: string; branch: string; active: boolean; reason: string }
  | { type: 'approve-refund' | 'adjust-credit' | 'approve-transfer' | 'approve-purchase' | 'approve-reconciliation' | 'approve-restock'; id: string }

export type PreviewResult = { state: PreviewState; message: string; ok: boolean }
const denied = (state: PreviewState, message = 'This fictional account is not authorized for that operation.'): PreviewResult => ({ state, message, ok: false })

export function applyPreviewAction(state: PreviewState, actorId: string, action: PreviewAction, at: string): PreviewResult {
  const actor = previewActor(state, actorId)
  if (!actor?.active) return denied(state)

  if (action.type === 'assign-employee') {
    if (actor.role !== 'admin' || action.id === actor.id) return denied(state)
    const employee = previewActor(state, action.id)
    const branch = branches.find(name => name === action.branch)
    const reason = action.reason.trim()
    if (!employee || employee.role === 'admin' || !branch || (action.role !== 'manager' && action.role !== 'staff') ||
      typeof action.active !== 'boolean' || !reason || reason.length > 180) {
      return denied(state, 'Choose a Staff or Manager role, one branch and a reason of up to 180 characters.')
    }
    const before = { role: employee.role, branch: employee.branch, active: employee.active }
    const after = { role: action.role, branch, active: action.active } as const
    if (before.role === after.role && before.branch === after.branch && before.active === after.active) return denied(state, 'No assignment changed.')
    return { ok: true, message: 'Fictional assignment saved.', state: {
      ...state,
      employees: state.employees.map(item => item.id === employee.id ? { ...item, ...after } : item),
      assignmentHistory: [...state.assignmentHistory, { actor: actor.name, employee: employee.name, at, before, after, reason }],
    } }
  }

  if (!('branch' in action)) return denied(state, actor.role === 'admin'
    ? 'Use the existing Administrator workflow for this approval.' : 'This approval is reserved for the Organization Administrator.')
  const work = state.branches.find(item => item.branch === action.branch)
  if (!work || !canOpenBranchPreview(actor) || !canReadBranch(actor, work.branch)) return denied(state)
  const changed = applyBranchAction(work, action)
  if (!changed) return denied(state, 'The record is unavailable or ineligible for that action.')

  const event = { actor: actor.name, item: action.id, action: action.type, at }
  return { ok: true, message: 'Fictional branch activity saved.', state: {
    ...state, branches: state.branches.map(item => item === work ? { ...changed, events: [...work.events, event] } : item),
  } }
}

function applyBranchAction(work: Work, action: BranchAction): Work | undefined {
  switch (action.type) {
    case 'process-order': {
      const order = work.orders.find(item => item.id === action.id)
      if (!order || order.payment !== 'Settled' || order.fulfillment !== 'Pending') return
      return { ...work, orders: work.orders.map(item => item === order ? { ...item, fulfillment: 'Processing' } : item) }
    }
    case 'verify-evidence': {
      const evidence = work.evidence.find(item => item.id === action.id)
      if (!evidence || evidence.review !== 'Pending' || evidence.reported !== evidence.expected) return
      return { ...work, evidence: work.evidence.map(item => item === evidence ? { ...item, review: 'Facts verified' } : item) }
    }
    case 'review-ticket':
    case 'escalate-ticket': {
      const ticket = work.tickets.find(item => item.id === action.id)
      if (!ticket || (action.type === 'review-ticket' ? ticket.status !== 'Open' : ticket.status === 'Escalated')) return
      return { ...work, tickets: work.tickets.map(item => item === ticket ? { ...item, status: action.type === 'review-ticket' ? 'In review' : 'Escalated' } : item) }
    }
    case 'record-count':
    case 'request-transfer':
    case 'draft-purchase': {
      const stock = work.stock.find(item => item.id === action.id)
      const reason = action.reason.trim()
      const minimum = action.type === 'record-count' ? 0 : 1
      if (!stock || !reason || reason.length > 180 || !Number.isSafeInteger(action.units) || action.units < minimum || action.units > 999) return
      if (action.type === 'record-count') return { ...work, stock: work.stock.map(item => item === stock ? { ...item, count: { units: action.units, reason } } : item) }
      const key = action.type === 'request-transfer' ? 'transfers' : 'drafts'
      const id = `${work.branch.toUpperCase()}-${action.type === 'request-transfer' ? 'TR' : 'PO'}-${work[key].length + 1}`
      return { ...work, [key]: [...work[key], { id, item: stock.product, units: action.units, reason }] }
    }
  }
}
