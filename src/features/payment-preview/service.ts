import { auditedPreview } from '../../admin/security-audit/events.ts'
import {
  accountIssue, canSeeOrder, electronicMethods, inspectPaymentEvidence, isMethod, positiveAmount, proofIssues,
  referenceKey, rejectionReasons, transactionInstant,
  type AccountDraft, type AccountVersion, type ElectronicMethod, type PreviewOrder, type ProofForm,
  type ProofStatus, type RejectionReason, type Risk, type Viewer,
} from './model.ts'
import { manilaDay } from '../support/calendar.ts'
import { createWalletPreview, postApprovedExcess } from '../wallet-preview/service.ts'
import { paymentAmounts, paymentSummary, preferenceLabels, type DiscrepancyAction, type DiscrepancyEvent, type PaymentSummary } from './discrepancy.ts'
import { accountKey, type FinanceFacts } from '../reconciliation/model.ts'

type Evidence = { name: string; kind: 'image' | 'pdf'; size: number }
type Proof = {
  id: string; method: ElectronicMethod; reference: string; sender: string; amount: number; transferredAt: string; remarks: string
  submittedAt: string; evidence: Evidence; destination: string; accountVersion: number; supplementary: boolean
}
type Outcome =
  | { status: 'rejected'; reason: RejectionReason; explanation: string }
  | { status: 'approved' | 'underpayment' | 'overpayment'; received: number }
type Decision = Outcome & { reviewer: string; at: string }
type InternalRemark = { author: string; at: string; text: string }
type StoredProof = Proof & { file: File; decision?: Decision; staffRemarks: InternalRemark[] }

type DiscrepancyView = { payment: PaymentSummary; events: DiscrepancyEvent[] }
export type CustomerCase = Pick<PreviewOrder, 'id' | 'branch' | 'expected' | 'placedAt'> & DiscrepancyView & {
  submissions: (Proof & { status: ProofStatus; decision?: Outcome & { at: string } })[]
}
export type QueueRow = Pick<PreviewOrder, 'branch' | 'expected'> & Proof & { orderId: string; status: ProofStatus; risk?: Risk; payment: PaymentSummary }
export type ReviewCase = Pick<PreviewOrder, 'id' | 'branch' | 'expected'> & DiscrepancyView & {
  submissions: (Proof & { status: ProofStatus; risk?: Risk; decision?: Decision; staffRemarks: InternalRemark[] })[]
}
export type QueueFilters = { search: string; date: string; branch: string; method: string; status: string; discrepancy: string }
export const emptyQueueFilters: QueueFilters = { search: '', date: '', branch: '', method: '', status: '', discrepancy: '' }
export type ReviewAction =
  | { kind: 'receipt'; confirmed: boolean; confirmedAmount: string; reviewedRisk: boolean }
  | { kind: 'reject'; reason: string; explanation: string; staffRemark: string }

export const paymentCustomer: Viewer = { role: 'customer', id: 'fixture-payment-owner' }
export const paymentStaff: Viewer = { role: 'staff', branch: 'Talisay' }
export const paymentAdmin: Viewer = { role: 'admin' }

export function filterQueue(rows: readonly QueueRow[], filters: QueueFilters) {
  const search = filters.search.trim().toLowerCase()
  return rows.filter(row => (!search || `${row.orderId} ${row.reference}`.toLowerCase().includes(search))
    && (!filters.date || manilaDay(row.submittedAt) === filters.date)
    && (!filters.branch || row.branch === filters.branch)
    && (!filters.discrepancy || (Boolean(row.payment.status) && (filters.discrepancy === 'all' || row.payment.status === filters.discrepancy)))
    && (!filters.method || row.method === filters.method) && (!filters.status || row.status === filters.status))
}

