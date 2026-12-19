import { referenceKey } from '../payment-preview/model.ts'
import { invoiceBalance } from '../../admin/payables/ledger.ts'
import { invoiceVersion, type Payables } from '../../admin/payables/model.ts'
import type { WalletEntry } from '../wallet-preview/model.ts'
import type { FinanceFacts, Provider, Register, DayView } from './model.ts'

export const classifications = {
  inflow: 'External cash inflow', outflow: 'External cash outflow', wallet: 'Internal wallet movement',
  reserved: 'Reserved credit', released: 'Released credit', liability: 'Financial liability',
  obligation: 'Outstanding obligation', unmatched: 'Unmatched receipt', adjustment: 'Non-cash adjustment',
} as const

type Row = {
  source: string; id: string; reference: string; related: string; at: string; currency: string
  amount: bigint | null; classification: keyof typeof classifications; activity: string
}
type CashCollection = { order: string; at: string; reference: string; amount: number }
type Discrepancy = { order: string; at: string; kind: string }
type Inputs = {
  electronic: Pick<FinanceFacts, 'orders' | 'receipts' | 'refunds'> & { providers: Provider[]; register: Register[]; days: DayView[] }
  reservation: Pick<FinanceFacts, 'orders' | 'receipts' | 'refunds'> & { pickups: CashCollection[]; cashDue: { order: string; at: string; amount: number; method: string }[]; wallet: WalletEntry[]; discrepancies: Discrepancy[] }
  wallet: WalletEntry[]; cod: CashCollection[]; discrepancies: Discrepancy[]; payables: Payables
}

const minor = (value: number) => {
  if (!Number.isSafeInteger(value)) throw new Error('Ledger source amounts must use integer minor units.')
  return BigInt(value)
}

