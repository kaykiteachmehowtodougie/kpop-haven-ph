import type { ReportRow } from '../../features/support/analytics.ts'
import { reportCells, reportColumns, supportPdf, supportXlsx } from '../../features/support/report-exports.ts'
import { demoCsv } from '../csv.ts'
import { formatQuoted } from '../purchase-orders/money.ts'
import type { Rate } from '../suppliers/quotation.ts'
import type { Calculation, ShipmentCosts } from './calculation.ts'
import { costApproval, type History } from './history.ts'
import type { profitability } from './profit.ts'

export const costDataset = 'Fictional local landed cost preview'
export const money = (value?: bigint) => value === undefined ? 'Unavailable' : value < 0n ? '-' + formatQuoted(-value, 'PHP') : formatQuoted(value, 'PHP')
export const margin = (value?: bigint) => value === undefined ? 'Unavailable' : (value < 0n ? '-' : '') +
  String((value < 0n ? -value : value) / 100n) + '.' + String((value < 0n ? -value : value) % 100n).padStart(2, '0') + '%'
export const fxText = (fx?: Rate) => fx ? [fx.id, fx.rate, fx.source, fx.effectiveOn, fx.recordedAt, 'Provisional half-up'].join(' · ') : 'FX unavailable'
export type CostView = { source: ShipmentCosts; result: Calculation; label: string }
export function reportRows(views: CostView[], profits: ReturnType<typeof profitability>, history: History,
  match: (row: Calculation['rows'][number]) => boolean, scope: string) {
  const rows: ReportRow[] = []
  const add = (section: string, measure: string, value: string | bigint | number) => { rows.push({ section, measure, value: typeof value === 'bigint' ? String(value) : value }) }
  add('Scope', 'Applied filters', scope)
  add('Scope', 'Sales attribution', 'Supplier, PO and shipment filters scope acquisitions. Recorded sale amounts have no supplier lot attribution.')
  let units = 0n
  let merchandise = 0n
  let expenses = 0n
  let accepted = 0n
  let damaged = 0n
  let rejected = 0n
  let pending = 0
  let incomplete = 0
  let findings = 0
  const groups = new Map<string, { units: bigint; amount: bigint }>()
  const categoryTotals = new Map<string, bigint>()
  for (const { source, result, label } of views) {
    const { shipment } = source
    const included = result.rows.filter(match)
    if (!included.length) continue
    const includedIds = new Set(included.map(row => row.line.id))
    const shipmentScope = 'Shipment ' + shipment.reference
    add(shipmentScope, 'Calculation basis', label)
    add(shipmentScope, 'Customs assessment reference', source.customs || 'Unrecorded')
    for (const row of included) {
      const section = 'Line · ' + shipment.reference + ' · ' + row.line.orderReference + ' · ' + row.line.variant
      add(section, 'Supplier / product / artist / category / branch', [shipment.supplierName, row.line.product, row.artist, row.category, shipment.branch].filter(Boolean).join(' · '))
      add(section, 'Receipt / posted movement references', [...row.receiptRefs, ...row.postingRefs].join(', ') || 'Unrecorded')
      add(section, 'Ordered / dispatched / physical / accepted', [row.ordered, row.dispatched, row.physical, row.accepted].join(' / '))
      add(section, 'Damaged / rejected / missing / quarantined / awaiting', [row.damaged, row.rejected, row.missing, row.quarantined, row.pending].join(' / '))
      add(section, 'Approved posting / confirmed posted / costing units', [row.postingApproved, row.posted, row.units].join(' / '))
      if (row.quote) add(section, 'Approved PO quotation', row.quote.reference + ' · ' + row.quote.currency + ' ' + row.quote.unitPrice + ' · ' + fxText(row.quote.fx))
      if (row.estimate) add(section, 'Approved PO estimate basis', formatQuoted(row.estimate.amount, row.estimate.currency) + ' · ' + money(row.estimate.php))
      for (const item of row.invoice) add(section, 'Approved invoice ' + item.reference, formatQuoted(item.origin.amount, item.origin.currency) + ' · ' +
        money(item.origin.php) + ' · ' + fxText(item.origin.fx) + ' · FX difference ' + money(item.quoteVariance))
      for (const [key, value] of [['Merchandise basis', row.merchandise], ['Allocated acquisition expenses', row.allocated], ['Known landed cost', row.total], ['Per eligible unit', row.unit]] as const) add(section, key, money(value))
      units += row.units; merchandise += row.merchandise; expenses += row.allocated; accepted += row.accepted; damaged += row.damaged; rejected += row.rejected
      for (const [group, name] of [['Product', row.line.product], ['Variant', row.line.product + ' / ' + row.line.variant], ['Supplier', shipment.supplierName],
        ['Shipment', shipment.reference], ['Purchase order', row.line.orderReference], ['Branch', shipment.branch]]) {
        const key = group + ' · ' + name
        const prior = groups.get(key) ?? { units: 0n, amount: 0n }
        groups.set(key, { units: prior.units + row.units, amount: prior.amount + row.total })
      }
    }
    for (const expense of source.expenses) {
      const section = 'Expenses · ' + shipment.reference
      const allocation = result.allocations.find(item => item.expense.id === expense.id)
      const shares = allocation?.shares.filter(item => includedIds.has(item.lineId)) ?? []
      if (!allocation) pending++
      if (expense.php === undefined || !expense.verified) incomplete++
      add(section, expense.reference, [expense.category, expense.stage, expense.verified ? 'Verified in preview' : 'Unverified', expense.source,
        formatQuoted(expense.amount, expense.currency), money(expense.php), fxText(expense.fx)].join(' · '))
      if (allocation) {
        const amount = shares.reduce((total, item) => total + item.amount, 0n)
        categoryTotals.set(expense.category, (categoryTotals.get(expense.category) ?? 0n) + amount)
        add(section, expense.reference + ' · allocation', [allocation.method, money(amount),
          'full source residual ' + allocation.residual + ' centavos', 'full source difference ' + allocation.difference].join(' · '))
      }
    }
    for (const settled of source.settlement) {
      add(shipmentScope, 'Invoice and settlement ' + settled.reference, [settled.status, formatQuoted(settled.original.amount, settled.original.currency),
        settled.attributable ? 'Shipment linked' : 'Shared across shipment references', 'FX comparison ' + money(settled.variance)].join(' · '))
      for (const payment of settled.allocations) add(shipmentScope, 'Verified allocation ' + payment.reference,
        formatQuoted(payment.amount, payment.currency) + ' · ' + money(payment.php) + ' · ' + fxText(payment.fx))
    }
    for (const discrepancy of result.issues) { findings++; add(shipmentScope, discrepancy.blocking ? 'Blocking discrepancy' : 'Review finding', discrepancy.detail) }
    for (const item of source.receivingCases) add(shipmentScope, 'Receiving case ' + item.reference, item.category + ' · ' + item.status)
  }
  for (const [key, value] of groups) add('Landed cost by ' + key, 'Eligible units / known landed cost', value.units + ' / ' + money(value.amount))
  const branchSales = new Map<string, bigint>()
  for (const row of profits.projections) {
    add('Product and branch profitability simulation', row.branch + ' · ' + row.product + ' · ' + row.variant,
      [money(row.price), money(row.estimate.acquisition), money(row.estimate.gross), margin(row.estimate.margin)].join(' · '))
  }
  for (const row of profits.sales) {
    const branch = row.branch ?? 'Unassigned'
    branchSales.set(branch, (branchSales.get(branch) ?? 0n) + row.revenue)
    add('Paid retail sales fixtures', row.order, [branch, row.product, row.variant, row.units, money(row.revenue), 'Historical acquisition link unavailable'].join(' · '))
  }
  for (const [branch, amount] of branchSales) add('Paid retail merchandise revenue by branch', branch, money(amount))
  add('Paid retail merchandise revenue by branch', 'Organization total within selected scope', money([...branchSales.values()].reduce((total, amount) => total + amount, 0n)))
  for (const row of profits.reservationRows) add('Single-variant reservation sales fixtures', row.id, [row.branch, row.units, money(BigInt(row.subtotal)),
    money(BigInt(row.discount)), money(BigInt(row.shipping)), money(row.netMerchandise)].join(' · '))
  for (const row of profits.moved) add('Accepted internal transfers', row.reference, [row.origin, row.branch, row.units,
    'Business absorbed · customer transfer charge ' + money(row.customerTransferCharge) + ' · acquisition value linkage unavailable'].join(' · '))
  for (const version of history.versions.filter(item => views.some(view => view.source.shipment.id === item.shipmentId && view.result.rows.some(match)))) {
    add('Historical landed costs', version.reference + ' v' + version.revision, [costApproval(history, version.id) ? 'Approved' : 'Saved preview', version.at,
      version.options.method, money(version.calculation.rows.filter(match).reduce((total, row) => total + row.total, 0n))].join(' · '))
  }
  const summary: ReportRow[] = [['Merchandise purchase basis', money(merchandise)], ['Allocated acquisition expenses', money(expenses)],
    ['Known acquisition cost', money(merchandise + expenses)], ['Eligible costing units', units.toString()], ['Accepted units', accepted.toString()],
    ['Damaged units', damaged.toString()], ['Rejected units', rejected.toString()], ['Average per eligible unit', money(units ? (merchandise + expenses + units / 2n) / units : undefined)],
    ['Pending expense allocations', pending], ['Incomplete or unverified expense records', incomplete], ['Review findings', findings]]
    .map(([measure, value]) => ({ section: 'Landed cost summary', measure: String(measure), value }))
  for (const [category, amount] of categoryTotals) summary.push({ section: 'Landed cost summary', measure: category, value: money(amount) })
  return [...summary, ...rows]
}

export function exportCosts(rows: ReportRow[], format: 'csv' | 'xlsx' | 'pdf') {
  const report = { rows, total: rows.length }
  if (format === 'csv') return { body: '\uFEFF' + demoCsv(reportColumns, reportCells(report), costDataset), type: 'text/csv;charset=utf-8' }
  if (format === 'xlsx') return { body: supportXlsx(report, 'Landed cost', costDataset), type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
  return { body: supportPdf(report, 'Landed cost and profitability', costDataset), type: 'application/pdf' }
}