const seedOrders = [
  { id: 'PAY-DEMO-101', owner: 'fixture-payment-owner', branch: 'Talisay', expected: 125000 },
  { id: 'PAY-DEMO-102', owner: 'different-fixture-owner', branch: 'Bacolod', expected: 110000 },
  { id: 'PAY-DEMO-103', owner: 'fixture-payment-owner', branch: 'Talisay', expected: 84000 },
  { id: 'PAY-DEMO-104', owner: 'different-fixture-owner', branch: 'Silay', expected: 151000 },
] satisfies Omit<PreviewOrder, 'placedAt'>[]

const displayOrder = ({ id, branch, expected }: PreviewOrder) => ({ id, branch, expected })
const publicAccount = ({ method, enabled, label, destination, instructions }: AccountVersion) =>
  ({ method, enabled, label, destination, instructions })
const actor = (viewer: Viewer) => viewer.role === 'staff' ? `Demo ${viewer.branch} Staff` : 'Demo Administrator'

export function createPaymentPreview(
  now = () => new Date(),
  wait = () => new Promise<void>(resolve => setTimeout(resolve, 100)),
  postCredit = createWalletPreview(now).postApprovedExcess,
  reservationOrders?: { orders: () => readonly PreviewOrder[]; canSubmit: (id: string, at: Date) => boolean; isOpen: (id: string) => boolean },
) {
  const seededAt = now().getTime()
  const ago = (hours: number) => new Date(seededAt - hours * 3_600_000).toISOString()
  const seeded = reservationOrders ? [] : seedOrders.map(order => ({ ...order, placedAt: ago(72) }))
  const orders = () => reservationOrders?.orders() ?? seeded
  const accounts = new Map<ElectronicMethod, AccountVersion[]>(electronicMethods.map(method => [method, [{
    method, version: 1, at: ago(72), author: actor(paymentAdmin), enabled: true, label: 'Demo Receiving Desk',
    destination: `DEMO-${method === 'bank_transfer' ? 'BANK' : method.toUpperCase()}-DESK`,
    instructions: 'Use a fictional receipt to practice review. Do not send any funds.',
  }]]))
  const account = (method: ElectronicMethod) => accounts.get(method)!.at(-1)!
  const history = new Map<string, StoredProof[]>()
  const discrepancyHistory = new Map<string, DiscrepancyEvent[]>()
  let sequence = 0
  for (const [index, order] of seeded.entries()) {
    if (index === 2) continue
    const method = index < 2 ? 'gcash' : 'bank_transfer'
    const file = new File(['%PDF-1.4\nFictional evidence metadata preview\n%%EOF'], `sample-receipt-${index + 1}.pdf`, { type: 'application/pdf' })
    history.set(order.id, [{
      id: 'PROOF-' + ++sequence, method, reference: index < 2 ? ['DEMO MATCH A', 'demo-match-a'][index] : 'DEMO BLANK SLIP',
      sender: index === 1 ? 'Demo Bacolod Sender' : 'Demo Sample Sender', amount: order.expected, transferredAt: ago(25),
      remarks: '', submittedAt: ago(24), file, evidence: { name: file.name, kind: 'pdf', size: file.size },
      destination: account(method).destination, accountVersion: 1, supplementary: false, staffRemarks: [],
      ...(index === 3 ? { decision: {
        status: 'rejected', reason: 'Unclear or unreadable receipt', explanation: 'Submit a clearer fictional example.',
        at: ago(12), reviewer: actor(paymentAdmin),
      } as const } : {}),
    }])
  }

  const visible = (viewer: Viewer, id: string) => orders().find(order => order.id === id && canSeeOrder(viewer, order))
  const submissions = (id: string) => history.get(id) ?? []
  const events = (id: string) => discrepancyHistory.get(id) ?? []
  const record = (id: string, event: DiscrepancyEvent) => { discrepancyHistory.set(id, [...events(id), event]) }
  const outcome = (id: string, proof: StoredProof): ProofStatus =>
    proof.decision?.status ?? (proof === submissions(id).at(-1) ? 'pending' : 'superseded')
  const summary = (order: PreviewOrder, at = now()) => {
    const proofs = submissions(order.id)
    const verified = proofs.reduce((total, proof) => total + (proof.decision && 'received' in proof.decision ? proof.decision.received : 0), 0)
    const latest = proofs.at(-1)
    return paymentSummary(order.expected, verified, Boolean(latest && !latest.decision), events(order.id), at)
  }
  const key = (proof: StoredProof) => referenceKey(proof.method, proof.reference)
  function risk(id: string, proof: StoredProof): Risk | undefined {
    if ([...history].some(([order, rows]) => order !== id && rows.some(row => key(row) === key(proof)))) return 'possible-reuse'
    if (submissions(id).some(row => row.id !== proof.id && key(row) === key(proof))) return 'resubmission'
  }
  function publicProof(orderId: string, proof: StoredProof): Proof & { status: ProofStatus } {
    const { id, method, reference, sender, amount, transferredAt, remarks, submittedAt, evidence, destination, accountVersion, supplementary } = proof
    return { id, method, reference, sender, amount, transferredAt, remarks, submittedAt,
      evidence: { ...evidence }, destination, accountVersion, supplementary, status: outcome(orderId, proof) }
  }
  function findProof(viewer: Viewer, id: string, proofId: string) {
    if (!visible(viewer, id)) return
    return submissions(id).find(proof => proof.id === proofId)
  }
  function requireAdmin(viewer: Viewer) {
    if (viewer.role !== 'admin') throw new Error('This action requires the Administrator preview.')
  }

  return {
    reservationPayment(viewer: Viewer, id: string) {
      const order = visible(viewer, id)
      if (!order) return undefined
      const latest = submissions(id).at(-1)
      return { payment: summary(order), pending: Boolean(latest && !latest.decision),
        pendingProof: latest && !latest.decision ? { id: latest.id, amount: latest.amount } : undefined,
        referred: events(id).filter(event => event.kind === 'exception-referred' || event.kind === 'deadline-extended').at(-1)?.kind === 'exception-referred' }
    },
    async paymentOptions(viewer: Viewer) {
      await wait()
      return viewer.role === 'customer' ? electronicMethods.map(method => publicAccount(account(method))).filter(option => option.enabled) : []
    },
    async configuration(viewer: Viewer) {
      await wait()
      requireAdmin(viewer)
      return electronicMethods.map(method => ({ method, versions: accounts.get(method)!.map(version => ({ ...version })) }))
    },
    async saveAccount(viewer: Viewer, method: ElectronicMethod, draft: AccountDraft) {
      await wait()
      requireAdmin(viewer)
      const issue = accountIssue(draft)
      if (!isMethod(method) || issue) throw new Error(issue || 'Choose a payment method.')
      const previous = account(method)
      accounts.get(method)!.push({
        enabled: draft.enabled, label: draft.label.trim(), destination: draft.destination, instructions: draft.instructions.trim(),
        method, version: previous.version + 1, author: actor(viewer), at: now().toISOString(),
      })
    },
    async customerCases(viewer: Viewer): Promise<CustomerCase[]> {
      await wait()
      if (viewer.role !== 'customer') return []
      return orders().filter(order => canSeeOrder(viewer, order)).map(order => ({
        ...displayOrder(order), placedAt: order.placedAt, payment: summary(order),
        events: events(order.id).flatMap<DiscrepancyEvent>(event => {
          if (event.kind === 'exception-referred') return []
          if (event.kind === 'deadline-extended') return [{ ...event, reason: '' }]
          if (event.kind === 'resolution-completed') return [{ ...event, refundReference: undefined }]
          return [{ ...event }]
        }),
        submissions: submissions(order.id).map(proof => {
          const decision = proof.decision
          return { ...publicProof(order.id, proof), ...(decision && { decision: decision.status === 'rejected'
            ? { status: decision.status, at: decision.at, reason: decision.reason, explanation: decision.explanation }
            : { status: decision.status, at: decision.at, received: decision.received } }) }
        }),
      }))
    },
    async submit(viewer: Viewer, id: string, draft: ProofForm) {
      await wait()
      const order = visible(viewer, id)
      if (viewer.role !== 'customer' || !order) throw new Error('This sample order is unavailable.')
      const eligibility = (time: Date) => {
        if (reservationOrders && !reservationOrders.canSubmit(id, time)) throw new Error('This reservation cannot accept payment evidence at the current preview time.')
        const payment = summary(order, time)
        if (!payment.canSubmit && payment.outstanding && payment.deadline) {
          throw new Error('The supplementary deadline passed. An Administrator must review this partial payment.')
        }
        if (!payment.canSubmit) throw new Error('The payment preview changed. Refresh before submitting new evidence.')
        return payment.verified > 0
      }
      eligibility(now())
      if (Object.keys(proofIssues(draft, order, electronicMethods.filter(method => account(method).enabled), now())).length
        || !draft.file || !isMethod(draft.method)) throw new Error('Review the payment proof fields before submitting.')
      const location = account(draft.method)
      const { kind, size } = await inspectPaymentEvidence(draft.file)
      if (kind === 'video') throw new Error('Video is unavailable for payment proof.')
      if (account(draft.method) !== location) {
        throw new Error('The payment preview changed. Refresh before submitting new evidence.')
      }
      const submitted = now()
      const supplementary = eligibility(submitted)
      const proof: StoredProof = {
        id: 'PROOF-' + ++sequence, method: draft.method, reference: draft.reference.trim(), sender: draft.sender.trim(),
        amount: positiveAmount(draft.amount)!, transferredAt: transactionInstant(draft.transferredAt)!.toISOString(),
        remarks: draft.remarks.trim(), submittedAt: submitted.toISOString(), destination: location.destination, accountVersion: location.version, supplementary,
        file: draft.file, evidence: { kind, size, name: draft.file.name }, staffRemarks: [],
      }
      history.set(id, [...submissions(id), proof])
      return { id: proof.id }
    },
    async queue(viewer: Viewer): Promise<QueueRow[]> {
      await wait()
      if (viewer.role === 'customer') return []
      return orders().flatMap(order => {
        const latest = submissions(order.id).at(-1)
        return latest && canSeeOrder(viewer, order) ? [{
          ...publicProof(order.id, latest), branch: order.branch, expected: order.expected, orderId: order.id,
          risk: risk(order.id, latest), payment: summary(order),
        }] : []
      }).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt) || a.orderId.localeCompare(b.orderId))
    },
    async reviewCase(viewer: Viewer, id: string): Promise<ReviewCase | null> {
      await wait()
      const order = visible(viewer, id)
      if (!order || viewer.role === 'customer') return null
      return {
        ...displayOrder(order), payment: summary(order), events: events(id).map(event => ({ ...event })), submissions: submissions(id).map(proof => ({
          ...publicProof(id, proof), risk: risk(id, proof),
          decision: proof.decision && { ...proof.decision }, staffRemarks: proof.staffRemarks.map(remark => ({ ...remark })),
        })),
      }
    },
    async evidence(viewer: Viewer, id: string, proofId: string) {
      await wait()
      return findProof(viewer, id, proofId)?.file ?? null
    },
    async addRemark(viewer: Viewer, id: string, proofId: string, remark: string) {
      await wait()
      const proof = findProof(viewer, id, proofId)
      const text = remark.trim()
      if (!proof || viewer.role === 'customer') throw new Error('This evidence is unavailable.')
      if (!text || text.length > 300) throw new Error('Enter an internal remark from 1 to 300 characters.')
      proof.staffRemarks.push({ text, author: actor(viewer), at: now().toISOString() })
    },
    async approvedWalletCredits(viewer: Viewer, owner: string) {
      await wait()
      requireAdmin(viewer)
      return orders().filter(order => order.owner === owner).flatMap(order => {
        const payment = summary(order)
        return payment.status === 'disposition' && payment.preference === 'credit'
          ? [{ id: 'DEMO-EXCESS-' + order.id, order: order.id, amount: payment.excess }] : []
      })
    },
    ledgerDiscrepancies(viewer: Viewer) {
      requireAdmin(viewer)
      return orders().flatMap(order => events(order.id).map(event => ({ order: order.id, ...structuredClone(event) })))
    },
    reconciliationFacts(viewer: Viewer): Omit<FinanceFacts, 'wallet'> {
      requireAdmin(viewer)
      const receipts: FinanceFacts['receipts'] = []
      const refunds: FinanceFacts['refunds'] = []
      for (const order of orders()) {
        let balance = order.expected
        for (const proof of submissions(order.id)) {
          if (!proof.decision || !('received' in proof.decision)) continue
          const amount = proof.decision.received
          const applied = Math.min(amount, balance)
          const excess = amount - applied
          balance -= applied
          const completed = events(order.id).find(event => event.kind === 'resolution-completed')
          const cash = { order: order.id, branch: order.branch, method: proof.method,
            account: accountKey(proof.destination, proof.accountVersion) }
          receipts.push({ ...cash, id: proof.id, reference: proof.reference, amount, at: proof.transferredAt,
            applied, excess, openExcess: completed ? 0 : excess, partial: balance > 0 })
          if (excess && completed?.refundReference) {
            refunds.push({ ...cash, id: 'RECORDED-REFUND-' + proof.id, amount: excess, at: completed.at, reference: completed.refundReference })
          }
        }
      }
      return {
        receipts, refunds,
        orders: orders().map(order => ({ id: order.id, branch: order.branch, at: order.placedAt,
          outstanding: summary(order).outstanding, verified: summary(order).verified })),
        accounts: [...accounts.values()].flat().map(row => ({ method: row.method, code: row.destination, version: row.version })),
      }
    },
    async decide(viewer: Viewer, id: string, proofId: string, action: ReviewAction) {
      await wait()
      requireAdmin(viewer)
      if (reservationOrders && !reservationOrders.isOpen(id)) throw new Error('This reservation is closed to receipt review.')
      const order = visible(viewer, id)
      const proof = findProof(viewer, id, proofId)
      if (!order || !proof || proof !== submissions(id).at(-1) || proof.decision) throw new Error('Only the latest unreviewed evidence can be decided.')
      const reviewer = actor(viewer), at = now().toISOString()
      if (action.kind === 'reject') {
        const reason = rejectionReasons.find(value => value === action.reason)
        const explanation = action.explanation.trim(), staffRemark = action.staffRemark.trim()
        if (!reason) throw new Error('Choose a rejection reason.')
        if ((reason === 'Other' && !explanation) || explanation.length > 300 || staffRemark.length > 300) {
          throw new Error('Provide an explanation for Other and keep each remark to 300 characters.')
        }
        proof.decision = { status: 'rejected', reason, explanation, reviewer, at }
        if (staffRemark) proof.staffRemarks.push({ text: staffRemark, author: reviewer, at })
        return
      }
      if (!action.confirmed) throw new Error('Manually confirm receipt in the fictional receiving account before proceeding.')
      const received = positiveAmount(action.confirmedAmount)
      if (received !== proof.amount) throw new Error('The confirmed receipt amount must match this evidence. If the details disagree, review the evidence or use a structured rejection.')
      if (risk(id, proof) === 'possible-reuse' && !action.reviewedRisk) throw new Error('Review the possible reference reuse before proceeding.')
      if ([...history.values()].some(rows => rows.some(row =>
        key(row) === key(proof) && row.decision && row.decision.status !== 'rejected',
      ))) throw new Error('This reference is already associated with a confirmed fictional receipt. Escalate the conflict for review.')
      const prior = summary(order)
      const totals = paymentAmounts(order.expected, prior.verified + received)
      const status = totals.classification === 'exact' ? 'approved' : totals.classification
      proof.decision = { status, received, reviewer, at }
      if (totals.outstanding && !prior.deadline) record(id, { kind: 'underpayment-notified', outstanding: totals.outstanding, actor: reviewer, at })
      if (totals.excess) record(id, { kind: 'overpayment-notified', excess: totals.excess, actor: reviewer, at })
    },
    async manageDiscrepancy(viewer: Viewer, id: string, action: DiscrepancyAction) {
      await wait()
      if (action.kind !== 'request') requireAdmin(viewer)
      if (reservationOrders && !reservationOrders.isOpen(id)) throw new Error('This reservation is closed to discrepancy changes.')
      const order = visible(viewer, id)
      if (!order) throw new Error('This fictional payment is unavailable.')
      const time = now()
      const payment = summary(order, time)
      const audit = { at: time.toISOString(), actor: viewer.role === 'customer' ? 'Demo Customer' : actor(viewer) }
      const explanation = (reason: string) => {
        const text = reason.trim()
        if (!text || text.length > 300) throw new Error('Enter a reason from 1 to 300 characters.')
        return text
      }
      switch (action.kind) {
        case 'extend': {
          if (!payment.deadline || !payment.outstanding) throw new Error('This payment has no outstanding supplementary deadline.')
          const deadline = transactionInstant(action.deadline)
          if (!deadline || deadline.getTime() <= Math.max(time.getTime(), Date.parse(payment.deadline))) {
            throw new Error('Choose a Manila deadline later than the current deadline and preview time.')
          }
          return record(id, { ...audit, kind: 'deadline-extended', deadline: deadline.toISOString(), reason: explanation(action.reason) })
        }
        case 'refer': {
          if (payment.status !== 'expired') throw new Error('Only an expired partial payment can be referred for cancellation and refund review.')
          const previous = events(id).filter(event => event.kind === 'deadline-extended' || event.kind === 'exception-referred').at(-1)
          if (previous?.kind === 'exception-referred') throw new Error('This expiry has already been referred for review.')
          return record(id, { ...audit, kind: 'exception-referred', reason: explanation(action.reason) })
        }
        case 'request':
          if (viewer.role !== 'customer' || payment.status !== 'preference' || !Object.hasOwn(preferenceLabels, action.preference)) {
            throw new Error('A customer with an unresolved excess can request an available resolution.')
          }
          return record(id, { ...audit, kind: 'resolution-requested', preference: action.preference, excess: payment.excess })
        case 'approve':
        case 'reject':
          if (payment.status !== 'approval') throw new Error('There is no pending customer resolution request.')
          return record(id, action.kind === 'approve' ? { ...audit, kind: 'resolution-approved' }
            : { ...audit, kind: 'resolution-rejected', reason: explanation(action.reason) })
        case 'complete': {
          if (payment.status !== 'disposition') throw new Error('Only an approved resolution can be marked complete.')
          const refundReference = action.refundReference.trim()
          if (payment.preference === 'refund' && (!action.originalMethodConfirmed || !/^DEMO-REFUND-[A-Z0-9-]{3,32}$/.test(refundReference))) {
            throw new Error('Confirm the original payment method and enter fictional refund evidence such as DEMO-REFUND-ABC.')
          }
          if (payment.preference === 'credit') {
            const consent = events(id).filter(event => event.kind === 'resolution-requested').at(-1)
            if (consent?.preference !== 'credit') throw new Error('This fictional credit requires customer consent.')
            postCredit({ id: 'DEMO-EXCESS-' + order.id, order: order.id, owner: order.owner, amount: payment.excess }, consent.at)
          }
          return record(id, { ...audit, kind: 'resolution-completed', ...(payment.preference === 'refund' && { refundReference }) })
        }
      }
    },
  }
}

export const paymentPreview = auditedPreview(createPaymentPreview(undefined, undefined, postApprovedExcess), {
  decide: 'Payment verification',
  manageDiscrepancy: args => args[2] && typeof args[2] === 'object' && 'kind' in args[2] &&
    ['approve', 'reject', 'complete'].includes(String(args[2].kind)) ? 'Refund approval' : undefined,
})
