import { textReportPdf } from '../../features/support/report-exports.ts'
import { currentCounts, latestCases, lineClassification, receiptStatus, type Receipt } from './model.ts'

const manila = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' })
export const reportTime = (value: string) => manila.format(new Date(value))

export function receivingReport(receipt: Receipt) {
  const totals = currentCounts(receipt).map(line => {
    const qty = lineClassification(receipt, line)
    return [line.allocation.orderReference, line.allocation.product + ' / ' + line.allocation.variant, String(line.allocation.units),
      String(line.physical), String(qty.awaiting), String(qty.accepted), String(qty.rejected), String(qty.damaged),
      String(line.missing), String(qty.quarantined), String(qty.posted)]
  })
  return {
    title: 'Goods receipt ' + receipt.reference,
    facts: [
      ['Supplier', receipt.supplierName], ['Shipment', receipt.shipmentReference], ['Branch', receipt.branch],
      ['PO references', [...new Set(currentCounts(receipt).map(line => line.allocation.orderReference))].join(', ')],
      ['Receiving personnel', receipt.audit[0].actorName], ['Manila receiving time', reportTime(receipt.receivedAt)],
      ['Delivery reference', receipt.deliveryReference], ['Manifest reference', receipt.manifestReference],
      ['Status', receiptStatus(receipt)], ['Receiving notes', receipt.notes || 'None'],
    ],
    headings: ['PO', 'Product and variant', 'Expected dispatched', 'Received', 'Awaiting', 'Accepted', 'Rejected',
      'Damaged', 'Missing at count', 'Quarantined', 'Posted'],
    totals,
    inspections: receipt.inspections.map(item => {
      const line = currentCounts(receipt).find(row => row.allocation.id === item.lineId)!.allocation
      return [line.product + ' / ' + line.variant, item.outcome, String(item.units), item.actorName, reportTime(item.at), item.notes, item.evidence]
    }),
    cases: latestCases(receipt).map(item => [item.reference, item.line.orderReference, item.category, item.status, item.resolution]),
    approval: receipt.postings.flatMap(request => {
      const line = currentCounts(receipt).find(row => row.allocation.id === request.lineId)!.allocation
      return request.events.map(event => [event.status, String(request.units), line.product + ' / ' + line.variant,
        event.actorName, reportTime(event.at), event.reason, event.movement ?? ''])
    }),
  }
}

export function receivingPdf(receipt: Receipt) {
  const report = receivingReport(receipt)
  return textReportPdf([
    'KpopHAVEN PH | Fictional receiving and inspection preview',
    ...report.facts.map(row => row.join(': ')), '', 'Counts',
    ...report.totals.flatMap(row => [row[0] + ' | ' + row[1], ...row.slice(2).map((value, index) => report.headings[index + 2] + ': ' + value)]),
    '', 'Inspections', ...report.inspections.map(row => row.join(' | ')),
    '', 'Discrepancies', ...report.cases.map(row => row.join(' | ')),
    '', 'Approval and posting history', ...report.approval.map(row => row.join(' | ')),
  ], report.title, 'Local simulation')
}
