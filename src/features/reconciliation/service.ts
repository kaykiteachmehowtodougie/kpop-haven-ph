import { auditedPreview } from '../../admin/security-audit/events.ts'
import { isMethod, referenceKey, type Viewer } from '../payment-preview/model.ts'
import { paymentAdmin, paymentPreview } from '../payment-preview/service.ts'
import { walletPreview } from '../wallet-preview/service.ts'
import { manilaDay, manilaStart } from '../support/calendar.ts'
import { calculate } from './calculation.ts'
import { reconciliationFixtures } from './fixtures.ts'
import {
  accountKey, dimensions, discrepancyTypes, safeSum, suggestions, totals,
  type Audit, type CaseView, type DayState, type DayView, type Discrepancy, type FinanceFacts,
  type ProviderDraft, type Register, type RegisterState,
} from './model.ts'

type ReviewNote = { note: string; evidence: string }
type CaseNote = Audit & { result: 'investigate' | 'explain' | 'resolve' }
type RegisterNote = Audit & { status: RegisterState }
type Preparation = Audit & { branch: NonNullable<Extract<Viewer, { role:'staff' }>['branch']> }
const defaultFacts = (): FinanceFacts => {
  const finance = paymentPreview.reconciliationFacts(paymentAdmin)
  return {
    ...finance,
    wallet: walletPreview.reconciliationEntries(paymentAdmin).map(row => ({
      id:row.id, at:row.at, amount:row.kind === 'consumption' ? -row.amount : row.amount,
      branch:row.branch ?? finance.orders.find(order => order.id === row.order)?.branch ?? 'Unattributed',
      kind:row.kind === 'corrective-credit' || row.kind === 'corrective-debit' ? 'adjustment' : row.kind,
    })),
  }
}
const requireAdmin = (viewer: Viewer) => {
  if (viewer.role !== 'admin') throw new Error('This operation requires the Administrator reconciliation preview.')
}

