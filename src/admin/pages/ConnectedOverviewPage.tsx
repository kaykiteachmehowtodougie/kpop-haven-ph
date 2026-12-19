import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { orderClient, readOrderList } from '../../services/orders'
import { configuredEnvironment } from '../../services/supabase'
import Icon from '../components/Icon'
import { PageHeading, PanelHead } from '../components/Workspace'
import { useAdmin } from '../context'
import type { Branch } from '../model'
import { ReportEnvironmentNotice } from '../reports/FinancialSummary'
import { useReport } from '../reports/report-api'
import ConnectedAdminOverview from './ConnectedAdminOverview'
import { ConnectedOrdersTable } from './ConnectedOrdersPage'

export default function ConnectedOverviewPage() {
  return useAdmin().role === 'admin' ? <ConnectedAdminOverview /> : <ConnectedStaffOverview />
}

function ConnectedStaffOverview() {
  const { availableBranches, catalog, catalogError, refreshCatalog } = useAdmin()
  const [branch, setBranch] = useState<Branch | ''>('')
  const [params] = useSearchParams()
  const query = params.get('q') ?? ''
  const selected = branch && availableBranches.includes(branch) ? catalog?.branchIds[branch] : undefined
  const scope = selected ?? (branch ? '' : availableBranches.flatMap((name) => catalog?.branchIds[name] ?? []).join(','))
  const canReadOrders = !!scope || (!branch && !catalog && availableBranches.length > 0)
  const loadCounts = useCallback(async (signal: AbortSignal) => {
    const counts = await Promise.all(scope.split(',').map(async (id) => {
      const { data, error } = await orderClient().rpc('branch_operations', { p_branch: id })
        .abortSignal(signal).maybeSingle()
      if (error || !data) throw error
      return data
    }))
    return { open: counts.reduce((sum, row) => sum + (row.open_orders ?? 0), 0),
      ready: counts.reduce((sum, row) => sum + (row.ready_orders ?? 0), 0),
      low: counts.reduce((sum, row) => sum + (row.low_stock_products ?? 0), 0) }
  }, [scope])
  const loadOrders = useCallback((signal: AbortSignal) => readOrderList({ workspace: true, branch: selected, query }, signal), [selected, query])
  const counts = useReport(loadCounts, !!scope)
  const orders = useReport(loadOrders, canReadOrders)
  const orderFilters = new URLSearchParams()
  if (selected) orderFilters.set('branch', selected)
  if (query) orderFilters.set('q', query)
  const stats = [
    { label: 'Open orders', value: counts.data?.open, icon: 'bag', color: 'violet' },
    { label: 'Ready for pickup', value: counts.data?.ready, icon: 'box', color: 'lime' },
    { label: 'Low stock', value: counts.data?.low, icon: 'ticket', color: 'peach' },
  ]

  return <>
    <PageHeading title="Overview" description="Review orders and inventory for your branches.">
      <select aria-label="Overview branch" value={branch} disabled={!catalog} onChange={(event) => setBranch(event.target.value as Branch | '')}>
        <option value="">All assigned branches</option>
        {branch && !selected && <option value={branch}>Branch unavailable</option>}
        {availableBranches.map((name) => <option key={name}>{name}</option>)}
      </select>
    </PageHeading>
    {configuredEnvironment && <ReportEnvironmentNotice environment={configuredEnvironment} />}
    {catalogError && <p role="alert">Could not refresh branch data. <button type="button" className="row-action" onClick={refreshCatalog}>Retry branches</button></p>}
    {!scope && !catalogError && <p role="status">{catalog ? 'No available branches for this selection.' : 'Loading assigned branches…'}</p>}
    <section className="stat-grid staff-stats" aria-label="Branch activity">
      {stats.map(({ label, value, icon, color }) => <article key={label}>
        <div className="stat-top"><span className={'stat-icon ' + color}><Icon name={icon} /></span></div>
        <p>{label}</p><h2>{value ?? '—'}</h2>
      </article>)}
    </section>
    {scope && (counts.error ? <p role="alert">Could not load branch activity. <button className="row-action" type="button" onClick={counts.retry}>Retry activity</button></p>
      : !counts.data && <p role="status">Loading branch activity…</p>)}
    <section className="panel orders-panel">
      <PanelHead title="Recent orders">{canReadOrders && <Link className="row-action" to={{ pathname: '/admin/orders', search: orderFilters.toString() }}>View all orders</Link>}</PanelHead>
      {canReadOrders && (orders.error ? <p role="alert">Could not load recent orders. <button className="row-action" type="button" onClick={orders.retry}>Retry orders</button></p>
        : orders.data ? <ConnectedOrdersTable orders={orders.data.slice(0, 5)} params={orderFilters} /> : <p role="status">Loading orders…</p>)}
    </section>
  </>
}
