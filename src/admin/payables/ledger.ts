import type { PurchaseOrder } from '../purchase-orders/model.ts'
import { dayFrom, type ChangeIdentity } from '../shipments/model.ts'
import { supplierCurrencies, type SupplierCurrency } from '../suppliers/model.ts'
import { invoiceVersion, type Invoice, type Payables, type Payment, type Statement, type StatementRow } from './model.ts'
import { sum } from './money.ts'

export const reversed = (state: Payables, target: 'allocation' | 'credit', id: string) =>
  state.adjustments.some(item => item.target === target && item.targetId === id)
export const activeAllocations = (state: Payables) => state.allocations.filter(item => !reversed(state, 'allocation', item.id))
export const approvedCredits = (state: Payables) => state.credits.filter(item => item.status === 'Approved' && !reversed(state, 'credit', item.id))

export function invoiceBalance(state: Payables, invoice: Invoice) {
  const approved = invoice.status === 'Approved' ? invoiceVersion(invoice).total.amount : 0n
  const paid = sum(activeAllocations(state).filter(item => item.invoiceId === invoice.id), item => item.money.amount)
  const credit = sum(approvedCredits(state).filter(item => item.invoiceId === invoice.id), item => item.money.amount)
  return { approved, paid, credit, outstanding: approved - paid - credit }
}

export function settlementLabel(state: Payables, invoice: Invoice) {
  if (invoice.status !== 'Approved') return invoice.status
  const balance = invoiceBalance(state, invoice)
  if (!balance.outstanding) return balance.paid === balance.approved ? 'Fully paid' : 'Settled with credit'
  return balance.paid > 0n ? 'Partially paid' : balance.credit > 0n ? 'Partially credited' : 'Unpaid'
}

export const unallocated = (state: Payables, payment: Payment) => payment.money.amount -
  sum(activeAllocations(state).filter(item => item.paymentId === payment.id), item => item.money.amount)
export function remainingPaymentCapacity(state: Payables, supplierId: string, currency: SupplierCurrency, exclude?: string) {
  const balances = state.invoices.filter(item => item.supplier.id === supplierId && invoiceVersion(item).total.currency === currency)
  const unassigned = state.payments.filter(item => item.supplierId === supplierId && item.money.currency === currency &&
    item.status !== 'Rejected' && item.id !== exclude)
  return sum(balances, item => invoiceBalance(state, item).outstanding) - sum(unassigned, item => unallocated(state, item))
}

export function payableSummary(state: Payables, invoices: readonly Invoice[], today: string, through: string) {
  return supplierCurrencies.map(currency => {
    const rows = invoices.filter(item => invoiceVersion(item).total.currency === currency)
    const approved = rows.filter(item => item.status === 'Approved')
    const open = approved.filter(item => invoiceBalance(state, item).outstanding > 0n)
    return { currency, approved: sum(approved, item => invoiceBalance(state, item).approved),
      paid: sum(approved, item => invoiceBalance(state, item).paid), outstanding: sum(open, item => invoiceBalance(state, item).outstanding),
      credits: sum(approved, item => invoiceBalance(state, item).credit),
      pending: sum(rows.filter(item => item.status !== 'Approved'), item => invoiceVersion(item).total.amount),
      overdue: open.filter(item => invoiceVersion(item).dueDay < today).length,
      upcoming: open.filter(item => invoiceVersion(item).dueDay >= today && invoiceVersion(item).dueDay <= through).length }
  })
}