export function createReconciliation(now = () => new Date(), source: () => FinanceFacts = defaultFacts) {
  const fixtures = reconciliationFixtures(now())
  const providers = [...fixtures.providers]
  const matches = fixtures.matches
  const refunded = new Map<string,string>()
  const assigned = new Map<string,string>()
  const registerHistory = new Map<string,RegisterNote[]>()
  const caseHistory = new Map<string,{ item: Discrepancy; notes: CaseNote[] }>()
  const issues = [...fixtures.issues]
  const preparation = new Map<string,Preparation[]>()
  const dayHistory = new Map<string,DayView['history']>()
  const approvals = new Map<string,DayView>()
  let sequence = 0

  function facts(): FinanceFacts {
    const live = source()
    return {
      accounts:[...new Map([...fixtures.facts.accounts,...live.accounts].map(row => [row.method + '/' + accountKey(row.code,row.version),row])).values()],
      orders:[...fixtures.facts.orders,...live.orders], receipts:[...fixtures.facts.receipts,...live.receipts],
      refunds:[...fixtures.facts.refunds,...live.refunds], wallet:[...fixtures.facts.wallet,...live.wallet],
    }
  }
  const actor = (viewer: Viewer) => viewer.role === 'staff' ? 'Demo ' + viewer.branch + ' Staff' : 'Demo Administrator'
  function audit(viewer: Viewer, details: ReviewNote): Audit {
    const note = details.note.trim(), evidence = details.evidence.trim()
    if (!note || note.length > 400 || !/^DEMO-[A-Z0-9-]{3,60}$/.test(evidence)) {
      throw new Error('Enter an investigation note and a fictional evidence reference such as DEMO-STATEMENT-ABC.')
    }
    return { note,evidence,actor:actor(viewer),at:now().toISOString() }
  }
  const guardDay = (day: string) => {
    if (!manilaStart(day) || day > manilaDay(now())) throw new Error('Choose a valid Manila business date.')
    if (approvals.has(day)) throw new Error('This day is approved and frozen. A correction procedure requires approval.')
  }
  function register(): Register[] {
    return providers.filter(row => row.kind === 'receipt').map(receipt => {
      const history = registerHistory.get(receipt.id) ?? []
      const last = history.at(-1)
      const match = matches.get(receipt.id)
      return { receipt, audit:history, reviewer:assigned.get(receipt.id) ?? (match && 'Demo Administrator'), match,
        refundedBy:refunded.get(receipt.id), status:refunded.has(receipt.id) ? 'Refunded' : match ? 'Matched' : last?.status ?? 'Unidentified' }
    })
  }
  function scoped(viewer: Viewer, order: string, records: FinanceFacts) {
    return viewer.role === 'admin' || (viewer.role === 'staff' && records.orders.some(row => row.id === order && row.branch === viewer.branch))
  }
  function active() {
    const calculated = calculate(facts(),providers,register(),issues)
    const view = (item: Discrepancy, status?: CaseView['status']): CaseView => {
      const notes = caseHistory.get(item.id)?.notes ?? []
      const result = notes.at(-1)?.result
      return { ...item, audit:notes, status:status ?? (result === 'resolve' ? 'Resolved' : result === 'explain' ? 'Explained' : 'Open') }
    }
    const current = calculated.cases.map(item => view(item))
    for (const previous of caseHistory.values()) {
      if (!current.some(item => item.id === previous.item.id)) current.push(view(previous.item,'Resolved'))
    }
    for (const item of current) calculated.slice(item).cases.push(item)
    return { calculated, current }
  }
  function days() {
    const { calculated } = active()
    const calendar = [...new Set([...calculated.slices.values()].map(row => row.day).concat([...dayHistory.keys(),...preparation.keys()]))].sort().reverse()
    return calendar.map((day): DayView => {
      const slices = [...calculated.slices.values()].filter(row => row.day === day)
      const history = dayHistory.get(day) ?? []
      const approved = approvals.get(day)
      if (approved) return { ...approved, changesPending:JSON.stringify(slices) !== JSON.stringify(approved.slices) }
      const review = history.at(-1)?.state !== undefined
      const discrepancies = slices.some(row => row.cases.some(item => item.status !== 'Resolved') || totals([row]).unexplained !== 0)
      return { day,slices,history,state:review ? discrepancies ? 'Discrepancies Identified' : 'Under Review' : 'Draft',changesPending:false }
    })
  }

  return {
    ledgerFacts(viewer: Viewer) {
      requireAdmin(viewer)
      return structuredClone({ ...facts(), providers, register: register(), days: days() })
    },
    read(viewer: Viewer) {
      if (viewer.role === 'customer') throw new Error('Reconciliation is available in the workspace preview.')
      const records = facts()
      const rows = register().filter(row => scoped(viewer,row.match?.order ?? row.receipt.order,records))
      return structuredClone({
        accounts:records.accounts, orders:records.orders.filter(row => scoped(viewer,row.id,records)),
        refunds:viewer.role === 'admin' ? records.refunds : [],
        providerRefunds:viewer.role === 'admin' ? providers.filter(row => row.kind === 'refund') : [],
        register:rows.map(row => ({ ...row, suggestions:suggestions(row.receipt,records).filter(item => scoped(viewer,item.order,records)) })),
        days:viewer.role === 'admin' ? days() : [], reviewDay:fixtures.reviewDay, cleanDay:fixtures.cleanDay,
        preparation:[...preparation].map(([day,notes]) => ({
          day,notes:notes.filter(note => viewer.role === 'admin' || note.branch === viewer.branch),
        })).filter(row => row.notes.length),
      })
    },
    record(viewer: Viewer, draft: ProviderDraft) {
      if (viewer.role === 'customer') throw new Error('Workspace access is required.')
      if (draft.kind === 'refund') requireAdmin(viewer)
      const records = facts()
      const time = new Date(draft.at)
      const reference = draft.reference.trim().toUpperCase()
      if (!isMethod(draft.method) || !records.accounts.some(row => row.method === draft.method && accountKey(row.code,row.version) === draft.account)
        || !Number.isSafeInteger(draft.amount) || draft.amount <= 0 || !Number.isFinite(time.getTime()) || time > now()
        || !/^DEMO[- ][A-Z0-9 -]{3,55}$/.test(reference) || (draft.kind !== 'refund' && draft.kind !== 'receipt')) {
        throw new Error('Choose a valid receiving account, fictional reference, exact positive amount and Manila transaction time.')
      }
      guardDay(manilaDay(time))
      const notes = audit(viewer,{ note:draft.notes,evidence:draft.evidence })
      if (!scoped(viewer,draft.order,records) || (draft.order && !records.orders.some(row => row.id === draft.order))) {
        throw new Error('Choose an order in your assigned reconciliation scope.')
      }
      const duplicate = providers.find(row => row.kind === draft.kind && referenceKey(row.method,row.reference) === referenceKey(draft.method,reference))
      if (duplicate) {
        // Record the rejected attempt separately from cash and avoid disclosing the existing row.
        const id = 'duplicate-' + ++sequence
        const item: Discrepancy = { ...dimensions(draft,'Unattributed'), id, type:discrepancyTypes[3],
          detail:'A duplicate entry was blocked before it affected cash.',processOnly:true }
        issues.push(item)
        caseHistory.set(id,{ item,notes:[{ ...notes,result:'investigate' }] })
        throw new Error('A provider transaction with this reference is already recorded.')
      }
      const linked = records.refunds.find(row => row.id === draft.refund)
      if (draft.refund && (draft.kind !== 'refund' || !linked || linked.amount !== draft.amount || linked.account !== draft.account
        || linked.method !== draft.method || (draft.order && linked.order !== draft.order)
        || providers.some(row => row.refund === draft.refund))) throw new Error('Choose an unlinked recorded refund with the same account and exact amount.')
      providers.filter(row => row.kind === draft.kind).reduce((sum,row) => safeSum(sum,row.amount),draft.amount)
      providers.push({ ...draft, id:'PROVIDER-MANUAL-' + ++sequence, reference, at:time.toISOString(), actor:notes.actor,
        recordedAt:notes.at, notes:notes.note, evidence:notes.evidence })
    },
    investigate(viewer: Viewer, id: string, action: { kind:'note' | 'assign' | 'match' | 'refund'; order?: string; target?: string; confirmed?: boolean } & ReviewNote) {
      const row = register().find(item => item.receipt.id === id)
      const records = facts()
      if (!row || !scoped(viewer,row.match?.order ?? row.receipt.order,records)) throw new Error('This receipt is outside your reconciliation scope.')
      guardDay(manilaDay(row.receipt.at))
      const detail = audit(viewer,action)
      let status: RegisterState = row.status
      if (action.kind === 'note' || action.kind === 'assign') {
        if (status === 'Unidentified') status = 'Under Investigation'
        if (action.kind === 'assign') assigned.set(id,detail.actor)
      } else {
        requireAdmin(viewer)
        if (row.match || row.refundedBy || !action.confirmed) throw new Error('Confirm an unresolved receipt before allocating or linking a refund.')
        const relatedCases = active().current.filter(item => item.id.endsWith('-' + id) && item.status !== 'Resolved')
        if (action.kind === 'refund') {
          const outflow = providers.find(candidate => candidate.id === action.target && candidate.kind === 'refund' && !candidate.refund)
          if (!outflow || outflow.amount !== row.receipt.amount || outflow.method !== row.receipt.method || outflow.account !== row.receipt.account
            || [...refunded.values()].includes(outflow.id)
            || records.receipts.some(item => referenceKey(item.method,item.reference) === referenceKey(row.receipt.method,row.receipt.reference))) {
            throw new Error('Link an unused exact external outflow for this unallocated receipt.')
          }
          guardDay(manilaDay(outflow.at))
          refunded.set(id,outflow.id)
          status = 'Refunded'
        } else {
          const order = records.orders.find(candidate => candidate.id === action.order)
          if (!order) throw new Error('Choose a fictional order for this receipt.')
          const known = records.receipts.filter(item => referenceKey(item.method,item.reference) === referenceKey(row.receipt.method,row.receipt.reference))
          const priorAllocation = [...matches].filter(([,match]) => match.order === order.id && !match.target)
            .reduce((sum,[provider]) => {
              const allocated = providers.find(candidate => candidate.id === provider)!
              return records.receipts.some(item => referenceKey(item.method,item.reference) === referenceKey(allocated.method,allocated.reference))
                ? sum : safeSum(sum,allocated.amount)
            },0)
          const remaining = order.outstanding - priorAllocation
          if (known.length ? known.length !== 1 || known[0].id !== action.target || known[0].order !== order.id
            || known[0].account !== row.receipt.account || known[0].amount !== row.receipt.amount
            || [...matches.values()].some(match => match.target === action.target)
            : action.target || row.receipt.amount > remaining) {
            throw new Error('This allocation conflicts with a verified receipt, an account, or the available order balance.')
          }
          if (known.length) guardDay(manilaDay(known[0].at))
          matches.set(id,{order:order.id,branch:order.branch,target:action.target ?? '',partial:row.receipt.amount < remaining})
          status = 'Matched'
        }
        for (const item of relatedCases) {
          caseHistory.set(item.id,{ item,notes:[...item.audit,{ ...detail,result:'resolve' }] })
        }
      }
      registerHistory.set(id,[...row.audit,{ ...detail,status,
        note:action.kind === 'assign' ? 'Assigned to ' + detail.actor + '. ' + detail.note : detail.note }])
    },
    annotate(viewer: Viewer, id: string, result: CaseNote['result'], details: ReviewNote) {
      requireAdmin(viewer)
      const item = active().current.find(row => row.id === id)
      if (!item) throw new Error('This discrepancy is unavailable.')
      guardDay(item.day)
      if (item.status === 'Resolved' || (result === 'resolve' && !item.processOnly)) {
        throw new Error('Resolve this case through its receipt or refund evidence workflow.')
      }
      const detail = audit(viewer,details)
      caseHistory.set(id,{ item,notes:[...item.audit,{ ...detail,result }] })
    },
    submitBranch(viewer: Viewer, day: string, details: ReviewNote) {
      if (viewer.role !== 'staff') throw new Error('Only assigned Staff prepare a branch submission here.')
      guardDay(day)
      preparation.set(day,[...preparation.get(day) ?? [],{ ...audit(viewer,details),branch:viewer.branch }])
    },
    reviewDay(viewer: Viewer, day: string, action: 'submit' | 'approve', details: ReviewNote) {
      requireAdmin(viewer)
      guardDay(day)
      const current = days().find(row => row.day === day)
      if (!current || !current.slices.length) throw new Error('There is no reconciliation activity for this date.')
      const detail = audit(viewer,details)
      const hasOpen = current.slices.some(row => row.cases.some(item => item.status !== 'Resolved') || totals([row]).unexplained !== 0)
      const variance = totals(current.slices)
      if (action === 'approve' && (current.state === 'Draft' || hasOpen || variance.variance !== 0 || variance.unexplained !== 0)) {
        throw new Error('Review the day and resolve all differences and exceptions before approval.')
      }
      const state: DayState = action === 'approve' ? 'Approved' : hasOpen || variance.unexplained !== 0 ? 'Discrepancies Identified' : 'Under Review'
      const history = [...current.history,{ ...detail,state }]
      dayHistory.set(day,history)
      if (state === 'Approved') approvals.set(day,structuredClone({ ...current,history,state }))
    },
  }
}

export const reconciliation = auditedPreview(createReconciliation(), { reviewDay: args => args[2] === 'approve' ? 'Reconciliation approval' : undefined })
