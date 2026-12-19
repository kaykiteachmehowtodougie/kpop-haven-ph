import type { AdminProduct } from '../model.ts'
import { activeAllocations, invoiceBalance, payableSummary, settlementLabel, unallocated } from '../payables/ledger.ts'
import { invoiceVersion, payablesPath, type Payables } from '../payables/model.ts'
import { sum } from '../payables/money.ts'
import { reconcileInvoice } from '../payables/reconciliation.ts'
import { currentVersion, type PurchaseOrder } from '../purchase-orders/model.ts'
import { latestCases, receivingBalance, receivingPath, type Receipt } from '../receiving/model.ts'
import { dayFrom, daysBetween, latestExceptions, shipmentPath, type Shipment } from '../shipments/model.ts'
import { documentTypes, procurementEligible, supplierCurrencies, type Supplier } from '../suppliers/model.ts'
import { effectiveQuoteStatus, type ProcurementState } from '../suppliers/quotation.ts'
import { convertCentavos } from '../suppliers/quote-money.ts'
import { average, deliveryPerformance, fulfillmentPerformance, inPeriod, lineKey, percent, qualityPerformance, receiptLines, type Period } from './operations.ts'

export type Sources = { suppliers: readonly Supplier[]; products: readonly AdminProduct[]; procurement: ProcurementState;
  orders: readonly PurchaseOrder[]; shipments: readonly Shipment[]; receipts: readonly Receipt[]; payables: Payables; today: string }
export type Filters = Period & { supplier: string; country: string; type: string; category: string; artist: string;
  product: string; variant: string; currency: string; status: string }
export const defaultFilters = (today: string): Filters => ({ supplier: '', country: '', type: '', category: '', artist: '', product: '',
  variant: '', currency: '', status: '', from: '', through: today })
export const variantKey = (product: string, variant: string) => JSON.stringify([product, variant])

export function documentation(supplier: Supplier, today: string) {
  const rows = documentTypes.map(type => {
    const references = supplier.documents.filter(item => item.type === type)
    const complete = references.filter(item => item.reference && item.description && item.issuedOn && item.issuedOn <= today &&
      (!item.expiresOn || item.expiresOn >= today))
    return { type, references, complete: complete.length, missing: !references.length }
  })
  const complete = rows.filter(row => row.complete > 0).length
  return { rows, complete, possible: rows.length, rate: percent(BigInt(complete), BigInt(rows.length)) }
}

function quoteMetrics(source: Sources, suppliers: readonly Supplier[], match: (product: string, variant: string) => boolean, filters: Filters) {
  const rows = source.procurement.quotes.filter(quote => suppliers.some(supplier => supplier.id === quote.supplierId) &&
    match(quote.productId, quote.variantId) && (!filters.currency || filters.currency === quote.currency) && inPeriod(quote.quotedOn, filters))
    .map(quote => {
      const supplier = suppliers.find(item => item.id === quote.supplierId)!
      const status = effectiveQuoteStatus(source.procurement, quote, filters.through)
      const relationship = supplier.offers.find(item => item.id === quote.relationshipId)
      const eligible = status === 'Active' && procurementEligible(supplier) && relationship?.status === 'Active' &&
        source.products.some(item => item.id === quote.productId && !item.archived && item.variants.some(variant => variant.id === quote.variantId))
      const previous = source.procurement.quotes.find(item => item.id === quote.priorId)
      const originalPrevious = previous?.currency === quote.currency ? previous.unitPrice : undefined
      const missing = [!quote.leadDays && 'lead time', quote.shipping === '' && 'shipping', quote.handling === '' && 'handling',
        !quote.documentReference && 'document reference'].filter(Boolean).join(', ')
      return { quote, status, eligible, unit: convertCentavos(quote.unitPrice, quote.fx.rate), originalPrevious, missing }
    })
  const groups = [...new Set(rows.map(({ quote }) => variantKey(quote.productId, quote.variantId)))].map(key => {
    const history = rows.filter(({ quote }) => variantKey(quote.productId, quote.variantId) === key)
    const eligible = history.filter(row => row.eligible).sort((a, b) => a.unit === b.unit ? 0 : a.unit < b.unit ? -1 : 1)
    const count = BigInt(eligible.length)
    const amounts = sum(eligible, row => row.unit)
    return { key, quote: history[0].quote, history, eligible, low: eligible[0]?.unit, high: eligible.at(-1)?.unit,
      mean: count ? (amounts + count / 2n) / count : undefined }
  })
  return { rows, groups }
}

type Case = { id: string; supplierId: string; reference: string; category: string; status: string; decision: string;
  reviewer: string; first: string; last: string; sourcePath: string }
