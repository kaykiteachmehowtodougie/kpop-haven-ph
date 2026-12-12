import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { money } from '../../utils/money'
import { useAdmin } from '../context'
import { useAuth } from '../../services/auth-context'
import { displayStatus, lowStockThreshold, manilaToday, needsAction, orderTotal, periods, periodStart, productStock, saleOrders, type Period } from '../metrics'
import type { Branch } from '../model'
import Icon from '../components/Icon'
import SalesChart from '../components/SalesChart'
import { PageHeading, PanelHead } from '../components/Workspace'
import OrderTable, { orderMatches } from '../orders/OrderTable'

export default function OverviewPage() {
  const { orders, customers, products, stock, role, availableBranches, connected, catalog, catalogError } = useAdmin()
  const { mode } = useAuth()
  const [period, setPeriod] = useState<Period>('Last 7 days')
  const [branch, setBranch] = useState<Branch | 'All'>('All')
  const [params] = useSearchParams()
  const today = manilaToday()
  const staff = role === 'staff'
  const description = mode === 'demo'
    ? (staff ? 'Good morning, Demo Staff. Here are the orders that need action.' : 'Welcome back, Demo Admin. Review sample activity across your store.')
    : (staff ? 'Review sample orders for your assigned branches.' : 'Welcome back. Review sample activity across your store.')
  const start = periodStart(period, today)
  const scope = orders.filter((order) => branch === 'All' || order.branch === branch)
  const sales = saleOrders(scope, start, today)
  const salesTotal = sales.reduce((sum, order) => sum + orderTotal(order), 0)
  const low = (branch === 'All' ? availableBranches : [branch]).map((name) => ({
    name, total: products.filter((product) => (!connected || !product.preorder) && productStock(stock, product.id, name) <= lowStockThreshold).length,
  }))
  const lowCount = low.reduce((sum, item) => sum + item.total, 0)
  const count = (...statuses: string[]) => scope.filter((order) => statuses.includes(displayStatus(order))).length
  const recent = scope.filter((order) => orderMatches(order, params.get('q') ?? '') && (!staff || needsAction(order)))
  const cards = staff ? [
    { icon: 'bag', label: 'Orders to pack', value: count('Paid', 'Processing'), note: 'Paid or processing' },
    { icon: 'box', label: 'Ready for pickup', value: count('Ready for Pickup'), note: 'Waiting for customers' },
    { icon: 'users', label: 'Pending orders', value: count('Pending'), note: 'Awaiting action' },
    { icon: 'ticket', label: 'Low stock', value: connected && !catalog ? '—' : lowCount, note: 'Branch items at 5 or fewer' },
  ] : [
    { icon: 'bag', label: 'Total revenue', value: money(salesTotal), note: period + ' · sample calculation' },
    { icon: 'box', label: 'Orders', value: scope.filter((order) => order.status !== 'Cancelled' && order.date >= start && order.date <= today).length, note: count('Pending') + ' pending in selection' },
    { icon: 'users', label: 'Customers', value: customers.length, note: 'Total customer records' },
    { icon: 'chart', label: 'Average sale', value: money(sales.length ? Math.round(salesTotal / sales.length) : 0), note: sales.length + ' sample sales counted' },
  ]
  return <>
    <PageHeading title="Overview" description={description}>
      {!staff && <select aria-label="Sales period" value={period} onChange={(event) => setPeriod(event.target.value as Period)}>
        {periods.map((value) => <option key={value}>{value}</option>)}
      </select>}
      <select aria-label="Overview branch" value={branch} onChange={(event) => setBranch(event.target.value as Branch | 'All')}>
        <option value="All">{availableBranches.length === 3 ? 'All branches' : 'All assigned branches'}</option>
        {availableBranches.map((name) => <option key={name}>{name}</option>)}
      </select>
    </PageHeading>
    <section className={'stat-grid' + (staff ? ' staff-stats' : '')} aria-label="Demonstration metrics">
      {cards.map(({ icon, label, value, note }, index) => <article key={label}>
        <div className="stat-top"><span className={'stat-icon ' + ['violet', 'lime', 'peach', 'blue'][index]}><Icon name={icon} /></span></div>
        <p>{label}</p><h2>{value}</h2><small>{note}</small>
      </article>)}
    </section>
    {!staff && <section className="dashboard-grid">
      <article className="panel sales-panel">
        <PanelHead title="Sales overview" description="Provisional merchandise revenue. Pending and cancelled are excluded." />
        <SalesChart orders={sales} period={period} today={today} />
      </article>
      <article className="panel inventory">
        <PanelHead title="Inventory health" description="Stock at 5 units or fewer"><Link className="row-action" to="/admin/inventory">Manage</Link></PanelHead>
        <div className="inventory-number"><strong>{connected && !catalog ? '—' : lowCount}</strong><span>{connected && !catalog ? catalogError ? 'Inventory unavailable' : 'Loading inventory…' : 'branch items low or out'}</span></div>
        {(!connected || catalog) && low.map(({ name, total }) => <div className="stock-row" key={name}>
          <div><span>{name}</span><b>{total} items</b></div>
          <i aria-hidden="true"><span style={{ width: (products.length ? total / products.length * 100 : 0) + '%' }} /></i>
        </div>)}
      </article>
    </section>}
    <section className="panel orders-panel">
      <PanelHead title={staff ? 'Orders needing action' : 'Recent orders'} description={staff ? 'Open a sample order to update its status' : 'Latest sample purchases'}>
        {!staff && <Link className="row-action" to="/admin/orders">View all orders <Icon name="chevron" size={14} /></Link>}
      </PanelHead>
      <OrderTable orders={staff ? recent : recent.slice(0, 5)} empty={staff ? 'Nothing to do right now.' : 'No orders found.'} />
    </section>
  </>
}