export function accountRows(state: Payables, supplierId: string): StatementRow[] {
  const invoices = state.invoices.filter(item => item.supplier.id === supplierId)
  const refs = new Map(invoices.map(item => [item.id, item.reference]))
  const payments = state.payments.filter(item => item.supplierId === supplierId)
  const paymentRefs = new Map(payments.map(item => [item.id, item.reference]))
  const allocations = state.allocations.filter(item => refs.has(item.invoiceId))
  const credits = state.credits.filter(item => refs.has(item.invoiceId))
  const rows: StatementRow[] = []
  for (const invoice of invoices) {
    const { total } = invoiceVersion(invoice)
    if (invoice.approval) rows.push({ id: invoice.approval.id, at: invoice.approval.at, kind: 'Approved obligation',
      reference: invoice.reference, invoice: invoice.reference, currency: total.currency, amount: total.amount, php: total.php, delta: total.amount })
  }
  for (const payment of payments) {
    const invoice = refs.get(payment.invoiceId) ?? ''
    const { amount, php, currency } = payment.money
    rows.push({ id: payment.id, at: payment.at, kind: 'Payment recorded', reference: payment.reference, invoice, currency, amount, php, delta: 0n })
    if (payment.decision) rows.push({ id: payment.decision.id, at: payment.decision.at, kind: payment.status === 'Verified' ? 'Verified payment' : 'Payment rejected',
      reference: payment.reference, invoice, currency, amount, php, delta: 0n })
  }
  for (const allocation of allocations) {
    const { amount, php, currency } = allocation.money
    rows.push({ id: allocation.id, at: allocation.at, kind: 'Payment allocation', reference: paymentRefs.get(allocation.paymentId) ?? allocation.paymentId,
      invoice: refs.get(allocation.invoiceId)!, currency, amount, php, delta: -amount })
  }
  for (const credit of credits) {
    const { amount, php, currency } = credit.money
    rows.push({ id: credit.id, at: credit.at, kind: 'Credit submitted', reference: credit.reference, invoice: refs.get(credit.invoiceId)!, currency,
      amount, php, delta: 0n })
    if (credit.decision) rows.push({ id: credit.decision.id, at: credit.decision.at, kind: credit.status === 'Approved' ? 'Approved credit' : 'Credit rejected',
      reference: credit.reference, invoice: refs.get(credit.invoiceId)!, currency, amount, php, delta: credit.status === 'Approved' ? -amount : 0n })
  }
  for (const adjustment of state.adjustments.filter(item => refs.has(item.invoiceId))) {
    const original = adjustment.target === 'allocation' ? allocations.find(item => item.id === adjustment.targetId) :
      credits.find(item => item.id === adjustment.targetId)
    if (!original) continue
    const { amount, php, currency } = original.money
    rows.push({ id: adjustment.id, at: adjustment.at, kind: adjustment.target === 'allocation' ? 'Allocation reversal' : 'Credit reversal',
      reference: 'ADJ-' + adjustment.id, invoice: refs.get(adjustment.invoiceId)!, currency, amount, php, delta: amount })
  }
  const sequence = new Map(state.audit.map((item, index) => [item.id, index]))
  return rows.sort((left, right) => left.at.localeCompare(right.at) || (sequence.get(left.id) ?? 0) - (sequence.get(right.id) ?? 0))
}

export function buildStatement(state: Payables, supplier: PurchaseOrder['supplier'], from: string, through: string, entry: ChangeIdentity): Statement {
  const rows = accountRows(state, supplier.id).filter(item => dayFrom(item.at) <= through)
  const balances = supplierCurrencies.map(currency => {
    const values = rows.filter(item => item.currency === currency)
    return { currency, opening: sum(values.filter(item => dayFrom(item.at) < from), item => item.delta), closing: sum(values, item => item.delta) }
  })
  const open = new Map<string, { reference: string; currency: SupplierCurrency; amount: bigint }>()
  for (const item of rows) {
    if (!item.delta) continue
    open.set(item.invoice, { reference: item.invoice, currency: item.currency, amount: (open.get(item.invoice)?.amount ?? 0n) + item.delta })
  }
  return { ...entry, supplier: structuredClone(supplier), from, through, balances,
    rows: rows.filter(item => dayFrom(item.at) >= from), outstanding: [...open.values()].filter(item => item.amount > 0n) }
}
