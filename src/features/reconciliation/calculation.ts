import { manilaDay } from '../support/calendar.ts'
import { referenceKey } from '../payment-preview/model.ts'
import {
  dimensions, discrepancyTypes, emptyAmounts, safeSum, suggestions,
  type Discrepancy, type Dimensions, type FinanceFacts, type Provider, type Register, type Slice,
} from './model.ts'

const sameReference = (a: Pick<Provider, 'method' | 'reference'>, b: Pick<Provider, 'method' | 'reference'>) =>
  referenceKey(a.method, a.reference) === referenceKey(b.method, b.reference)

export function calculate(facts: FinanceFacts, providers: readonly Provider[], register: readonly Register[], issues: readonly Discrepancy[]) {
  const slices = new Map<string, Slice>()
  const cases: Discrepancy[] = [...issues]
  const remaining = new Map(facts.orders.map(order => [order.id,order.outstanding]))
  const slice = (scope: Dimensions) => {
    const key = [scope.day,scope.method,scope.account,scope.branch].join('|')
    let row = slices.get(key)
    if (!row) { row = { ...scope, amounts: emptyAmounts(), cases: [], register: [] }; slices.set(key,row) }
    return row
  }
  const add = (scope: Dimensions, key: keyof Slice['amounts'], amount: number) => {
    const row = slice(scope)
    row.amounts[key] = safeSum(row.amounts[key], amount)
  }
  const flag = (scope: Dimensions, id: string, type: Discrepancy['type'], detail: string) => cases.push({ ...scope, id, type, detail })
  for (const row of facts.receipts) {
    const scope = dimensions(row,row.branch)
    add(scope,'verifiedGross',row.amount); add(scope,'applied',row.applied)
    if (row.partial) add(scope,'partial',row.amount)
    add(scope,'excess',row.excess); add(scope,'outstandingExcess',row.openExcess)
    if (!providers.some(actual => actual.kind === 'receipt' && sameReference(actual,row))) {
      flag(scope,'missing-' + row.id,discrepancyTypes[1],row.id + ' has no independent provider entry.')
    }
    if (row.openExcess) flag(scope,'excess-' + row.id,discrepancyTypes[6],row.order + ' has an unresolved excess liability.')
  }
  for (const row of register) {
    const { receipt, match, status } = row
    const scope = dimensions(receipt,match?.branch ?? 'Unattributed')
    slice(scope).register.push(status)
    add(scope,'actualGross',receipt.amount)
    const known = facts.receipts.find(candidate => sameReference(candidate,receipt))
    if (match) {
      if (!match.target) {
        const outstanding = remaining.get(match.order) ?? 0
        if (known) {
          if (known.order !== match.order || known.amount !== receipt.amount || known.account !== receipt.account) {
            flag(scope,'later-conflict-' + receipt.id,discrepancyTypes[3],receipt.id + ' conflicts with a later verified source receipt.')
          }
        } else if (receipt.amount > outstanding) {
          flag(scope,'later-balance-' + receipt.id,discrepancyTypes[2],receipt.id + ' now exceeds the source order balance. Review this allocation.')
        } else {
          remaining.set(match.order,outstanding - receipt.amount)
          add(scope,'verifiedGross',receipt.amount); add(scope,'applied',receipt.amount)
          if (match.partial) add(scope,'partial',receipt.amount)
        }
      }
      continue
    }
    if (!known) add(scope,'explained',receipt.amount)
    if (status === 'Refunded') continue
    add(scope,'unmatched',receipt.amount)
    flag(scope,'unattributed-' + receipt.id,discrepancyTypes[9],receipt.id + ' has no approved order attribution.')
    if (!known) {
      flag(scope,'unrecorded-' + receipt.id,discrepancyTypes[0],receipt.id + ' is held outside verified allocations.')
      if (suggestions(receipt,facts).some(candidate => facts.orders.some(order => order.id === candidate.order && order.verified > 0))) {
        flag(scope,'supplement-' + receipt.id,discrepancyTypes[5],receipt.id + ' may be a supplementary payment.')
      }
      continue
    }
    if (known.amount !== receipt.amount) flag(scope,'amount-' + receipt.id,discrepancyTypes[2],receipt.id + ' differs from the verified amount.')
    if (known.account !== receipt.account) flag(scope,'account-' + receipt.id,discrepancyTypes[4],receipt.id + ' uses another receiving account version.')
  }
  for (const row of facts.refunds) {
    const scope = dimensions(row,row.branch)
    add(scope,'recordedRefund',row.amount)
    if (!providers.some(actual => actual.kind === 'refund' && actual.refund === row.id)) {
      flag(scope,'refund-' + row.id,discrepancyTypes[7],row.id + ' has no confirmed provider outflow.')
    }
  }
  for (const row of providers.filter(row => row.kind === 'refund')) {
    const known = facts.refunds.find(candidate => candidate.id === row.refund)
    const returned = register.find(item => item.refundedBy === row.id)
    const scope = dimensions(row,known?.branch ?? 'Unattributed')
    add(scope,'actualRefund',row.amount)
    if (returned) add(scope,'explained',-row.amount)
    if (!known && !returned) flag(scope,'outflow-' + row.id,discrepancyTypes[0],row.id + ' is an external outflow awaiting a linked resolution.')
  }
  for (const row of facts.wallet) {
    const scope = { day:manilaDay(row.at), method:'wallet' as const, account:'Wallet ledger', branch:row.branch }
    const key = { issuance:'walletIssue', consumption:'walletUse', restoration:'walletRestore', adjustment:'adjustment' } as const
    add(scope,key[row.kind],row.amount)
  }
  for (const item of cases) slice(item)
  return { slices, cases, slice }
}
