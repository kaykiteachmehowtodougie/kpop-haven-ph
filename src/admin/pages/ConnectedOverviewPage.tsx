import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { orderClient, readOrderList, type OrderSummary } from '../../services/orders'
import Icon from '../components/Icon'
import { PageHeading, PanelHead } from '../components/Workspace'
import { useAdmin } from '../context'
import type { Branch } from '../model'
import { ReportEnvironmentNotice } from '../reports/FinancialSummary'
import ConnectedAdminOverview from './ConnectedAdminOverview'
import { ConnectedOrdersTable } from './ConnectedOrdersPage'

export default function ConnectedOverviewPage() {
  return useAdmin().role === 'admin' ? <ConnectedAdminOverview /> : <ConnectedStaffOverview />
}

function ConnectedStaffOverview() {
  const { availableBranches, catalog } = useAdmin()
  const [branch, setBranch] = useState<Branch | ''>('')
  const [params] = useSearchParams()
  const query = params.get('q') ?? ''
  const locations = catalog?.branchIds
  const selected = branch ? locations?.[branch] : undefined
  const [state, setState] = useState<{ orders: OrderSummary[]; open: number; ready: number; low: number; error?: boolean }>()
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const scope = selected ? [selected] : Object.values(locations ?? {})
    const stats = Promise.all(scope.map(async (id) => {
      const { data, error } = await orderClient().rpc('branch_operations', { p_branch: id })
        .abortSignal(controller.signal).maybeSingle()
      if (error || !data) throw error
      return data
    }))
    void Promise.all([readOrderList({ workspace: true, branch: selected, query }, controller.signal), stats]).then(([orders, counts]) => {
      if (!controller.signal.aborted) setState({ orders, open: counts.reduce((sum, row) => sum + (row.open_orders ?? 0), 0),
        ready: counts.reduce((sum, row) => sum + (row.ready_orders ?? 0), 0),
        low: counts.reduce((sum, row) => sum + (row.low_stock_products ?? 0), 0) })
    }).catch(() => { if (!controller.signal.aborted) setState({ orders: [], open: 0, ready: 0, low: 0, error: true }) })
    return () => controller.abort()
  }, [locations, query, retry, selected])
  const stats = [
    { label: 'Open orders', value: state?.open, icon: 'bag', color: 'violet' },
    { label: 'Ready for pickup', value: state?.ready, icon: 'box', color: 'lime' },
    { label: 'Low stock', value: state?.low, icon: 'ticket', color: 'peach' },
  ]

  return <>
    <PageHeading title="Overview" description="Review orders and inventory for your branches.">
      <select aria-label="Overview branch" value={branch} onChange={(event) => {
        setState(undefined)
        setBranch(event.target.value as Branch | '')
      }}>
        <option value="">All assigned branches</option>
        {availableBranches.map((name) => <option key={name}>{name}</option>)}
      </select>
    </PageHeading>
    <ReportEnvironmentNotice environment="development" />
    <section className="stat-grid staff-stats" aria-label="Branch activity">
      {stats.map(({ label, value, icon, color }) => <article key={label}>
        <div className="stat-top"><span className={'stat-icon ' + color}><Icon name={icon} /></span></div>
        <p>{label}</p><h2>{locations && !state?.error ? value ?? '—' : '—'}</h2>
      </article>)}
    </section>
    <section className="panel orders-panel">
      <PanelHead title="Recent orders"><Link className="row-action" to="/admin/orders">View all orders</Link></PanelHead>
      {!state && <p role="status">Loading orders…</p>}
      {state?.error && <p role="alert">Could not load branch activity. <button type="button" onClick={() => setRetry(retry + 1)}>Retry</button></p>}
      {state && !state.error && <ConnectedOrdersTable orders={state.orders.slice(0, 5)} />}
    </section>
  </>
}