function discrepancyMetrics(source: Sources, shipments: readonly Shipment[], receipts: readonly Receipt[], invoices: Payables['invoices'],
  match: (product: string, variant: string) => boolean, filters: Filters) {
  const cases: Case[] = []
  for (const shipment of shipments) for (const entry of latestExceptions(shipment)) {
    const first = shipment.exceptions.find(item => item.exceptionId === entry.exceptionId)!.reportedOn
    if (inPeriod(first, filters)) cases.push({ id: entry.id, supplierId: shipment.supplierId, reference: entry.reference,
      category: entry.category, status: entry.status, decision: entry.resolution, reviewer: entry.actorName, first, last: dayFrom(entry.at),
      sourcePath: shipmentPath + '/' + shipment.id })
  }
  for (const receipt of receipts) for (const entry of latestCases(receipt)) {
    const first = dayFrom(receipt.cases.find(item => item.caseId === entry.caseId)?.at)
    if (match(entry.line.productId, entry.line.variantId) && inPeriod(first, filters)) cases.push({ id: entry.id, supplierId: receipt.supplierId,
      reference: entry.reference, category: entry.category, status: entry.status, decision: entry.resolution, reviewer: entry.actorName, first, last: dayFrom(entry.at),
      sourcePath: receivingPath + '/' + receipt.id })
  }
  for (const invoice of invoices.filter(item => item.status !== 'Approved')) {
    const version = invoiceVersion(invoice)
    const issues = reconcileInvoice(source.payables, source, invoice).issues
    for (const [index, issue] of issues.entries()) cases.push({ id: invoice.id + ':' + index, supplierId: invoice.supplier.id,
      reference: invoice.reference, category: invoiceIssueCategory(issue), status: invoice.status, decision: 'Unconfirmed review finding',
      reviewer: version.actorName, first: version.invoiceDay, last: dayFrom(version.at), sourcePath: payablesPath + '/invoices/' + invoice.id })
  }
  for (const credit of source.payables.credits.filter(item => item.status === 'Pending review')) {
    const invoice = invoices.find(item => item.id === credit.invoiceId)
    if (invoice && inPeriod(dayFrom(credit.at), filters)) cases.push({ id: credit.id, supplierId: invoice.supplier.id, reference: credit.reference,
      category: 'Open supplier credit request', status: credit.status, decision: 'Awaiting decision', reviewer: credit.actorName, first: dayFrom(credit.at),
      last: dayFrom(credit.at), sourcePath: payablesPath + '/invoices/' + invoice.id })
  }
  return cases
}

function invoiceIssueCategory(issue: string) {
  if (issue.includes('Unit price')) return 'Invoice price mismatch'
  if (issue.toLowerCase().includes('currency')) return 'Currency mismatch'
  if (issue.includes('quantity')) return 'Quantity mismatch'
  if (issue.includes('Duplicate')) return 'Duplicate invoice line'
  return 'Invoice evidence or charge discrepancy'
}

export function summarizeCases(cases: readonly Case[]) {
  const resolved = cases.filter(row => row.status === 'Resolved')
  const categories = new Map<string, number>()
  for (const row of cases) categories.set(row.category, (categories.get(row.category) ?? 0) + 1)
  return { total: cases.length, open: cases.length - resolved.length, resolved: resolved.length,
    averageDays: average(resolved.filter(row => row.first && row.last >= row.first).map(row => daysBetween(row.first, row.last))),
    categories: [...categories].sort((a, b) => b[1] - a[1]), cases }
}

