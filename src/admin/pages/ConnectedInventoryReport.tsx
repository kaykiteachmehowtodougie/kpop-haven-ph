import { useCallback, useState } from 'react'
import { money } from '../../utils/money'
import { PageHeading } from '../components/Workspace'
import { useAdmin } from '../context'
import { reportDataset, ReportEnvironmentNotice } from '../reports/FinancialSummary'
import InventoryMovements from '../reports/InventoryMovements'
import ReportTable from '../reports/ReportTable'
import { readInventoryReport, useReport } from '../reports/report-api'
import { inventorySummary } from '../reports/report-calculations'

export default function ConnectedInventoryReport() {
  const { catalog, availableBranches } = useAdmin()
  const [branchId, setBranchId] = useState('')
  const load = useCallback((signal: AbortSignal) => readInventoryReport(undefined, signal), [])
  const report = useReport(load)
  const data = report.data
  const rows = data?.rows.filter((row) => !branchId || row.branch_id === branchId)
  const summary = data && rows && inventorySummary(rows, data.low_stock_threshold)
  const selection = availableBranches.filter((branch) => !branchId || catalog?.branchIds[branch] === branchId)
  const dataset = data && reportDataset(data.environment)
  const stockColumns = ['Product', 'Group', 'Category', ...selection, 'On hand', 'Reserved', 'Available', 'Estimated Retail Stock Value (PHP)']
  return <>
    <PageHeading title="Inventory report" description="Current stock by branch. Branch columns show available units." />
    {data && <ReportEnvironmentNotice environment={data.environment} />}
    <section className="product-filter-bar panel" aria-label="Inventory report filters">
      <label><span>Branch</span><select value={branchId} onChange={(event) => setBranchId(event.target.value)}>
        <option value="">All branches</option>
        {availableBranches.map((name) => catalog?.branchIds[name] && <option key={name} value={catalog.branchIds[name]}>{name}</option>)}
      </select></label>
    </section>
    {!data && (report.error ? <p role="alert">Inventory report unavailable. <button type="button" onClick={report.retry}>Retry</button></p>
      : <p role="status">Loading inventory report…</p>)}
    {data && rows && summary && dataset && <>
      <section className="workspace-tools"><div className="management-summary">
        <strong>{money(summary.retailCentavos / 100)}</strong><span>Estimated Retail Stock Value · On hand at current selling prices</span>
      </div></section>
      <ReportTable title="Stock by branch" file="inventory" dataset={dataset} columns={stockColumns} currency={[stockColumns.length - 1]}
        rows={summary.products.map((row) => [row.name, row.artist, row.category, ...selection.map((branch) => row.branches.get(branch) ?? 0),
          row.onHand, row.reserved, row.available, row.retailCentavos / 100])} />
      <ReportTable title={`Low or out of stock (${data.low_stock_threshold} or fewer)`} file="low-stock" dataset={dataset}
        columns={['Product', 'Branch', 'Available', 'Supplier']} rows={summary.low.map((row) => [row.product, row.branch, row.units, row.supplier])} />
      <ReportTable title="Stock by variant" file="variant-stock" dataset={dataset}
        columns={['Product', 'Variant', 'SKU', 'Branch', 'On hand', 'Reserved', 'Available']}
        rows={rows.map((row) => [row.product, row.variant, row.sku, row.branch, row.on_hand, row.reserved, row.available])} />
    </>}
    {dataset && <InventoryMovements branchId={branchId || undefined} dataset={dataset} />}
  </>
}
