import { electronicMethods, amountInCentavos } from '../orders/orderRules.ts'
import { manilaStart } from '../support/calendar.ts'
import { inspectAttachment } from '../support/attachments.ts'
import type { Branch } from '../../admin/model.ts'

export { electronicMethods, paymentLabel } from '../orders/orderRules.ts'
export type ElectronicMethod = typeof electronicMethods[number]
export type Viewer = { role: 'admin' } | { role: 'staff'; branch: Branch } | { role: 'customer'; id: string }
export type PreviewOrder = { id: string; owner: string; branch: Branch; expected: number; placedAt: string }
export type AccountDraft = { enabled: boolean; label: string; destination: string; instructions: string }
export type AccountVersion = AccountDraft & { method: ElectronicMethod; version: number; author: string; at: string }
export type ProofDraft = { method: string; reference: string; sender: string; amount: string; transferredAt: string; remarks: string }
export type ProofForm = ProofDraft & { file: File | null }
export const blankProof: ProofForm = { method: '', reference: '', sender: '', amount: '', transferredAt: '', remarks: '', file: null }
export const evidenceAccept = '.jpg,.jpeg,.png,.pdf'
export const evidenceLimit = 5_000_000

export const statusLabels = {
  pending: 'Awaiting simulated review',
  superseded: 'Replaced by a newer submission',
  rejected: 'Rejected in preview',
  approved: 'Approved in preview',
  underpayment: 'Receipt confirmed · balance still due',
  overpayment: 'Receipt confirmed · excess recorded',
} as const
export type ProofStatus = keyof typeof statusLabels
export const rejectionReasons = [
  'Unclear or unreadable receipt', 'Invalid transaction reference', 'Duplicate transaction reference',
  'Incorrect receiving account', 'Payment not received', 'Inconsistent transaction details',
  'Suspected altered evidence', 'Other',
] as const
export type RejectionReason = typeof rejectionReasons[number]
export type Risk = 'resubmission' | 'possible-reuse'

export const isMethod = (value: string): value is ElectronicMethod => electronicMethods.some(method => method === value)
export const normalizeReference = (ref: string) => ref.normalize('NFKC').replace(/[\s-]/g, '').toUpperCase()
export const referenceKey = (method: ElectronicMethod, ref: string) => method + '/' + normalizeReference(ref)

export function pesos(value: number) {
  return new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(value / 100)
}

export function positiveAmount(value: string) {
  try {
    const amount = amountInCentavos(value)
    return amount > 0 ? amount : null
  } catch { return null }
}

export function transactionInstant(value: string) {
  const match = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/.exec(value)
  if (!match || !manilaStart(match[1])) return null
  return new Date(value + ':00+08:00')
}

export function proofIssues(draft: ProofForm, order: Pick<PreviewOrder, 'placedAt'>, enabled: readonly ElectronicMethod[], now: Date) {
  const issues: Partial<Record<keyof ProofForm, string>> = {}
  if (!isMethod(draft.method) || !enabled.includes(draft.method)) issues.method = 'Choose an available payment method.'
  if (!/^[A-Z0-9]{4,48}$/.test(normalizeReference(draft.reference)) || draft.reference.length > 64) {
    issues.reference = 'Enter a sample reference with 4–48 letters or numbers. Spaces and hyphens are allowed.'
  }
  if (draft.sender.trim().length < 2 || draft.sender.trim().length > 80) issues.sender = 'Enter a fictional sender name from 2 to 80 characters.'
  if (positiveAmount(draft.amount) === null) issues.amount = 'Enter a positive peso amount with up to two decimal places.'
  const sent = transactionInstant(draft.transferredAt)
  if (!sent || sent > now || sent.getTime() < Date.parse(order.placedAt)) {
    issues.transferredAt = 'Enter a valid Manila date and time between the sample order and the present.'
  }
  if (draft.remarks.trim().length > 300) issues.remarks = 'Keep remarks to 300 characters or fewer.'
  if (!draft.file) issues.file = 'Choose a fictional receipt or screenshot.'
  return issues
}

export async function inspectPaymentEvidence(file: File) {
  if (!/\.(?:jpe?g|png|pdf)$/i.test(file.name)) throw new Error('Choose a JPEG, PNG or PDF evidence file.')
  if (file.size > evidenceLimit) throw new Error('Evidence must be 5 MB or smaller.')
  return inspectAttachment(file)
}

export function accountIssue(draft: AccountDraft) {
  if (!/^Demo [\p{L} -]{2,45}$/u.test(draft.label)) return 'Start the label with “Demo” and use a fictional name.'
  if (!/^DEMO-[A-Z-]{3,32}$/.test(draft.destination)) return 'Use a fictional destination such as DEMO-BANK-PRIMARY. Account numbers are unavailable in this preview.'
  if (!draft.instructions.trim() || draft.instructions.length > 220
    || /(?:https?:|www\.|@|\p{N})/iu.test(draft.instructions)) {
    return 'Enter sample instructions up to 220 characters without numbers, links or contact details.'
  }
  return ''
}

export function canSeeOrder(viewer: Viewer, order: PreviewOrder) {
  return viewer.role === 'admin' || (viewer.role === 'staff' && viewer.branch === order.branch)
    || (viewer.role === 'customer' && viewer.id === order.owner)
}
