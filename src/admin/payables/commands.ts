import { currentVersion, type PurchaseOrder } from '../purchase-orders/model.ts'
import { chargeKeys } from '../purchase-orders/money.ts'
import { latestCases } from '../receiving/model.ts'
import { isDay, type ChangeIdentity } from '../shipments/model.ts'
import { supplierCurrencies, supplierName, type SupplierCurrency } from '../suppliers/model.ts'
import { activeAllocations, buildStatement, invoiceBalance, remainingPaymentCapacity, reversed, unallocated } from './ledger.ts'
import { canManagePayables, creditReasons, invoiceVersion, type Credit, type DocumentedCharge, type Invoice, type InvoiceLine,
  type InvoiceVersion, type Payables, type Payment } from './model.ts'
import { findRate, minorAmount, snapshotMoney, sum, type ChargeCategory } from './money.ts'
import { approvedOrder, orderEvidence, reconcileInvoice, type PayablesContext } from './reconciliation.ts'

export type InvoiceInput = {
  supplierReference: string; invoiceDay: string; dueDay: string; terms: string; notes: string
  currency: SupplierCurrency; rateId: string; shipmentIds: string[]; receiptIds: string[]
  lines: { lineId: string; units: string; price: string }[]
  charges: { category: ChargeCategory; amount: string; reference: string; description: string }[]
}
export type PayablesAction =
  | { type: 'invoice'; reference: string; orderId: string; versionId: string; input: InvoiceInput }
  | { type: 'revise'; invoiceId: string; input: InvoiceInput; reason: string }
  | { type: 'review' | 'dispute' | 'approve-invoice'; invoiceId: string; reason: string }
  | { type: 'payment'; reference: string; invoiceId: string; transaction: string; date: string; currency: SupplierCurrency; rateId: string
      amount: string; method: string; notes: string }
  | { type: 'verify-payment'; paymentId: string; approve: boolean; reason: string }
  | { type: 'allocate'; paymentId: string; invoiceId: string; amount: string; reason: string }
  | { type: 'credit'; reference: string; invoiceId: string; caseId: string; amount: string; category: Credit['category']; reason: string; document: string }
  | { type: 'review-credit'; creditId: string; approve: boolean; reason: string }
  | { type: 'reverse'; target: 'allocation' | 'credit'; targetId: string; reason: string; evidence: string }
  | { type: 'statement'; supplierId: string; from: string; through: string }
export type PayablesCommand = PayablesAction & { expected: number }
type Result = { state: Payables; id: string } | { error: string }

const error = (message: string) => ({ error: message })
const normalize = (value: string) => value.trim().toUpperCase()
const validReference = (value: string) => /^[A-Z0-9][A-Z0-9._/-]{1,63}$/.test(value)
function record(state: Payables, entry: ChangeIdentity, subject: string, supplierId: string, action: string, detail: string): Result {
  return { state: { ...state, audit: [...state.audit, { ...entry, subject, supplierId, action, detail }] }, id: subject }
}

function newInvoiceVersion(state: Payables, context: PayablesContext, order: PurchaseOrder, input: InvoiceInput,
  entry: ChangeIdentity, reason: string, invoiceId?: string): { version: InvoiceVersion } | { error: string } {
  const { currency } = input
  const supplierReference = normalize(input.supplierReference)
  const invoiceDay = input.invoiceDay.trim()
  const dueDay = input.dueDay.trim()
  if (!validReference(supplierReference) || state.invoices.some(item => item.supplier.id === order.supplier.id && item.id !== invoiceId &&
    item.versions.some(version => version.supplierReference === supplierReference))) {
    return error('Record a unique supplier invoice reference for this supplier.')
  }
  if (!supplierCurrencies.includes(currency) || !isDay(invoiceDay) || invoiceDay > context.today || !isDay(dueDay) || dueDay < invoiceDay) {
    return error('Enter a supported currency, a valid invoice date and a due date on or after the invoice date.')
  }
  const fx = findRate(context.rates, currency, input.rateId, invoiceDay, entry)
  if (!fx) return error('Select a fictional FX snapshot for this currency effective on or before the invoice date.')
  const purchase = currentVersion(order)
  const sources = orderEvidence(context, order, purchase.id)
  const shipmentIds = [...new Set(input.shipmentIds)]
  const receiptIds = [...new Set(input.receiptIds)]
  if (shipmentIds.some(id => !sources.shipments.some(item => item.id === id)) ||
    receiptIds.some(id => !sources.receipts.some(item => item.id === id && shipmentIds.includes(item.shipmentId)))) {
    return error('Choose shipment and receiving references for this approved PO version, including the shipment for each receipt.')
  }
  const lines: InvoiceLine[] = []
  const seen = new Set<string>()
  for (const line of input.lines) {
    const amount = minorAmount(line.price.trim(), currency)
    if (!/^\d{1,8}$/.test(line.units.trim()) || BigInt(line.units) <= 0n || amount === undefined ||
      !purchase.lines.some(item => item.id === line.lineId)) return error('Invoice lines require a PO line, positive whole quantity and valid unit price.')
    if (seen.has(line.lineId)) return error('Duplicate invoice lines must be consolidated or reviewed before saving.')
    seen.add(line.lineId)
    lines.push({ lineId: line.lineId, units: BigInt(line.units), price: amount })
  }
  if (!lines.length) return error('Enter at least one invoice merchandise line.')
  const charges: DocumentedCharge[] = []
  const chargeReferences = new Set<string>()
  for (const charge of input.charges) {
    const amount = minorAmount(charge.amount.trim(), currency)
    const reference = charge.reference.trim()
    const description = charge.description.trim()
    const key = charge.category + ':' + normalize(reference)
    if (!chargeKeys.includes(charge.category) || amount === undefined || !reference || !description || chargeReferences.has(key)) {
      return error('Use a valid documented charge, description and distinct evidence per charge category.')
    }
    chargeReferences.add(key)
    charges.push({ category: charge.category, amount, reference, description })
  }
  const merchandise = sum(lines, item => item.price * item.units)
  const total = snapshotMoney(merchandise + sum(charges, item => item.amount), fx)
  return { version: { ...entry, supplierReference, invoiceDay, dueDay, terms: input.terms.trim(),
    notes: input.notes.trim(), reason, shipmentIds, receiptIds, lines, charges, merchandise, total } }
}

