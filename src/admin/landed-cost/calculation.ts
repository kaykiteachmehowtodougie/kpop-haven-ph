import type { AdminProduct } from '../model.ts'
import { activeAllocations, invoiceBalance } from '../payables/ledger.ts'
import { invoiceVersion, type Payables } from '../payables/model.ts'
import { minorAmount, minimum, originalDecimal, sum } from '../payables/money.ts'
import { approvalFor, type PurchaseOrder } from '../purchase-orders/model.ts'
import { currentCounts, lineClassification, receivingBalance, type Receipt } from '../receiving/model.ts'
import { postDispatch, type Shipment } from '../shipments/model.ts'
import type { SupplierCurrency } from '../suppliers/model.ts'
import type { Rate } from '../suppliers/quotation.ts'
import { convertCentavos, validRate } from '../suppliers/quote-money.ts'

export const costPath = '/admin/landed-cost'
export const methods = ['Equal per unit', 'Product quantity', 'Merchandise value', 'Weight', 'Volume', 'Manual PHP amounts'] as const
export const bases = ['Accepted units', 'Posted units'] as const
export const treatments = ['Eligible merchandise only', 'Spread damaged and rejected merchandise'] as const
export type Method = typeof methods[number]
export type Basis = typeof bases[number]
export type Treatment = typeof treatments[number]
export type CostSources = { orders: readonly PurchaseOrder[]; receipts: readonly Receipt[]; payables: Payables; products: readonly AdminProduct[] }
export type Options = { method: Method; basis: Basis; treatment: Treatment; selected: string[]; measures: Record<string, string>;
  measurementEvidence: string; manual: Record<string, Record<string, string>> }
export const initialOptions: Options = { method: methods[0], basis: bases[0], treatment: treatments[0], selected: [], measures: {}, measurementEvidence: '', manual: {} }
type Origin = { currency: SupplierCurrency; amount: bigint; fx?: Rate; php?: bigint }
export type Expense = Origin & { id: string; reference: string; category: string; stage: string; verified: boolean; scope: string[]; source: string }
const referenceKey = (reference: string) => reference.trim().toUpperCase().replace(/\s+/g, ' ')
export const expenseKey = (supplier: string, expense: Expense) => JSON.stringify([supplier, referenceKey(expense.reference)])
export const divideHalfUp = (total: bigint, divisor: bigint) => divisor > 0n ? (total + divisor / 2n) / divisor : undefined
export function priced(amount: bigint, currency: SupplierCurrency, fx?: Rate): Origin {
  const valid = fx && fx.base === currency && fx.target === 'PHP' && validRate(fx.rate) && fx.source && fx.effectiveOn && fx.recordedAt && fx.id
  return { amount, currency, fx, php: valid ? convertCentavos(originalDecimal(amount, currency), fx.rate) : undefined }
}

// Floors each share, then awards residual cents by remainder and original manifest order.
export function distribute(amount: bigint, weights: readonly bigint[]) {
  const denominator = sum(weights, value => value)
  if (!denominator) return undefined
  const floors = weights.map(value => amount * value / denominator)
  const remainder = amount - sum(floors, value => value)
  const priority = weights.map((value, index) => ({ index, fraction: amount * value % denominator }))
    .sort((left, right) => left.fraction === right.fraction ? left.index - right.index : left.fraction > right.fraction ? -1 : 1)
  const adjusted = new Set(priority.slice(0, Number(remainder)).map(row => row.index))
  return floors.map((floor, index) => ({ amount: floor + (adjusted.has(index) ? 1n : 0n), residual: adjusted.has(index) ? 1n : 0n }))
}

const measure = (value = '') => /^\d{1,9}(?:\.\d{1,3})?$/.test(value)
  ? BigInt(value.split('.')[0]) * 1000n + BigInt((value.split('.')[1] ?? '').padEnd(3, '0')) : 0n
const issue = (key: string, detail: string, blocking = true) => ({ key, detail, blocking })