export function analyze(source: Sources, filters: Filters) {
  const productScope = Boolean(filters.product || filters.variant || filters.artist || filters.category)
  const productIds = new Set(source.products.filter(item => (!filters.product || item.id === filters.product) &&
    (!filters.category || item.category === filters.category) && (!filters.artist || item.artist === filters.artist)).map(item => item.id))
  const match = (product: string, variant: string) => (!productScope || productIds.has(product)) &&
    (!filters.variant || variantKey(product, variant) === filters.variant)
  const suppliers = source.suppliers.filter(item => (!filters.supplier || item.id === filters.supplier) &&
    (!filters.country || item.country === filters.country) && (!filters.type || item.type === filters.type) &&
    (!filters.status || item.status === filters.status) && (!productScope || item.offers.some(offer => match(offer.productId, offer.variantId))))
  const supplierIds = new Set(suppliers.map(item => item.id))
  const moneyMatches = (currency: string) => !filters.currency || currency === filters.currency
  const matchingOrders = source.orders.filter(item => supplierIds.has(item.supplier.id) && moneyMatches(currentVersion(item).currency) &&
    currentVersion(item).lines.some(line => match(line.quote.productId, line.quote.variantId)))
  const matchingShipments = source.shipments.filter(item => supplierIds.has(item.supplierId) && moneyMatches(item.currency) &&
    item.manifest.some(line => match(line.productId, line.variantId)))
  const shipmentIds = new Set(matchingShipments.map(item => item.id))
  const matchingReceipts = source.receipts.filter(item => shipmentIds.has(item.shipmentId) && !item.cancelled &&
    matchingShipments.some(shipment => shipment.id === item.shipmentId && !shipment.cancelled))
  const shipmentRows = matchingShipments.filter(item => inPeriod(item.registeredOn, filters))
  const qualityLines = receiptLines(matchingReceipts.filter(item => inPeriod(dayFrom(item.receivedAt), filters)), match)
  const allReceiptLines = receiptLines(matchingReceipts, match)
  const missing = new Map<string, bigint>()
  const missingByShipment = new Map<string, bigint>()
  for (const shipment of matchingShipments.filter(item => !item.cancelled)) for (const line of shipment.manifest) {
    if (!match(line.productId, line.variantId)) continue
    const key = lineKey(line.orderId, line.versionId, line.lineId)
    const amount = receivingBalance(matchingReceipts, shipment.id, line).missing
    missing.set(key, (missing.get(key) ?? 0n) + amount)
    missingByShipment.set(shipment.id, (missingByShipment.get(shipment.id) ?? 0n) + amount)
  }
  const matchingInvoices = source.payables.invoices.filter(invoice => supplierIds.has(invoice.supplier.id) && moneyMatches(invoiceVersion(invoice).total.currency) &&
    (!productScope || source.orders.find(order => order.id === invoice.orderId)?.versions.find(version => version.id === invoice.poVersionId)?.lines.some(line =>
      match(line.quote.productId, line.quote.variantId) && invoiceVersion(invoice).lines.some(invoiced => invoiced.lineId === line.id))))
  const invoices = matchingInvoices.filter(item => inPeriod(invoiceVersion(item).invoiceDay, filters))
  const matchingInvoiceIds = new Set(matchingInvoices.map(item => item.id))
  const paymentLinks = activeAllocations(source.payables)
  const payments = source.payables.payments.filter(item => supplierIds.has(item.supplierId) && moneyMatches(item.money.currency) && inPeriod(item.date, filters) &&
    (!productScope || matchingInvoiceIds.has(item.invoiceId) || paymentLinks.some(row => row.paymentId === item.id && matchingInvoiceIds.has(row.invoiceId))))
  const quote = quoteMetrics(source, suppliers, match, filters)
  const cases = discrepancyMetrics(source, matchingShipments, matchingReceipts, invoices, match, filters)
  const summarize = (id?: string) => {
    const selected = (supplierId: string) => !id || id === supplierId
    const orders = matchingOrders.filter(item => selected(item.supplier.id) && inPeriod(item.orderedOn, filters))
    const invoiceRows = invoices.filter(item => selected(item.supplier.id))
    const paymentRows = payments.filter(item => selected(item.supplierId))
    const cohort = shipmentRows.filter(item => selected(item.supplierId))
    const allocatedTiming = paymentLinks.flatMap(row => {
      const invoice = invoiceRows.find(item => item.id === row.invoiceId)
      const payment = paymentRows.find(item => item.id === row.paymentId && item.status === 'Verified')
      return invoice && payment && payment.date >= invoiceVersion(invoice).invoiceDay ? [daysBetween(invoiceVersion(invoice).invoiceDay, payment.date)] : []
    })
    return { delivery: deliveryPerformance(cohort), fulfillment: fulfillmentPerformance(orders, matchingShipments, allReceiptLines, match, missing),
      quality: qualityPerformance(qualityLines.filter(row => selected(row.receipt.supplierId))),
      missing: sum(cohort, item => missingByShipment.get(item.id) ?? 0n), discrepancies: summarizeCases(cases.filter(item => selected(item.supplierId))),
      finance: { balances: payableSummary(source.payables, invoiceRows, source.today, source.today),
        invoices: invoiceRows.map(item => ({ item, balance: invoiceBalance(source.payables, item), label: settlementLabel(source.payables, item) })),
        payments: paymentRows.map(item => ({ item, unapplied: item.status === 'Verified' ? unallocated(source.payables, item) : undefined })),
        totals: supplierCurrencies.map(currency => {
          const verified = paymentRows.filter(item => item.status === 'Verified' && item.money.currency === currency)
          return { currency, verified: sum(verified, item => item.money.amount), unapplied: sum(verified, item => unallocated(source.payables, item)) }
        }), timing: average(allocatedTiming), timingCount: allocatedTiming.length,
        pendingCredits: source.payables.credits.filter(item => item.status === 'Pending review' && invoiceRows.some(invoice => invoice.id === item.invoiceId)) } }
  }
  return { suppliers, ...summarize(), qualityLines, quote, scorecards: suppliers.map(supplier => ({ supplier, ...summarize(supplier.id),
    documents: documentation(supplier, source.today) })) }
}

export type Analytics = ReturnType<typeof analyze>
export type Scorecard = Analytics['scorecards'][number]
