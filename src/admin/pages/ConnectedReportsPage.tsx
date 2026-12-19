import { useCallback, useState } from 'react'
import { orderDate, orderStatus, paymentLabel } from '../../features/orders/orderRules'
import { readDeadline } from '../../services/read-deadline'
import { PageHeading } from '../components/Workspace'
import { useAdmin } from '../context'
import FinancialSummary, { reportDataset, ReportEnvironmentNotice } from '../reports/FinancialSummary'
import ReportTable from '../reports/ReportTable'
import {
  readBestSellers, readBusinessReport, readSalesActivity, salesPageSize, useReport,
  type FinancialAmounts, type ReportRange, type SalesActivity,
} from '../reports/report-api'

const titles = { sales: 'Sales report', best: 'Best sellers', customers: 'Customer report' }
type Kind = keyof typeof titles
const moneyColumns = ['Gross merchandise (PHP)', 'Discounts (PHP)', 'Shipping (PHP)', 'Verified collections (PHP)',
  'Late receipts (PHP)', 'Completed refunds (PHP)', 'Net collections (PHP)']
const financeCells = (row: FinancialAmounts) => [row.gross_merchandise, row.discounts, row.shipping,
  row.collections, row.late_receipts, row.refunds, row.net_collections].map((amount) => amount / 100)
const activityColumns = ['Order', 'Manila date and time', 'Customer', 'Branch', 'Items', 'Fulfillment', 'Activity', 'Payment method', ...moneyColumns]
const eventLabel = { verified: 'Verified payment', cash_settled: 'Cash collected', late_receipt: 'Late receipt', refund: 'Completed refund' }
const eventCells = (row: SalesActivity) => [row.reference, orderDate(row.occurred_at), row.customer, row.branch,
  row.items ?? '', orderStatus(row.fulfillment), eventLabel[row.kind], paymentLabel(row.method), ...financeCells(row)]

function SalesActivityTable({ range, dataset }: { range: ReportRange; dataset: string }) {
  const [cursor, setCursor] = useState<SalesActivity>()
  const load = useCallback((signal: AbortSignal) => readSalesActivity(range, signal, cursor), [range, cursor])
  const report = useReport(load)
  async function loadExportRows(signal: AbortSignal) {
    const rows: ReturnType<typeof eventCells>[] = []
    let before: SalesActivity | undefined
    for (;;) {
      const page = await readSalesActivity(range, readDeadline(signal), before)
      rows.push(...page.slice(0, salesPageSize).map(eventCells))
      if (page.length <= salesPageSize) return rows
      const next = page[salesPageSize - 1]
      if (before && before.id === next.id && before.kind === next.kind && before.occurred_at === next.occurred_at) {
        throw new Error('Sales activity export did not advance.')
      }
      before = next
    }
  }
  if (!report.data) return report.error ? <p role="alert">Sales activity unavailable. <button type="button" onClick={report.retry}>Retry</button></p>
    : <p role="status">Loading sales activity…</p>

  return <>
    <ReportTable title="Sales activity" file="sales" columns={activityColumns} dataset={dataset}
      rows={report.data.slice(0, salesPageSize).map(eventCells)} currency={[8, 9, 10, 11, 12, 13, 14]} loadExportRows={loadExportRows} />
    {cursor && <button type="button" className="row-action" onClick={() => setCursor(undefined)}>Latest activity</button>}
    {report.data.length > salesPageSize && <button type="button" className="row-action" onClick={() => setCursor(report.data?.[salesPageSize - 1])}>Older activity</button>}
  </>
}