function saveInvoice(state: Payables, context: PayablesContext, entry: ChangeIdentity,
  command: Extract<PayablesAction, { type: 'invoice' | 'revise' }>): Result {
  const previous = command.type === 'revise' ? state.invoices.find(item => item.id === command.invoiceId) : undefined
  if (command.type === 'revise' && (!previous || previous.status === 'Approved' || !command.reason.trim())) {
    return error('Revise only an unapproved invoice and record a reason.')
  }
  const orderId = command.type === 'invoice' ? command.orderId : previous?.orderId
  const versionId = command.type === 'invoice' ? command.versionId : previous?.poVersionId
  const order = context.orders.find(item => item.id === orderId)
  if (!order || !approvedOrder(order) || currentVersion(order).id !== versionId) return error('Choose the exact current approved purchase order version.')
  const reference = command.type === 'invoice' ? normalize(command.reference) : previous!.reference
  if (!validReference(reference) || command.type === 'invoice' && state.invoices.some(item =>
    item.supplier.id === order.supplier.id && item.reference === reference)) return error('Enter a unique invoice reference for this supplier.')
  const result = newInvoiceVersion(state, context, order, command.input, entry,
    command.type === 'revise' ? command.reason.trim() : 'Invoice created', previous?.id)
  if ('error' in result) return result
  const invoice: Invoice = previous ? { ...previous, versions: [...previous.versions, result.version], status: 'Draft' } : {
    id: entry.id, reference, supplier: structuredClone(order.supplier), orderId: order.id, orderReference: order.reference,
    destination: order.destination, poVersionId: versionId!, status: 'Draft', versions: [result.version],
  }
  return record({ ...state, invoices: previous ? state.invoices.map(item => item.id === invoice.id ? invoice : item) : [...state.invoices, invoice] },
    entry, invoice.id, invoice.supplier.id, previous ? 'Invoice modification' : 'Invoice creation', result.version.reason)
}

function invoiceDecision(state: Payables, context: PayablesContext, entry: ChangeIdentity,
  command: Extract<PayablesAction, { type: 'review' | 'dispute' | 'approve-invoice' }>): Result {
  const invoice = state.invoices.find(item => item.id === command.invoiceId)
  const reason = command.reason.trim()
  if (!invoice || invoice.status === 'Approved' || !reason ||
    (command.type === 'review' ? invoice.status !== 'Draft' : invoice.status !== 'Under Review')) {
    return error('Record a reason for an eligible invoice decision.')
  }
  const review = reconcileInvoice(state, context, invoice)
  if (command.type === 'approve-invoice' && review.issues.length) return error(review.issues[0])
  const status = command.type === 'review' ? 'Under Review' : command.type === 'dispute' ? 'Disputed' : 'Approved'
  const updated: Invoice = { ...invoice, status, approval: status === 'Approved'
    ? { ...entry, reason, evidence: review.evidence, rows: review.rows } : undefined }
  return record({ ...state, invoices: state.invoices.map(item => item.id === invoice.id ? updated : item) },
    entry, invoice.id, invoice.supplier.id, status === 'Approved' ? 'Invoice approval' : 'Invoice review decision', invoice.status + ' → ' + status + ' · ' + reason)
}

