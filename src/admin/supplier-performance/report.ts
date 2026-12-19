import { demoCsv } from '../csv.ts'
import { formatQuoted } from '../purchase-orders/money.ts'
import { countryName, supplierName } from '../suppliers/model.ts'
import { formatCentavos } from '../suppliers/quote-money.ts'
import { reportCells, reportColumns, supportPdf, supportXlsx } from '../../features/support/report-exports.ts'
import type { ReportRow } from '../../features/support/analytics.ts'
import type { Analytics, Filters } from './analytics.ts'
import type { Evaluation } from './evaluations.ts'

export const reportTitle = 'Supplier performance'
export const dataset = 'Fictional local procurement preview'
export const noData = 'Insufficient data'
export const rateLabel = (number?: number) => number === undefined ? noData : number.toFixed(2) + '%'
const days = (number?: number) => number === undefined ? noData : number.toFixed(2) + ' days'
const php = (value?: bigint) => value === undefined ? noData : formatCentavos(value)

export function reportRows(report: Analytics, filters: Filters, evaluations: readonly Evaluation[]): ReportRow[] {
  const { suppliers, delivery, fulfillment, quality, quote, finance, discrepancies, scorecards } = report
  const rows: ReportRow[] = []
  const add = (section: string, measure: string, value: number | bigint | string) => rows.push({ section, measure, value: typeof value === 'bigint' ? String(value) : value })
  const list = (section: string, values: ReadonlyArray<readonly [string, string | number | bigint]>) => {
    for (const [label, value] of values) add(section, label, value)
  }
  list('Scope', [['Manila period', (filters.from || 'Earliest available') + ' through ' + filters.through],
    ['Basis', 'Current records in selected cohorts. Saved evaluations retain captured results.']])
  const scopeLabels = { supplier: 'Supplier', country: 'Country', type: 'Supplier type', category: 'Product category', artist: 'Artist',
    product: 'Product ID', variant: 'Product and variant IDs', currency: 'Original record currency', status: 'Supplier status' } as const
  for (const [key, label] of Object.entries(scopeLabels)) {
    const value = filters[key as keyof typeof scopeLabels]
    if (value) add('Scope', label, key === 'supplier' && suppliers[0] ? supplierName(suppliers[0]) : value)
  }
  add('Supplier directory', 'Registered suppliers', suppliers.length)
  for (const status of ['Active', 'Inactive', 'Under Review', 'Archived']) add('Supplier directory', status, suppliers.filter(item => item.status === status).length)
  for (const item of suppliers) add('Supplier directory', item.code, [supplierName(item), item.type, countryName(item.country), item.status].join(' · '))
  list('Delivery', [['Total shipment records', delivery.rows.length], ['Comparable confirmed arrivals', delivery.eligible], ['On time', delivery.onTime],
    ['Delayed', delivery.delayed], ['Excluded from on-time rate', delivery.excluded], ['On-time rate', rateLabel(delivery.rate)],
    ['Average dispatch-to-arrival', days(delivery.duration)], ['Duration observations', delivery.durationCount],
    ['Average delay among late arrivals', days(delivery.delay)], ['Earliest arrival', delivery.earliest ?? noData], ['Latest arrival', delivery.latest ?? noData]])
  for (const row of delivery.rows) {
    list('Shipment ' + row.shipment.reference, [['Supplier', row.shipment.supplierName], ['Arrival classification', row.status],
      ['Original estimate', row.original || 'Unrecorded'], ['Latest revised estimate', row.revised || 'Unrecorded'], ['Actual Philippines arrival', row.actual || 'Unconfirmed']])
    for (const estimate of row.shipment.estimates) add('Shipment ' + row.shipment.reference, 'Estimate history · ' + estimate.at, estimate.day)
  }
  list('PO fulfillment', [['All PO records', fulfillment.total], ['Approved cohort', fulfillment.rows.length], ['Completed', fulfillment.completed],
    ['Outstanding approved POs', fulfillment.partial + fulfillment.unfulfilled], ['Partial', fulfillment.partial], ['Unfulfilled', fulfillment.unfulfilled],
    ['Approved units', fulfillment.approved], ['Dispatched units', fulfillment.shipped], ['Physically received units', fulfillment.physical],
    ['Accepted units', fulfillment.accepted], ['Rejected units', fulfillment.rejected], ['Reported missing in approved cohort', fulfillment.missing],
    ['Outstanding physical units', fulfillment.outstanding], ['Physical fulfillment rate', rateLabel(fulfillment.rate)]])
  for (const row of fulfillment.rows) list('PO ' + row.order.reference, [['Physical fulfillment', row.status], ['Approved', row.approved],
    ['Dispatched', row.shipped], ['Received', row.physical], ['Accepted', row.accepted], ['Outstanding', row.outstanding]])
  list('Quality', [['Physically received', quality.physical], ['Accepted', quality.accepted], ['Damaged', quality.damaged], ['Rejected', quality.rejected],
    ['Incorrect items within rejected', quality.incorrect], ['Units with missing components', quality.missingComponents],
    ['Open reported missing units in shipment cohort', report.missing], ['Awaiting inspection', quality.awaiting], ['Quarantined', quality.quarantined],
    ['Approved for inventory posting including posted', quality.approved], ['Posted', quality.posted], ['Completed inspected units', quality.completed],
    ['Excluded units', quality.excluded], ['Unsuccessful completed inspections', quality.rejectedInspections],
    ['Acceptance rate', rateLabel(quality.acceptance)], ['Rejection rate', rateLabel(quality.rejection)]])
  for (const row of report.qualityLines) {
    const line = row.count.allocation
    const section = 'Inspection · ' + row.receipt.reference + ' · ' + line.product + ' · ' + line.variant
    list(section, [['Supplier', row.receipt.supplierName], ['Physically received', row.count.physical], ['Accepted', row.classification.accepted],
      ['Damaged', row.classification.damaged], ['Rejected', row.classification.rejected], ['Pending inspection', row.classification.awaiting],
      ['Quarantined', row.classification.quarantined], ['Completed inspection sample', row.completed]])
  }
  for (const group of quote.groups) {
    const label = group.quote.productName + ' · ' + group.quote.variantName
    list(label, [['Eligible quoted prices', group.eligible.length], ['Lowest unit price', php(group.low)], ['Highest unit price', php(group.high)], ['Average unit price', php(group.mean)]])
    for (const row of group.history) {
      const q = row.quote
      const section = 'Quote ' + q.reference + ' v' + q.version
      list(section, [['Supplier and variant', q.supplierName + ' · ' + label], ['Original unit amount', q.currency + ' ' + q.unitPrice],
        ['PHP unit comparison', php(row.unit)], ['Frozen FX', [q.fx.id, q.fx.rate, q.fx.effectiveOn, q.fx.recordedAt, q.fx.source].join(' · ')],
        ['Quote date and validity', [q.quotedOn, q.validFrom + ' through ' + q.validUntil, row.status, row.eligible ? 'Eligible' : 'History only'].join(' · ')],
        ['MOQ and lead time', q.minimum + ' · ' + (q.leadDays ? q.leadDays + ' days' : 'Unrecorded')],
        ['Shipping and handling, original currency', q.currency + ' ' + (q.shipping || 'Unrecorded') + ' / ' + (q.handling || 'Unrecorded')],
        ['Prior same-currency unit price', row.originalPrevious ?? 'Unavailable'],
        ['Price consistency', row.originalPrevious === undefined ? 'No comparable prior version' :
          convertOriginal(row.originalPrevious, q.unitPrice) ? 'Unchanged' : 'Changed'], ['Missing quote information', row.missing || 'Complete for displayed fields']])
    }
  }
  list('Discrepancies', [['Total findings', discrepancies.total], ['Open findings', discrepancies.open], ['Resolved cases', discrepancies.resolved],
    ['Average recorded resolution', days(discrepancies.averageDays)]])
  for (const [category, count] of discrepancies.categories) add('Discrepancies by category', category, count)
  for (const row of discrepancies.cases) add('Discrepancy ' + row.reference, row.category,
    [row.status, row.first, row.status === 'Resolved' ? row.last : ''].filter(Boolean).join(' · '))
  for (const { supplier, documents } of scorecards) {
    list('Documents · ' + supplier.code, [['Complete metadata categories', documents.complete + '/' + documents.possible],
      ['Review and independent verification', 'Unavailable from existing supplier records']])
    for (const row of documents.rows) add('Documents · ' + supplier.code, row.type, row.missing ? 'Missing metadata' : row.references.map(document =>
      document.reference + ' · ' + (document.expiresOn || 'Expiry unrecorded')).join(', ') + ' · ' + (row.complete ? 'Complete metadata on file' : 'Requires metadata review'))
  }
  list('Accounts payable', [['Outstanding invoices', finance.invoices.filter(row => row.balance.outstanding > 0n).length],
    ['Fully paid invoices', finance.invoices.filter(row => row.label === 'Fully paid').length], ['Partially paid invoices', finance.invoices.filter(row => row.label === 'Partially paid').length],
    ['Pending credit requests', finance.pendingCredits.length], ['Average invoice-to-payment timing', days(finance.timing)], ['Payment timing allocation samples', finance.timingCount]])
  for (const row of finance.balances) {
    const money = (n: bigint) => formatQuoted(n, row.currency)
    const recorded = finance.totals.find(total => total.currency === row.currency)!
    list('Payables · ' + row.currency, [['Approved obligations', money(row.approved)], ['Allocated payments', money(row.paid)],
      ['Outstanding', money(row.outstanding)], ['Approved credits', money(row.credits)], ['Pending invoices', money(row.pending)],
      ['Overdue invoices', row.overdue], ['Verified payments', money(recorded.verified)], ['Unapplied verified payments', money(recorded.unapplied)]])
  }
  for (const { item, balance, label } of finance.invoices) {
    const currency = item.versions.at(-1)!.total.currency
    list('Invoice ' + item.reference, [['Settlement', label], ['Outstanding', formatQuoted(balance.outstanding, currency)]])
  }
  for (const { item, unapplied } of finance.payments) list('Payment ' + item.reference, [['Record', [item.date, item.status, formatQuoted(item.money.amount, item.money.currency)].join(' · ')],
    ['Unapplied', unapplied === undefined ? 'Unavailable until verified' : formatQuoted(unapplied, item.money.currency)]])
  for (const row of evaluations.filter(item => suppliers.some(supplier => supplier.id === item.supplierId))) {
    add('Saved evaluations', row.supplier, [row.filters.from || 'Earliest', row.filters.through, row.outcome, rateLabel(row.score)].join(' · '))
  }
  return rows
}

const convertOriginal = (a: string, b: string) => a.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') === b.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')

export function exportReport(rows: ReportRow[], format: 'csv' | 'xlsx' | 'pdf') {
  const report = { rows, total: rows.length }
  if (format === 'csv') return { body: '\uFEFF' + demoCsv(reportColumns, reportCells(report), dataset), type: 'text/csv;charset=utf-8' }
  if (format === 'xlsx') return { body: supportXlsx(report, reportTitle, dataset), type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
  return { body: supportPdf(report, reportTitle, dataset), type: 'application/pdf' }
}