export default function ConnectedReportsPage({ kind }: { kind: Kind }) {
  const { catalog, availableBranches } = useAdmin()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [branch, setBranch] = useState('')
  const invalid = Boolean(from && to && from > to)
  const load = useCallback(async (signal: AbortSignal) => {
    const range = { p_from: from || undefined, p_to: to || undefined, p_branch: branch || undefined }
    switch (kind) {
      case 'best': return { kind, data: await readBestSellers(range, signal), range }
      case 'sales': return { kind, data: await readBusinessReport(kind, range, signal), range }
      case 'customers': return { kind, data: await readBusinessReport(kind, range, signal), range }
    }
  }, [branch, from, kind, to])
  const report = useReport(load, !invalid)
  const result = report.data
  const dataset = result && reportDataset(result.data.environment)

  return <>
    <PageHeading title={titles[kind]} description={kind === 'best' ? 'Settled and fulfilled merchandise by dispatch or pickup date.'
      : 'Payment activity in Philippine pesos. Date ranges use inclusive Manila days.'} />
    {result && <ReportEnvironmentNotice environment={result.data.environment} />}
    <section className="product-filter-bar panel" aria-label="Report filters">
      <label><span>From (Manila)</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label><span>To (Manila)</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      <label><span>Branch</span><select value={branch} onChange={(event) => setBranch(event.target.value)}>
        <option value="">All branches</option>
        {availableBranches.map((name) => catalog?.branchIds[name] && <option key={name} value={catalog.branchIds[name]}>{name}</option>)}
      </select></label>
      {(from || to || branch) && <button className="clear-filters" type="button" onClick={() => { setFrom(''); setTo(''); setBranch('') }}>Clear filters</button>}
      {invalid && <p className="form-error" role="status">Choose a start date on or before the end date.</p>}
    </section>
    {!invalid && !result && (report.error ? <p role="alert">Could not load the report. <button type="button" onClick={report.retry}>Retry</button></p>
      : <p role="status">Loading report…</p>)}
    {result?.kind === 'sales' && dataset && <>
      <FinancialSummary totals={result.data.totals} />
      <ReportTable title="Sales by branch" file="sales-by-branch" dataset={dataset}
        columns={['Branch', 'Settled orders', ...moneyColumns]} currency={[2, 3, 4, 5, 6, 7, 8]}
        rows={result.data.breakdown.filter((row) => row.by_branch === 1).map((row) => [row.branch, row.settled_orders, ...financeCells(row)])} />
      <ReportTable title="Sales by payment method" file="sales-by-payment-method" dataset={dataset}
        columns={['Branch', 'Payment method', ...moneyColumns]} currency={[2, 3, 4, 5, 6, 7, 8]}
        rows={result.data.breakdown.flatMap((row) => row.method ? [[row.branch, paymentLabel(row.method), ...financeCells(row)]] : [])} />
      <SalesActivityTable key={JSON.stringify(result.range)} range={result.range} dataset={dataset} />
    </>}
    {result?.kind === 'best' && <>
      <ReportTable title="Top products" file="best-selling-products" dataset={dataset}
        columns={['Product', 'Fulfilled units', 'Gross merchandise (PHP)']} currency={[2]}
        rows={result.data.products.map((row) => [row.product, row.fulfilled_units, row.gross_merchandise / 100])} />
      <ReportTable title="Top variants" file="best-selling-variants" dataset={dataset}
        columns={['Product', 'Variant', 'SKU', 'Fulfilled units', 'Gross merchandise (PHP)']} currency={[4]}
        rows={result.data.variants.map((row) => [row.product, row.variant, row.sku, row.fulfilled_units, row.gross_merchandise / 100])} />
      <ReportTable title="Top groups" file="best-selling-groups" dataset={dataset}
        columns={['Group', 'Fulfilled units', 'Gross merchandise (PHP)']} currency={[2]}
        rows={result.data.artists.map((row) => [row.artist, row.fulfilled_units, row.gross_merchandise / 100])} />
      <ReportTable title="Inspected restocks" file="inspected-restocks" dataset={dataset}
        columns={['Product', 'Variant', 'SKU', 'Restocked units']}
        rows={result.data.restocks.map((row) => [row.product, row.variant, row.sku, row.restocked_units])} />
    </>}
    {result?.kind === 'customers' && <>
      <FinancialSummary totals={result.data.totals} customer />
      <ReportTable title="Top buyers" file="customers" dataset={dataset}
        columns={['Customer', 'Email', 'Settled orders', 'Verified collections (PHP)', 'Late receipts (PHP)', 'Completed refunds (PHP)', 'Net collections (PHP)']}
        currency={[3, 4, 5, 6]} rows={result.data.buyers.map((row) => [row.customer, row.email ?? '', row.settled_orders,
          row.collections / 100, row.late_receipts / 100, row.refunds / 100, row.net_collections / 100])} />
    </>}
  </>
}
