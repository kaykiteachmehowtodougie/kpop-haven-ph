import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { money } from '../../utils/money'
import Icon from '../components/Icon'
import { PageHeading, PanelHead } from '../components/Workspace'
import { useAdmin } from '../context'
import { manilaToday, periods, periodStart, type Period } from '../metrics'
import FinancialSummary, { ReportEnvironmentNotice } from '../reports/FinancialSummary'
import { readBusinessReport, readInventoryReport, useReport, type Trend } from '../reports/report-api'
import { averageCollection, inventorySummary, netCollectionBuckets } from '../reports/report-calculations'
import { ConnectedOrdersTable } from './ConnectedOrdersPage'

function NetCollectionChart({ trend, period, today }: { trend: Trend[]; period: Period; today: string }) {
  const buckets = netCollectionBuckets(trend, period, today)
  const positive = Math.max(0, ...buckets.map((bucket) => bucket.total))
  const negative = Math.max(0, ...buckets.map((bucket) => -bucket.total))
  const range = positive + negative || 1
  const baseline = positive || negative ? positive / range * 100 : 100
  if (!trend.length) return <p className="empty">No payment activity in this period.</p>
  return <>
    <div className="admin-chart report-net-chart" aria-hidden="true">
      {buckets.map(({ date, label, total }, index) => <div className="chart-column" key={date} title={`${date} · ${money(total)}`}>
        <div className="report-chart-track">
          <i style={{ top: `${baseline}%` }} />
          <div className={'chart-bar' + (total < 0 ? ' negative' : '')}
            style={{ top: `${baseline - Math.max(0, total) / range * 100}%`, height: `${Math.abs(total) / range * 100}%` }} />
        </div>
        <small>{buckets.length <= 12 || index % 5 === 0 ? label : '\u00a0'}</small>
      </div>)}
    </div>
    <details className="chart-alternative">
      <summary>View chart data</summary>
      <ul tabIndex={0} aria-label="Net collections chart data">{buckets.map(({ date, total }) => <li key={date}>{date} · {money(total)}</li>)}</ul>
    </details>
  </>
}

export default function ConnectedAdminOverview() {
  const { availableBranches, catalog } = useAdmin()
  const [period, setPeriod] = useState<Period>('Last 7 days')
  const [branch, setBranch] = useState('')
  const [params] = useSearchParams()
  const query = params.get('q') ?? ''
  const orderFilters = new URLSearchParams()
  if (branch) orderFilters.set('branch', branch)
  if (query) orderFilters.set('q', query)
  const today = manilaToday()
  const from = periodStart(period, today) || undefined
  const grain = period === 'Last 7 days' || period === 'Last 30 days' ? 'day' : 'month'
  const load = useCallback((signal: AbortSignal) => readBusinessReport('overview', {
    p_from: from, p_to: today, p_branch: branch || undefined,
  }, signal, grain, query), [branch, from, grain, query, today])
  const loadStock = useCallback((signal: AbortSignal) => readInventoryReport(branch || undefined, signal), [branch])
  const report = useReport(load)
  const stock = useReport(loadStock)
  const data = report.data
  const inventory = stock.data && inventorySummary(stock.data.rows, stock.data.low_stock_threshold)
  const cards = [
    { icon: 'bag', label: 'Net collections', value: data && money(data.totals.net_collections / 100), note: period },
    { icon: 'box', label: 'Orders placed', value: data?.period_orders.orders_placed, note: 'By placement date' },
    { icon: 'users', label: 'Linked customers', value: data?.period_orders.linked_customers, note: 'Distinct customers with orders placed' },
    { icon: 'chart', label: 'Average collection', value: data && money(averageCollection(data.totals.collections, data.totals.settled_orders) / 100),
      note: data ? `${data.totals.settled_orders} settled orders` : 'Verified collections per settled order' },
  ]

  return <>
    <PageHeading title="Overview" description="Review collections, orders and inventory for your branches.">
      <select aria-label="Sales period" value={period} onChange={(event) => setPeriod(event.target.value as Period)}>
        {periods.map((value) => <option key={value}>{value}</option>)}
      </select>
      <select aria-label="Overview branch" value={branch} onChange={(event) => setBranch(event.target.value)}>
        <option value="">All branches</option>
        {availableBranches.map((name) => catalog?.branchIds[name] && <option key={name} value={catalog.branchIds[name]}>{name}</option>)}
      </select>
    </PageHeading>
    {data && <ReportEnvironmentNotice environment={data.environment} />}
    {report.error && <p role="alert">Could not load business metrics. <button type="button" onClick={report.retry}>Retry</button></p>}
    <section className="stat-grid" aria-label="Business metrics">
      {cards.map(({ label, value, note, icon }, index) => <article key={label}>
        <div className="stat-top"><span className={'stat-icon ' + ['violet', 'lime', 'peach', 'blue'][index]}><Icon name={icon} /></span></div>
        <p>{label}</p><h2>{value ?? '—'}</h2><small>{note}</small>
      </article>)}
    </section>
    {data && <FinancialSummary totals={data.totals} />}
    <section className="dashboard-grid">
      <article className="panel sales-panel">
        <PanelHead title="Sales overview" description="Net collections by Manila payment and refund dates." />
        {data ? <NetCollectionChart trend={data.trend} period={period} today={today} />
          : !report.error && <p role="status">Loading business metrics…</p>}
      </article>
      <article className="panel inventory">
        <PanelHead title="Inventory health" description={stock.data
          ? `${stock.data.low_stock_threshold} available units or fewer per product` : undefined}>
          <Link className="row-action" to="/admin/inventory">Manage</Link>
        </PanelHead>
        {inventory && <>
          <div className="inventory-number"><strong>{inventory.low.length}</strong><span>branch items low or out</span></div>
          {(branch ? availableBranches.filter((name) => catalog?.branchIds[name] === branch) : availableBranches).map((name) => {
            const { low, products } = inventory.health.get(name) ?? { low: 0, products: 0 }
            return <div className="stock-row" key={name}>
              <div><span>{name}</span><b>{low} items</b></div>
              <i aria-hidden="true"><span style={{ width: `${products ? low / products * 100 : 0}%` }} /></i>
            </div>
          })}
        </>}
        {stock.error ? <p role="alert">Inventory health unavailable. <button type="button" onClick={stock.retry}>Retry</button></p>
          : !inventory && <p role="status">Loading inventory health…</p>}
      </article>
    </section>
    <section className="panel orders-panel">
      <PanelHead title="Recent orders"><Link className="row-action" to={{ pathname: '/admin/orders', search: orderFilters.toString() }}>View all orders</Link></PanelHead>
      {data && <ConnectedOrdersTable orders={data.recent} params={orderFilters} />}
    </section>
  </>
}
