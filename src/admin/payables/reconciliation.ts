import { approvalFor, currentVersion, type PurchaseOrder } from '../purchase-orders/model.ts'
import { chargeKeys, lineAmounts } from '../purchase-orders/money.ts'
import { currentCounts, lineClassification, type Receipt } from '../receiving/model.ts'
import { postDispatch, type Shipment } from '../shipments/model.ts'
import type { Supplier } from '../suppliers/model.ts'
import type { Rate } from '../suppliers/quotation.ts'
import type { PoActor } from '../purchase-orders/model.ts'
import { invoiceVersion, type EvidenceUse, type Invoice, type InvoiceVersion, type Payables } from './model.ts'
import { minimum, minorAmount, sum } from './money.ts'

export type PayablesContext = {
  actor?: PoActor; orders: readonly PurchaseOrder[]; suppliers: readonly Supplier[]; shipments: readonly Shipment[]
  receipts: readonly Receipt[]; rates: readonly Rate[]; methods: readonly string[]; today: string; at: string; key: string
}
export const approvedOrder = (order: PurchaseOrder) =>
  (order.status === 'Approved' || order.status === 'Closed') && Boolean(approvalFor(order, currentVersion(order)))

export function orderEvidence(context: Pick<PayablesContext, 'shipments' | 'receipts'>, order: PurchaseOrder, versionId: string) {
  const shipments = context.shipments.filter(item => !item.cancelled && postDispatch(item) && item.supplierId === order.supplier.id &&
    item.branch === order.destination && item.manifest.some(line => line.orderId === order.id && line.versionId === versionId))
  const receipts = context.receipts.filter(item => !item.cancelled && item.supplierId === order.supplier.id && item.branch === order.destination &&
    shipments.some(shipment => shipment.id === item.shipmentId) &&
    currentCounts(item).some(line => line.allocation.orderId === order.id && line.allocation.versionId === versionId))
  return { shipments, receipts }
}

export type ReviewRow = { id: string; product: string; variant: string; quote: string; quoteFx: Rate; approvedUnit: string
  ordered: bigint; shipped: bigint; received: bigint; accepted: bigint; available: bigint; invoiced: bigint; priorInvoiced: bigint }
export type Review = { rows: ReviewRow[]; issues: string[]; evidence: EvidenceUse[] }
export function reconcileInvoice(state: Payables, context: Pick<PayablesContext, 'orders' | 'shipments' | 'receipts'>,
  invoice: Invoice, input: InvoiceVersion = invoiceVersion(invoice)): Review {
  const order = context.orders.find(item => item.id === invoice.orderId)
  const version = order?.versions.find(item => item.id === invoice.poVersionId)
  if (!order || !version || !approvalFor(order, version)) return { rows: [], issues: ['Approved purchase order version is unavailable.'], evidence: [] }
  const sources = orderEvidence(context, order, version.id)
  const shipments = sources.shipments.filter(item => input.shipmentIds.includes(item.id))
  const receipts = sources.receipts.filter(item => input.receiptIds.includes(item.id) && shipments.some(shipment => shipment.id === item.shipmentId))
  const otherInvoices = state.invoices.filter(item => item.id !== invoice.id && item.orderId === invoice.orderId && item.status === 'Approved')
  const claimedEvidence = otherInvoices.flatMap(item => item.approval?.evidence ?? [])
  const issues: string[] = []
  if (invoice.status !== 'Approved' && (!approvedOrder(order) || currentVersion(order).id !== version.id)) {
    issues.push('The purchase order approval or version has changed.')
  }
  if (version.currency !== input.total.currency) issues.push('Invoice currency differs from the approved purchase order.')
  if (shipments.length !== input.shipmentIds.length || receipts.length !== input.receiptIds.length) issues.push('A selected shipment or receipt reference is unavailable.')
  if (!receipts.length) issues.push('Missing receiving records for invoice reconciliation.')
  if (new Set(input.lines.map(line => line.lineId)).size !== input.lines.length) issues.push('Duplicate invoice lines.')
  const evidence: EvidenceUse[] = []
  const rows = version.lines.map(poLine => {
    const related = input.lines.filter(item => item.lineId === poLine.id)
    const invoiced = sum(related, item => item.units)
    const prior = sum(otherInvoices.flatMap(item => invoiceVersion(item).lines).filter(item => item.lineId === poLine.id), item => item.units)
    const shipped = sum(shipments.flatMap(item => item.manifest)
      .filter(line => line.orderId === order.id && line.versionId === version.id && line.lineId === poLine.id), line => line.units)
    const counts = receipts.flatMap(receipt => currentCounts(receipt)
      .filter(count => count.allocation.orderId === order.id && count.allocation.versionId === version.id && count.allocation.lineId === poLine.id)
      .map(count => ({ receipt, count, accepted: lineClassification(receipt, count).accepted })))
    const received = sum(counts, item => item.count.physical)
    const accepted = sum(counts, item => item.accepted)
    const availableCounts = counts.map(item => ({
      ...item, available: item.accepted - sum(claimedEvidence.filter(use => use.receiptId === item.receipt.id &&
        use.manifestId === item.count.allocation.id), use => use.units),
    }))
    const available = sum(availableCounts, item => item.available)
    const label = poLine.quote.productName + ' · ' + poLine.quote.variantName
    if (invoiced && invoiced + prior > poLine.units) issues.push(label + ' · Cumulative invoiced quantity exceeds the approved PO quantity.')
    if (related.some(item => input.total.currency === version.currency && item.price !== minorAmount(poLine.quote.unitPrice, version.currency))) {
      issues.push(label + ' · Unit price differs from the approved quotation.')
    }
    if (invoiced && (invoiced > shipped || invoiced > received || invoiced > available)) {
      issues.push(label + ' · Invoice quantity exceeds linked shipment, receipt or unused accepted evidence.')
    }
    // Quantity assignment only identifies the receipt evidence used by this invoice.
    let outstanding = invoiced
    for (const item of availableCounts) {
      const units = minimum(outstanding, item.available)
      if (units <= 0n) continue
      evidence.push({ receiptId: item.receipt.id, manifestId: item.count.allocation.id, lineId: poLine.id, units })
      outstanding -= units
    }
    return { id: poLine.id, product: poLine.quote.productName, variant: poLine.quote.variantName, quote: poLine.quote.reference,
      quoteFx: poLine.quote.fx, approvedUnit: version.currency + ' ' + poLine.quote.unitPrice, ordered: poLine.units,
      shipped, received, accepted, available, invoiced, priorInvoiced: prior }
  })
  if (input.lines.some(item => !rows.some(row => row.id === item.lineId))) issues.push('An invoiced product is outside the approved PO version.')
  if (input.total.currency === version.currency) {
    for (const category of chargeKeys) {
      const total = sum(input.charges.filter(item => item.category === category), item => item.amount)
      if (!total) continue
      const maximum = sum(version.lines, line => lineAmounts(line, version.policy).charges.find(item => item.key === category)?.amount ?? 0n)
      const previous = sum(otherInvoices.filter(item => invoiceVersion(item).total.currency === version.currency)
        .flatMap(item => invoiceVersion(item).charges).filter(item => item.category === category), item => item.amount)
      if (total + previous > maximum) issues.push('Unapproved additional charges · ' + category + ' exceeds the documented PO amount.')
    }
  } else if (input.charges.length) issues.push('Additional charges cannot be matched across different invoice and PO currencies.')
  return { rows, issues, evidence }
}