export function shipmentCosts(shipment: Shipment, source: CostSources) {
  const receipts = source.receipts.filter(item => item.shipmentId === shipment.id && !item.cancelled)
  const invoices = source.payables.invoices.filter(item => invoiceVersion(item).shipmentIds.includes(shipment.id))
  const approved = invoices.filter(item => item.status === 'Approved' && item.approval)
  const lines = shipment.manifest.map(line => {
    const order = source.orders.find(item => item.id === line.orderId && item.supplier.id === shipment.supplierId)
    const version = order?.versions.find(item => item.id === line.versionId)
    const po = version?.lines.find(item => item.id === line.lineId && item.quote.id === line.quoteId &&
      item.quote.productId === line.productId && item.quote.variantId === line.variantId)
    const quote = order && version && approvalFor(order, version) ? po?.quote : undefined
    const counts = receipts.flatMap(receipt => currentCounts(receipt).filter(item => item.allocation.id === line.id)
      .map(count => ({ receipt, count, qty: lineClassification(receipt, count) })))
    const product = source.products.find(item => item.id === line.productId)
    const evidence = approved.flatMap(invoice => {
      const snapshot = invoiceVersion(invoice)
      const invoiceLine = snapshot.lines.find(item => item.lineId === line.lineId)
      const claims = invoice.approval?.evidence.filter(item => item.manifestId === line.id && counts.some(row => row.receipt.id === item.receiptId)) ?? []
      const units = sum(claims, item => item.units)
      if (!invoiceLine || !units || invoice.orderId !== line.orderId || invoice.poVersionId !== line.versionId) return []
      const origin = priced(invoiceLine.price * units, snapshot.total.currency, snapshot.total.fx)
      const quoted = quote && priced((minorAmount(quote.unitPrice, quote.currency) ?? 0n) * units, quote.currency, quote.fx)
      const comparable = quoted?.currency === origin.currency && quoted.amount === origin.amount && quoted.php !== undefined && origin.php !== undefined
      return [{ reference: invoice.reference, units, origin, nativePrice: invoiceLine.price, quoteVariance: comparable ? origin.php! - quoted.php! : undefined,
        priceMismatch: Boolean(quoted && (quoted.currency !== origin.currency || quoted.amount !== origin.amount)), receipts: claims.map(row => row.receiptId) }]
    })
    return { line, quote, artist: product?.artist ?? '', category: product?.category ?? '', ordered: po?.units ?? line.ordered,
      dispatched: postDispatch(shipment) ? line.units : 0n, physical: sum(counts, row => row.count.physical), accepted: sum(counts, row => row.qty.accepted),
      posted: sum(counts, row => row.qty.posted), postingApproved: sum(counts, row => row.qty.approved + row.qty.posted),
      damaged: sum(counts, row => row.qty.damaged), rejected: sum(counts, row => row.qty.rejected), pending: sum(counts, row => row.qty.awaiting),
      quarantined: sum(counts, row => row.qty.quarantined), missing: receivingBalance(receipts, shipment.id, line).missing,
      receiptRefs: counts.map(row => row.receipt.reference), evidence,
      postingRefs: counts.flatMap(row => row.receipt.postings.filter(item => item.lineId === line.id)
        .flatMap(item => item.events.filter(event => event.status === 'Posted' && event.movement).map(event => event.movement!))) }
  })
  const expenses: Expense[] = shipment.expenses.map(item => ({ ...priced(minorAmount(item.amount, item.currency, false) ?? 0n, item.currency, item.fx),
    id: item.id, reference: item.source, category: item.category, stage: item.type, verified: item.verification === 'Verified in preview',
    scope: [], source: item.verification }))
  for (const invoice of approved) {
    const snapshot = invoiceVersion(invoice)
    for (const [index, charge] of snapshot.charges.entries()) expenses.push({ ...priced(charge.amount, snapshot.total.currency, snapshot.total.fx),
      id: invoice.id + ':' + index, reference: charge.reference, category: charge.category, stage: 'Approved invoice charge',
      verified: snapshot.shipmentIds.length === 1, scope: lines.filter(row => row.evidence.some(item => item.reference === invoice.reference)).map(row => row.line.id),
      source: invoice.reference + (snapshot.shipmentIds.length === 1 ? '' : ' · shipment attribution unavailable') })
  }
  const settlement = invoices.map(invoice => {
    const original = invoiceVersion(invoice).total
    const allocations = activeAllocations(source.payables).filter(item => item.invoiceId === invoice.id &&
      source.payables.payments.some(payment => payment.id === item.paymentId && payment.status === 'Verified'))
    const attributable = invoiceVersion(invoice).shipmentIds.length === 1
    const variance = attributable && allocations.length && allocations.every(item => item.money.currency === original.currency) ? sum(allocations, item =>
      item.money.php - (priced(item.money.amount, original.currency, original.fx).php ?? item.money.php)) : undefined
    return { reference: invoice.reference, status: invoice.status, original, balance: invoiceBalance(source.payables, invoice), attributable, variance,
      allocations: allocations.map(item => ({ reference: source.payables.payments.find(payment => payment.id === item.paymentId)?.reference ?? '', ...item.money })) }
  })
  return { shipment, lines, expenses, settlement, customs: shipment.customs.at(-1)?.assessmentReference ?? '',
    receivingCases: receipts.flatMap(receipt => [...new Map(receipt.cases.map(item => [item.caseId, item])).values()].map(item => ({ reference: item.reference, category: item.category, status: item.status }))) }
}