function recordPayment(state: Payables, context: PayablesContext, entry: ChangeIdentity,
  command: Extract<PayablesAction, { type: 'payment' }>): Result {
  const invoice = state.invoices.find(item => item.id === command.invoiceId && item.status === 'Approved')
  const reference = normalize(command.reference)
  const transaction = command.transaction.trim()
  const date = command.date.trim()
  if (!invoice || invoiceBalance(state, invoice).outstanding <= 0n || !supplierCurrencies.includes(command.currency) ||
    command.currency !== invoiceVersion(invoice).total.currency || !isDay(date) || date > context.today || date < invoiceVersion(invoice).invoiceDay ||
    !validReference(reference) || !transaction || !context.methods.includes(command.method)) {
    return error('Choose an outstanding invoice and enter its currency, a valid payment date, an approved preview method and a transaction reference.')
  }
  if (state.payments.some(item => item.reference === reference || item.supplierId === invoice.supplier.id &&
    normalize(item.transaction) === normalize(transaction))) return error('That payment or supplier transaction reference has already been recorded.')
  const amount = minorAmount(command.amount.trim(), command.currency)
  const fx = findRate(context.rates, command.currency, command.rateId, date, entry)
  if (!amount || !fx || amount > remainingPaymentCapacity(state, invoice.supplier.id, command.currency)) {
    return error('Use a positive amount within eligible outstanding balances and a matching recorded FX snapshot.')
  }
  const payment: Payment = { ...entry, reference, supplierId: invoice.supplier.id, invoiceId: invoice.id, date,
    money: snapshotMoney(amount, fx), method: command.method, transaction, notes: command.notes.trim(), status: 'Pending verification' }
  return record({ ...state, payments: [...state.payments, payment] }, entry, payment.id, payment.supplierId, 'Payment recording', reference)
}

function verifyPayment(state: Payables, entry: ChangeIdentity, command: Extract<PayablesAction, { type: 'verify-payment' }>): Result {
  const payment = state.payments.find(item => item.id === command.paymentId)
  const reason = command.reason.trim()
  if (!payment || payment.status !== 'Pending verification' || !reason || command.approve &&
    payment.money.amount > remainingPaymentCapacity(state, payment.supplierId, payment.money.currency, payment.id)) {
    return error('Verify a pending eligible payment with a reason and an available outstanding balance.')
  }
  const updated: Payment = { ...payment, status: command.approve ? 'Verified' : 'Rejected', decision: { ...entry, reason } }
  return record({ ...state, payments: state.payments.map(item => item.id === payment.id ? updated : item) }, entry, payment.id,
    payment.supplierId, 'Payment verification', payment.status + ' → ' + updated.status + ' · ' + reason)
}

function allocate(state: Payables, entry: ChangeIdentity, command: Extract<PayablesAction, { type: 'allocate' }>): Result {
  const payment = state.payments.find(item => item.id === command.paymentId && item.status === 'Verified')
  const invoice = state.invoices.find(item => item.id === command.invoiceId && item.status === 'Approved')
  const reason = command.reason.trim()
  if (!payment || !invoice || payment.supplierId !== invoice.supplier.id || payment.money.currency !== invoiceVersion(invoice).total.currency || !reason) {
    return error('Allocate a verified payment to an approved invoice for the same supplier and original currency, with a reason.')
  }
  if (activeAllocations(state).some(item => item.paymentId === payment.id && item.invoiceId === invoice.id)) {
    return error('A payment already has an active allocation to this invoice.')
  }
  const amount = minorAmount(command.amount.trim(), payment.money.currency)
  if (!amount || amount > unallocated(state, payment) || amount > invoiceBalance(state, invoice).outstanding) {
    return error('The allocation must fit both the unallocated payment amount and the outstanding invoice balance.')
  }
  const allocation = { ...entry, paymentId: payment.id, invoiceId: invoice.id, money: snapshotMoney(amount, payment.money.fx), reason }
  return record({ ...state, allocations: [...state.allocations, allocation] }, entry, allocation.id, payment.supplierId,
    'Payment allocation', payment.reference + ' → ' + invoice.reference + ' · ' + reason)
}

