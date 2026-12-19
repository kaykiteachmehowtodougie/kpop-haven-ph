import type { Branch } from '../../admin/model.ts'
import { normalizeReference, type ElectronicMethod } from '../payment-preview/model.ts'
import { manilaDay } from '../support/calendar.ts'

export type Scope = Branch | 'Unattributed'
export type Dimensions = { day: string; method: ElectronicMethod | 'wallet'; account: string; branch: Scope }
export type Account = { method: ElectronicMethod; code: string; version: number }
export const accountKey = (code: string, version: number) => code + ' v' + version
export type Order = { id: string; branch: Branch; outstanding: number; at: string; verified: number }
export type Cash = { id: string; method: ElectronicMethod; account: string; amount: number; at: string; order: string; branch: Branch }
export type Verified = Cash & { reference: string; applied: number; partial: boolean; excess: number; openExcess: number }
export type RecordedRefund = Cash & { reference?: string }
export type WalletMovement = {
  id: string; at: string; branch: Scope; amount: number; kind: 'issuance' | 'consumption' | 'adjustment' | 'restoration'
}
export type FinanceFacts = { accounts: Account[]; orders: Order[]; receipts: Verified[]; refunds: RecordedRefund[]; wallet: WalletMovement[] }
export type ProviderDraft = {
  kind: 'receipt' | 'refund'; method: ElectronicMethod; account: string; reference: string; amount: number;
  at: string; evidence: string; order: string; notes: string; refund: string
}
export type Provider = ProviderDraft & { id: string; actor: string; recordedAt: string }
export const registerStates = ['Unidentified', 'Under Investigation', 'Matched', 'Refunded'] as const
export type RegisterState = typeof registerStates[number]
export const dayStates = ['Draft', 'Under Review', 'Discrepancies Identified', 'Approved'] as const
export type DayState = typeof dayStates[number]
export const discrepancyTypes = [
  'Provider receipt missing from system', 'System receipt missing from provider', 'Amount mismatch', 'Duplicate reference',
  'Incorrect receiving account', 'Unmatched supplementary payment', 'Unresolved overpayment', 'Refund without confirmed outflow',
  'Incorrect wallet cash classification', 'Unattributed branch receipt',
] as const
export type DiscrepancyType = typeof discrepancyTypes[number]
export type Audit = { at: string; actor: string; note: string; evidence: string }
export type Discrepancy = Dimensions & { id: string; type: DiscrepancyType; detail: string; processOnly?: boolean }
export type CaseView = Discrepancy & { status: 'Open' | 'Explained' | 'Resolved'; audit: (Audit & { result: 'investigate' | 'explain' | 'resolve' })[] }
export type Suggestion = { order: string; target: string; strength: 'Exact reference' | 'Outstanding amount' | 'Timing or order hint'; amount: number }
export type Match = { order: string; branch: Branch; target: string; partial: boolean }
export type Register = {
  receipt: Provider; status: RegisterState; reviewer?: string; match?: Match; refundedBy?: string; audit: (Audit & { status: RegisterState })[]
}

export const moneyFields = {
  actualGross: 'Actual gross external receipts',
  verifiedGross: 'Recorded verified external receipts',
  applied: 'Verified external amount applied',
  partial: 'Verified partial receipt amount',
  excess: 'Recorded excess amount',
  outstandingExcess: 'Outstanding excess liability',
  unmatched: 'Outstanding unmatched external receipts',
  actualRefund: 'Actual external refund outflows',
  recordedRefund: 'Recorded external refunds',
  walletIssue: 'Store credit issuance',
  walletUse: 'Store credit consumption',
  walletRestore: 'Store credit restoration',
  adjustment: 'Net wallet corrective adjustments',
  explained: 'Explained net cash difference',
} as const
export type Amounts = Record<keyof typeof moneyFields, number>
export type Totals = Amounts & { actualNet: number; recordedNet: number; variance: number; unexplained: number }
export type Slice = Dimensions & { amounts: Amounts; cases: CaseView[]; register: RegisterState[] }
export type DayView = { day: string; state: DayState; slices: Slice[]; history: (Audit & { state: DayState })[]; changesPending: boolean }
export type Filters = { from: string; to: string; method: string; account: string; branch: string; state: string; discrepancy: string; register: string }
export const emptyFilters: Filters = { from: '', to: '', method: '', account: '', branch: '', state: '', discrepancy: '', register: '' }

export function safeSum(a: number, b: number) {
  const value = a + b
  if (!Number.isSafeInteger(value)) throw new Error('This reconciliation exceeds the supported centavo range.')
  return value
}
export const emptyAmounts = () => Object.fromEntries(Object.keys(moneyFields).map(key => [key, 0])) as Amounts

export function totals(slices: readonly Slice[]): Totals {
  const value = emptyAmounts()
  for (const row of slices) {
    for (const key of Object.keys(moneyFields) as (keyof Amounts)[]) value[key] = safeSum(value[key], row.amounts[key])
  }
  const actualNet = safeSum(value.actualGross, -value.actualRefund)
  const recordedNet = safeSum(value.verifiedGross, -value.recordedRefund)
  const variance = safeSum(actualNet, -recordedNet)
  return { ...value, actualNet, recordedNet, variance, unexplained: safeSum(variance, -value.explained) }
}

export function filteredSlices(days: readonly DayView[], filters: Filters) {
  return days.flatMap(day => day.state === filters.state || !filters.state
    ? day.slices.filter(row => (!filters.from || row.day >= filters.from) && (!filters.to || row.day <= filters.to)
      && (!filters.method || row.method === filters.method) && (!filters.account || row.account === filters.account)
      && (!filters.branch || row.branch === filters.branch) && (!filters.discrepancy || row.cases.some(item => item.type === filters.discrepancy))
      && (!filters.register || row.register.some(state => state === filters.register))).map(row => ({ ...row, state: day.state }))
    : [])
}

export function suggestions(receipt: Provider, facts: FinanceFacts): Suggestion[] {
  const reference = normalizeReference(receipt.reference)
  const exact = facts.receipts.filter(item => item.method === receipt.method && normalizeReference(item.reference) === reference)
  if (exact.length) return exact.map(item => ({ order: item.order, target: item.id, strength: 'Exact reference', amount: item.amount }))
  const near = facts.orders.filter(order => order.outstanding >= receipt.amount
    && (order.id === receipt.order || Math.abs(Date.parse(order.at) - Date.parse(receipt.at)) <= 3 * 86_400_000))
  return near.map(order => ({
    order: order.id, target: '', strength: order.outstanding === receipt.amount ? 'Outstanding amount' as const : 'Timing or order hint' as const,
    amount: order.outstanding,
  })).sort((a,b) => (a.strength === b.strength ? a.order.localeCompare(b.order) : a.strength === 'Outstanding amount' ? -1 : 1))
}

export const dimensions = (row: { at: string; method: Dimensions['method']; account: string }, branch: Scope): Dimensions =>
  ({ day: manilaDay(row.at), method: row.method, account: row.account, branch })
