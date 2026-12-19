import { textReportPdf } from '../../features/support/report-exports.ts'
import { approvalFor, approvalStatus, type PoVersion, type PurchaseOrder } from './model.ts'
import { chargeLabels, formatQuoted, lineAmounts, poTotals } from './money.ts'
import { formatCentavos } from '../suppliers/quote-money.ts'

export const poDocumentLabel = 'Fictional purchase order preview'

export function poDocumentFacts(order: PurchaseOrder, version: PoVersion) {
  const approval = approvalFor(order, version)
  const event = order.events.filter(item => item.versionId === version.id).at(-1)
  const status = event?.to ?? order.status
  const supplier = order.supplier
  return [
    ['Document version', String(version.number)],
    ['Procurement status', status],
    ['Approval status', approvalStatus({ ...order, status })],
    ['Authorized Administrator', approval ? approval.actorName + ' (' + approval.actor + ')' : 'Awaiting authorization'],
    ['Approved on', approval?.at ?? 'Unapproved'],
    ['Supplier', supplier.legalName + ' (' + supplier.code + ')'],
    ['Supplier address', supplier.address || 'Unspecified'],
    ['Supplier contact', [supplier.contact, supplier.email, supplier.phone].filter(Boolean).join(' · ') || 'Unspecified'],
    ['Destination', order.destination],
    ['Order date (Manila)', order.orderedOn],
    ['Requested delivery', version.requestedOn],
    ['Prepared by', order.creatorName],
    ['Currency', version.currency],
    ['Supporting quotation reference', version.supportReference || 'Unspecified'],
    ['Procurement notes', version.notes || 'None'],
  ]
}

export function poAmountFacts(version: PoVersion) {
  const amounts = poTotals(version)
  const amount = (value: bigint) => formatQuoted(value, version.currency)
  return [
    ['Merchandise subtotal', amount(amounts.merchandise)],
    ['Total quoted amount (known amounts)', amount(amounts.quoted)],
    ['PHP comparison (known amounts)', formatCentavos(amounts.php)],
    ['Comparable acquisition estimate', amounts.estimate === undefined ? 'Incomplete quoted charges' : formatCentavos(amounts.estimate)],
    ['Final landed cost', 'Pending a later milestone'],
    ['Provisional rounding', version.policy.rounding + ' per converted component'],
  ]
}

export function poLineFacts(version: PoVersion, index: number) {
  const line = version.lines[index]
  const { quote, units } = line
  const amounts = lineAmounts(line, version.policy)
  return [
    ['Product and variant', quote.productName + ' · ' + quote.variantName],
    ['Product description', line.productDescription || 'Unspecified'],
    ['Supplier description', line.supplierDescription || 'Unspecified'],
    ['Supplier product code', quote.supplierCode],
    ['Quotation version', quote.reference + ' (v' + quote.version + ')'],
    ['Quantity', String(units)],
    ['Unit price', quote.currency + ' ' + quote.unitPrice],
    ['Line subtotal', formatQuoted(amounts.merchandise, version.currency)],
    ...amounts.charges.map(charge => [
      chargeLabels[charge.key], charge.amount === undefined ? 'Unspecified' : formatQuoted(charge.amount, version.currency),
    ]),
    ['Other charge description', quote.otherInfo || 'Unspecified'],
    ['Payment terms', quote.terms || 'Unspecified'],
    ['Frozen FX', 'PHP ' + quote.fx.rate + ' / ' + quote.currency + ' · ' + quote.fx.effectiveOn],
    ['FX source and evidence', quote.fx.source + ' · ' + quote.fx.evidence],
  ]
}

export function purchaseOrderPdf(order: PurchaseOrder, version: PoVersion) {
  const facts = (rows: string[][]) => rows.map(([label, value]) => label + ': ' + value)
  return textReportPdf([
    'KpopHAVEN PH | Philippines', 'Simulation only. No purchase commitment.',
    ...facts(poDocumentFacts(order, version)),
    ...version.lines.flatMap((line, index) => ['', 'Line ' + (index + 1) + ' | ' + line.quote.productName, ...facts(poLineFacts(version, index))]),
    '', ...facts(poAmountFacts(version)),
  ], 'Purchase order ' + order.reference, poDocumentLabel)
}