function submitCredit(state: Payables, context: PayablesContext, entry: ChangeIdentity,
  command: Extract<PayablesAction, { type: 'credit' }>): Result {
  const invoice = state.invoices.find(item => item.id === command.invoiceId && item.status === 'Approved')
  const reference = normalize(command.reference)
  const reason = command.reason.trim()
  const document = command.document.trim()
  if (!invoice || !validReference(reference) || !creditReasons.includes(command.category) || !reason || !document ||
    state.credits.some(item => item.reference === reference && state.invoices.find(invoice => invoice.id === item.invoiceId)?.supplier.id === invoice.supplier.id)) {
    return error('Record a unique credit note and supporting reference for an approved supplier invoice.')
  }
  const sources = context.receipts.filter(receipt => !receipt.cancelled && receipt.supplierId === invoice.supplier.id && receipt.branch === invoice.destination)
  if (command.caseId && !sources.flatMap(latestCases).some(item => item.caseId === command.caseId &&
    item.line.orderId === invoice.orderId && item.line.versionId === invoice.poVersionId)) return error('Select a discrepancy for the exact approved PO version.')
  const { total } = invoiceVersion(invoice)
  const amount = minorAmount(command.amount.trim(), total.currency)
  if (!amount) return error('Use a positive credit amount in the invoice currency.')
  const credit: Credit = { ...entry, reference, invoiceId: invoice.id, category: command.category, caseId: command.caseId,
    money: snapshotMoney(amount, total.fx), reason, document, status: 'Pending review' }
  return record({ ...state, credits: [...state.credits, credit] }, entry, credit.id, invoice.supplier.id, 'Credit note submission', reference)
}

function reviewCredit(state: Payables, entry: ChangeIdentity, command: Extract<PayablesAction, { type: 'review-credit' }>): Result {
  const credit = state.credits.find(item => item.id === command.creditId && item.status === 'Pending review')
  const invoice = credit && state.invoices.find(item => item.id === credit.invoiceId)
  const reason = command.reason.trim()
  if (!credit || !invoice || !reason) return error('Review a pending credit note and record an Administrator decision reason.')
  if (command.approve && (credit.money.amount > invoiceBalance(state, invoice).outstanding ||
    credit.money.amount > remainingPaymentCapacity(state, invoice.supplier.id, credit.money.currency))) {
    return error('This credit would exceed the balance or leave a recorded payment without an eligible balance. Finance review is required.')
  }
  const updated: Credit = { ...credit, status: command.approve ? 'Approved' : 'Rejected', decision: { ...entry, reason } }
  return record({ ...state, credits: state.credits.map(item => item.id === credit.id ? updated : item) },
    entry, credit.id, invoice.supplier.id, command.approve ? 'Credit approval' : 'Credit rejection', credit.reference + ' · ' + reason)
}

function reverse(state: Payables, entry: ChangeIdentity, command: Extract<PayablesAction, { type: 'reverse' }>): Result {
  const target = command.target === 'allocation' ? state.allocations.find(item => item.id === command.targetId) :
    state.credits.find(item => item.id === command.targetId && item.status === 'Approved')
  const invoice = target && state.invoices.find(item => item.id === target.invoiceId)
  const reason = command.reason.trim()
  const evidence = command.evidence.trim()
  if (!invoice || !target || !reason || !evidence || reversed(state, command.target, target.id)) {
    return error('Record evidence and a reason for an eligible, unreversed allocation or approved credit.')
  }
  return record({ ...state, adjustments: [...state.adjustments, { ...entry, invoiceId: invoice.id, target: command.target,
    targetId: target.id, reason, evidence }] }, entry, entry.id, invoice.supplier.id, 'Account adjustment',
  command.target + ' reversal · ' + reason + ' · ' + evidence)
}

export function applyPayablesCommand(state: Payables, command: PayablesCommand, context: PayablesContext): Result {
  if (!canManagePayables(context.actor)) return error('Verified Organization Administrator access is required for supplier finance.')
  if (command.expected !== state.audit.length || state.audit.some(item => item.id === context.key)) {
    return error('This finance action is stale or already recorded. Review the current record.')
  }
  const entry = { id: context.key, at: context.at, actor: context.actor.id, actorName: context.actor.name }
  switch (command.type) {
    case 'invoice': case 'revise': return saveInvoice(state, context, entry, command)
    case 'review': case 'dispute': case 'approve-invoice': return invoiceDecision(state, context, entry, command)
    case 'payment': return recordPayment(state, context, entry, command)
    case 'verify-payment': return verifyPayment(state, entry, command)
    case 'allocate': return allocate(state, entry, command)
    case 'credit': return submitCredit(state, context, entry, command)
    case 'review-credit': return reviewCredit(state, entry, command)
    case 'reverse': return reverse(state, entry, command)
    case 'statement': {
      const supplier = context.suppliers.find(item => item.id === command.supplierId)
      if (!supplier || !isDay(command.from) || !isDay(command.through) || command.from > command.through || command.through > context.today) {
        return error('Choose a supplier and a valid statement period through today.')
      }
      const profile = { id: supplier.id, name: supplierName(supplier), legalName: supplier.legalName, code: supplier.code,
        address: supplier.address, contact: supplier.contactPerson, email: supplier.email, phone: supplier.phone }
      const statement = buildStatement(state, profile, command.from, command.through, entry)
      return record({ ...state, statements: [...state.statements, statement] }, entry, entry.id, profile.id,
        'Statement generation', command.from + ' through ' + command.through)
    }
  }
}