export type ShipmentCosts = ReturnType<typeof shipmentCosts>
export function calculate(input: ShipmentCosts, options: Options) {
  const { shipment, expenses } = input
  const issues = [] as ReturnType<typeof issue>[]
  const lines = input.lines.map(row => {
    const { quote, evidence } = row
    const units = options.basis === 'Posted units' ? row.posted : row.accepted
    const costUnits = units + (options.treatment === 'Spread damaged and rejected merchandise' && units ? row.damaged + row.rejected : 0n)
    let remaining = units
    const invoice = evidence.flatMap(item => {
      const claimed = minimum(remaining, item.units)
      remaining -= claimed
      return claimed ? [{ ...item, units: claimed, origin: priced(item.nativePrice * claimed, item.origin.currency, item.origin.fx) }] : []
    })
    const estimatedUnits = costUnits - sum(invoice, item => item.units)
    const estimate = quote && estimatedUnits ? priced((minorAmount(quote.unitPrice, quote.currency) ?? 0n) * estimatedUnits, quote.currency, quote.fx) : undefined
    if (units && (!quote || estimate?.php === undefined && estimatedUnits > 0n || invoice.some(item => item.origin.php === undefined))) {
      issues.push(issue('fx-' + row.line.id, row.line.variant + ' is missing approved merchandise or FX evidence.'))
    }
    if (estimatedUnits > 0n) issues.push(issue('estimate-' + row.line.id, row.line.variant + ' includes ' + estimatedUnits + ' units at the approved PO quotation basis.', false))
    if (options.basis === 'Posted units' && row.posted !== row.accepted && invoice.length) {
      issues.push(issue('posting-' + row.line.id, 'Invoice claims cannot be matched exactly to a subset of accepted postings. Posted-basis attribution is provisional.'))
    }
    if (evidence.some(item => item.priceMismatch || item.quoteVariance !== undefined && item.quoteVariance !== 0n)) {
      issues.push(issue('invoice-' + row.line.id, row.line.variant + ' has an invoice price, currency or FX difference.', false))
    }
    if (row.dispatched > row.physical || row.pending || row.quarantined || row.dispatched < row.line.units) {
      issues.push(issue('receiving-' + row.line.id, row.line.variant + ' has incomplete dispatch, receiving or inspection.', false))
    }
    const merchandise = sum(invoice, item => item.origin.php ?? 0n) + (estimate?.php ?? 0n)
    return { ...row, units, costUnits, invoice, estimate, merchandise }
  })
  const selected = expenses.filter(item => options.selected.includes(item.id))
  const references = new Set<string>()
  if (!postDispatch(shipment) || shipment.cancelled || !lines.some(row => row.units)) issues.push(issue('quantity', 'A dispatched, noncancelled shipment with eligible units is required.'))
  if (new Set(options.selected).size !== options.selected.length || selected.length !== options.selected.length) issues.push(issue('selection', 'One or more selected expense references are duplicated or unavailable.'))
  if (shipment.manifest.length && !expenses.length) issues.push(issue('expense-register', 'No documented shipment expense amounts are available.', false))
  if (input.customs && !expenses.some(item => item.category === 'Customs assessment')) issues.push(issue('customs', 'Customs assessment reference has no corresponding documented amount.', false))
  const byReference = new Map<string, number>()
  for (const expense of expenses) byReference.set(referenceKey(expense.reference), (byReference.get(referenceKey(expense.reference)) ?? 0) + 1)
  for (const [reference, count] of byReference) if (count > 1) {
    issues.push(issue('reference-' + reference, reference + ' has multiple expense records. Review which record describes the eligible charge.', false))
  }
  for (const expense of expenses) {
    const earlier = expenses.find(item => item.id !== expense.id && item.category === expense.category &&
      referenceKey(item.reference) === referenceKey(expense.reference) && (item.stage === 'Quoted' || item.stage === 'Estimated'))
    if (earlier?.php !== undefined && expense.php !== undefined && expense.stage !== earlier.stage && earlier.php !== expense.php) {
      issues.push(issue('difference-' + expense.id, expense.reference + ' has a ' + (expense.php - earlier.php) + ' PHP-centavo difference against its earlier quote or estimate.', false))
    }
  }
  for (const expense of expenses.filter(item => !options.selected.includes(item.id))) {
    issues.push(issue('omitted-' + expense.id, expense.reference + ' remains unallocated' + (expense.php === undefined ? ' with incomplete FX evidence.' : '.'), false))
  }
  const allocations = selected.flatMap(expense => {
    const key = expenseKey(shipment.supplierId, expense)
    if (!expense.reference.trim() || references.has(key)) {
      issues.push(issue('duplicate-' + expense.id, expense.reference + ' is duplicated or lacks a stable expense reference.'))
      return []
    }
    references.add(key)
    if (expense.php === undefined || expense.stage === 'Approved invoice charge' && (!expense.verified || !expense.scope.length)) {
      issues.push(issue('expense-' + expense.id, expense.reference + ' is missing FX or unambiguous shipment attribution.'))
      return []
    }
    if (!expense.verified || expense.stage === 'Estimated' || expense.stage === 'Quoted') {
      issues.push(issue('verification-' + expense.id, expense.reference + ' is only eligible for a provisional comparison.'))
    }
    const eligible = lines.filter(row => row.units && (!expense.scope.length || expense.scope.includes(row.line.id)))
    const weights = eligible.map(row => {
      switch (options.method) {
        case 'Equal per unit': return row.units
        case 'Product quantity': return row.dispatched
        case 'Merchandise value': return row.merchandise
        case 'Weight': case 'Volume': return measure(options.measures[row.line.id])
        case 'Manual PHP amounts': return minorAmount(options.manual[expense.id]?.[row.line.id] ?? '', 'PHP', false) ?? -1n
      }
    })
    const manual = options.method === 'Manual PHP amounts'
    const measurement = options.method === 'Weight' || options.method === 'Volume'
    const complete = eligible.length && (manual ? weights.every(value => value >= 0n) && sum(weights, value => value) === expense.php :
      weights.every(value => value > 0n) && (!measurement || options.measurementEvidence.trim()))
    if (!complete) {
      issues.push(issue('basis-' + expense.id, expense.reference + ' has missing allocation inputs or manual amounts that do not reconcile.'))
      return []
    }
    const split = manual ? weights.map(amount => ({ amount, residual: 0n })) : distribute(expense.php, weights)!
    return [{ expense, method: options.method, shares: eligible.map((row, index) => ({ lineId: row.line.id, basis: weights[index], ...split[index] })),
      difference: expense.php - sum(split, item => item.amount), residual: sum(split, item => item.residual) }]
  })
  const rows = lines.map(row => {
    const allocated = sum(allocations.flatMap(item => item.shares).filter(item => item.lineId === row.line.id), item => item.amount)
    return { ...row, allocated, total: row.merchandise + allocated, unit: divideHalfUp(row.merchandise + allocated, row.units) }
  })
  return { rows, issues, allocations, merchandise: sum(rows, row => row.merchandise), expenses: sum(rows, row => row.allocated),
    total: sum(rows, row => row.total), units: sum(rows, row => row.units) }
}

export type Calculation = ReturnType<typeof calculate>