export function consolidatedLedger(input: Inputs) {
  const rows: Row[] = []
  const add = (source: string, id: string, reference: string, related: string, at: string,
    classification: Row['classification'], activity: string, amount: number | bigint | null, currency = 'PHP') => {
    rows.push({ source, id, reference, related, at, classification, activity, currency,
      amount: typeof amount === 'number' ? minor(amount) : amount })
  }
  const { electronic, reservation, payables } = input
  const verifiedKeys = new Set<string>()
  const allocations = new Map<string, bigint>()
  const matchedProvider = new Set<string>()
  const sourceRefunds = new Set<string>()
  for (const [source, facts] of [['Electronic', electronic], ['Reservation', reservation]] as const) {
    for (const row of facts.receipts) {
      const key = referenceKey(row.method, row.reference)
      const duplicate = verifiedKeys.has(key)
      verifiedKeys.add(key)
      if (duplicate) {
        add(source, row.id, row.reference, row.order, row.at, 'adjustment', 'Duplicate verified reference · review required', null)
        continue
      }
      add(source, row.id, row.reference, row.order, row.at, 'inflow', 'Verified electronic receipt', row.amount)
      add(source, row.id, row.reference, row.order, row.at, 'adjustment', 'Verified receipt allocation', row.applied)
      if (row.openExcess) add(source, row.id, row.reference, row.order, row.at, 'liability', 'Unresolved excess', row.openExcess)
    }
    for (const row of facts.refunds) {
      const key = row.reference ? referenceKey(row.method, row.reference) : source + '/' + row.id
      if (sourceRefunds.has(key)) continue
      sourceRefunds.add(key)
      add(source, row.id, row.reference ?? row.id, row.order, row.at, 'outflow', 'Recorded refund', row.amount)
    }
  }
  for (const row of electronic.register) {
    const receipt = row.receipt
    const key = referenceKey(receipt.method, receipt.reference)
    const order = row.match?.order || receipt.order
    const matched = row.status === 'Matched' && row.match
    if (matched && !row.match?.target && !verifiedKeys.has(key)) {
      verifiedKeys.add(key)
      matchedProvider.add(receipt.id)
      const applied = (allocations.get(order) ?? 0n) + minor(receipt.amount)
      allocations.set(order, applied)
      add('Provider reconciliation', receipt.id, receipt.reference, order, receipt.at, 'inflow', 'Confirmed provider allocation', receipt.amount)
    } else if (!matched && row.status !== 'Refunded') {
      add('Provider reconciliation', receipt.id, receipt.reference, order, receipt.at, 'unmatched', row.status, receipt.amount)
    }
    if (row.status === 'Refunded' && !verifiedKeys.has(key)) {
      verifiedKeys.add(key)
      add('Provider reconciliation', receipt.id, receipt.reference, order, receipt.at, 'inflow', 'Provider receipt with confirmed refund', receipt.amount)
    }
    if (!matchedProvider.has(receipt.id)) add('Provider reconciliation', receipt.id, receipt.reference, order, receipt.at, 'adjustment', 'Provider register · ' + row.status, null)
  }
  for (const refund of electronic.providers.filter(row => row.kind === 'refund')) {
    const key = referenceKey(refund.method, refund.reference)
    if (refund.refund || sourceRefunds.has(key)) {
      add('Provider reconciliation', refund.id, refund.reference, refund.refund, refund.at, 'adjustment', 'Refund statement corroboration', null)
      continue
    }
    sourceRefunds.add(key)
    add('Provider reconciliation', refund.id, refund.reference, refund.order, refund.at, 'outflow', 'Provider refund confirmation', refund.amount)
  }
  for (const row of [...electronic.orders, ...reservation.orders]) {
    const open = minor(row.outstanding) - (allocations.get(row.id) ?? 0n)
    if (open > 0n) add('Customer order', row.id, row.id, '', row.at, 'obligation', 'Electronic balance outstanding', open)
  }
  const collectionKeys = new Set<string>()
  for (const [source, collections] of [['COD', input.cod], ['COP', reservation.pickups]] as const) {
    for (const row of collections) {
      const key = source + '/' + row.order
      if (collectionKeys.has(key)) continue
      collectionKeys.add(key)
      add(source, row.order, row.reference, row.order, row.at, 'inflow', 'Confirmed ' + source + ' collection', row.amount)
    }
  }
  for (const row of reservation.cashDue) {
    const source = row.method === 'cod' ? 'COD' : 'COP'
    if (!collectionKeys.has(source + '/' + row.order)) add(source, row.order, row.order, '', row.at,
      'obligation', 'Uncollected ' + source, row.amount)
  }
  for (const [source, movements] of [['Wallet preview', input.wallet], ['Reservation wallet', reservation.wallet]] as const) {
    for (const row of movements) {
      const group = row.kind === 'reservation' ? 'reserved' : row.kind === 'release' ? 'released'
        : row.kind.startsWith('corrective-') ? 'adjustment' : 'wallet'
      const amount = row.kind === 'reservation' || row.kind === 'release' ? row.reservedChange : row.walletChange
      add(source, row.id, row.sourceId ?? row.id, row.related, row.at, group, row.kind, amount)
    }
  }
  for (const day of electronic.days) {
    add('Provider reconciliation', day.day, day.day, '', day.day, 'adjustment', 'Reconciliation day · ' + day.state, null)
    const cases = new Map(day.slices.flatMap(slice => slice.cases).map(item => [item.id, item]))
    for (const row of cases.values()) add('Provider reconciliation', row.id, row.id, row.account, row.day, 'adjustment', row.type + ' · ' + row.status, null)
  }
  for (const [source, events] of [['Electronic discrepancy', input.discrepancies], ['Reservation discrepancy', reservation.discrepancies]] as const) {
    for (const [index, row] of events.entries()) add(source, row.order + '/' + index, row.order, '', row.at, 'adjustment', row.kind, null)
  }
  for (const row of payables.payments.filter(payment => payment.status === 'Verified')) {
    add('Supplier payables', row.id, row.reference, row.transaction, row.date, 'outflow', 'Verified supplier payment', row.money.amount, row.money.currency)
  }
  for (const row of payables.invoices.filter(invoice => invoice.status === 'Approved')) {
    const version = invoiceVersion(row)
    const balance = invoiceBalance(payables, row)
    if (balance.outstanding) add('Supplier payables', row.id, row.reference, row.orderReference, version.at,
      'obligation', 'Supplier invoice outstanding', balance.outstanding, version.total.currency)
  }
  const sumWhere = (predicate: (row: Row) => boolean) => rows.reduce((sum, row) =>
    predicate(row) ? sum + (row.amount ?? 0n) : sum, 0n)
  const supplierOutflows = [...new Set(rows.filter(row => row.source === 'Supplier payables' && row.classification === 'outflow').map(row => row.currency))]
    .sort().map(currency => ({ currency, amount: sumWhere(row => row.source === 'Supplier payables' && row.currency === currency && row.classification === 'outflow') }))
  return {
    rows: rows.sort((left, right) => right.at.localeCompare(left.at)),
    customerInflow: sumWhere(row => row.classification === 'inflow'),
    customerOutflow: sumWhere(row => row.classification === 'outflow' && row.source !== 'Supplier payables'),
    unmatched: sumWhere(row => row.classification === 'unmatched'), supplierOutflows,
  }
}
