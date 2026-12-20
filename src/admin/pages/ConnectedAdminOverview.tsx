import Skeleton from '../components/Skeleton'
import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { money } from '../../utils/money'
import Icon from '../components/Icon'
import { PageHeading, PanelHead } from '../components/Workspace'
import { useAdmin } from '../context'
import { TrendChart } from '../reports/Charts'
import { manilaToday, periods, periodStart, type Period } from '../metrics'
import FinancialSummary from '../reports/FinancialSummary'
import { readBusinessReport, readInventoryReport, useReport } from '../reports/report-api'
import { averageCollection, inventorySummary, netCollectionBuckets } from '../reports/report-calculations'
import { ConnectedOrdersTable } from './ConnectedOrdersPage'

export default function ConnectedAdminOverview() {
  const { availableBranches, catalog } = useAdmin()
  const [period, setPeriod] = useState<Period>('Last 7 days')
  const [branch, setBranch] = useState('')
  // Months or days clicked in the chart, newest last; Back removes one.
  const [drill, setDrill] = useState<string[]>([])
  const picked = drill[drill.length - 1]
  const [params] = useSearchParams()
  const query = params.get('q') ?? ''
  const orderFilters = new URLSearchParams()
  if (branch) orderFilters.set('branch', branch)
  if (query) orderFilters.set('q', query)
  const today = manilaToday()
  const monthEnd = (month: string) => month + '-' + new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()
  const from = !picked ? periodStart(period, today) || undefined : picked.length === 7 ? picked + '-01' : picked
  const to = !picked ? today : picked.length === 7 ? [monthEnd(picked), today].sort()[0] : picked
  const grain = picked || period === 'Last 7 days' || period === 'Last 30 days' ? 'day' : 'month'
  const load = useCallback((signal: AbortSignal) => readBusinessReport('overview', {
    p_from: from, p_to: to, p_branch: branch || undefined,
  }, signal, grain, query), [branch, from, grain, query, to])
  const loadStock = useCallback((signal: AbortSignal) => readInventoryReport(branch || undefined, signal), [branch])
  const report = useReport(load, true, JSON.stringify(['dashboard', branch, from, to, grain, query]))
  const stock = useReport(loadStock, true, 'dashboard-stock:' + branch)
  const data = report.data
  const inventory = stock.data && inventorySummary(stock.data.rows, stock.data.low_stock_threshold)
  const cards = [
    { icon: 'bag', label: 'Net collections', value: data && money(data.totals.net_collections / 100), note: picked ?? period },
    { icon: 'box', label: 'Orders placed', value: data?.period_orders.orders_placed, note: 'By placement date' },
    { icon: 'users', label: 'Linked customers', value: data?.period_orders.linked_customers, note: 'Distinct customers with orders placed' },
    { icon: 'chart', label: 'Average collection', value: data && money(averageCollection(data.totals.collections, data.totals.settled_orders) / 100),
      note: data ? `${data.totals.settled_orders} settled orders` : 'Verified collections per settled order' },
  ]

  return <>
    <PageHeading title="Overview" description="Review collections, orders and inventory for your branches.">
      <select aria-label="Sales period" value={period} onChange={(event) => { setPeriod(event.target.value as Period); setDrill([]) }}>
        {periods.map((value) => <option key={value}>{value}</option>)}
      </select>
      <select aria-label="Overview branch" value={branch} onChange={(event) => setBranch(event.target.value)}>
        <option value="">All branches</option>
        {availableBranches.map((name) => catalog?.branchIds[name] && <option key={name} value={catalog.branchIds[name]}>{name}</option>)}
      </select>
    </PageHeading>
    {report.error && <p role="alert">Could not load business metrics. <button type="button" onClick={report.retry}>Retry</button></p>}
    <section className="stat-grid" aria-label="Business metrics">
      {cards.map(({ label, value, note, icon }, index) => <article key={label}>
        <div className="stat-top"><span className={'stat-icon ' + ['violet', 'lime', 'peach', 'blue'][index]}><Icon name={icon} /></span></div>
        <p>{label}</p><h2>{value ?? <i className="skeleton-value" aria-hidden="true" />}</h2><small>{note}</small>
      </article>)}
    </section>
    {data && <FinancialSummary totals={data.totals} />}
    <section className="dashboard-grid">
      <div className="sales-panel">
        {data ? <TrendChart title="Sales overview" grain={grain}
          trend={!data.trend.length ? [] : picked ? data.trend : netCollectionBuckets(data.trend, period, today)
            .map((bucket) => ({ bucket: bucket.date, net_collections: Math.round(bucket.total * 100) }))}
          onSelect={(key) => { if (key !== picked) setDrill([...drill, key]) }}
          onBack={drill.length ? () => setDrill(drill.slice(0, -1)) : undefined} />
          : <article className="panel"><PanelHead title="Sales overview" />{!report.error && <Skeleton label="Loading business metrics…" cards />}</article>}
      </div>
      <article className="panel inventory">
        <PanelHead title="Inventory health" description={stock.data
          ? `${stock.data.low_stock_threshold} available units or fewer per product` : undefined}>
          <Link className="row-action" to="/admin/inventory">Manage</Link>
        </PanelHead>
        {inventory && <>
          <div className="inventory-number"><strong>{inventory.low.length}</strong><span>branch items low or out</span></div>
          {(branch ? availableBranches.filter((name) => catalog?.branchIds[name] === branch) : availableBranches).map((name) => {
            const { low, products } = inventory.health.get(name) ?? { low: 0, products: 0 }
            const id = catalog?.branchIds[name] ?? ''
            return <button type="button" className="stock-row" key={name} aria-pressed={branch === id}
              title={'Show ' + name + ' only'} onClick={() => setBranch(branch === id ? '' : id)}>
              <div><span>{name}</span><b>{low} items</b></div>
              <i aria-hidden="true"><span style={{ width: `${products ? low / products * 100 : 0}%` }} /></i>
            </button>
          })}
        </>}
        {stock.error ? <p role="alert">Inventory health unavailable. <button type="button" onClick={stock.retry}>Retry</button></p>
          : !inventory && <Skeleton label="Loading inventory health…" />}
      </article>
    </section>
    <section className="panel orders-panel">
      <PanelHead title="Recent orders"><Link className="row-action" to={{ pathname: '/admin/orders', search: orderFilters.toString() }}>View all orders</Link></PanelHead>
      {data && <ConnectedOrdersTable orders={data.recent} params={orderFilters} />}
    </section>
  </>
}
