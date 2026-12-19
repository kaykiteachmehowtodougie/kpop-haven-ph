import { useState } from 'react'
import { money } from '../../utils/money'
import { useAdmin } from '../context'
import { lowStockThreshold, orderTotal, productStock, rankLines, saleOrders, displayStatus } from '../metrics'
import { branches, type Branch } from '../model'
import { PageHeading } from '../components/Workspace'
import ReportTable from '../reports/ReportTable'
import { useAuditEntry } from '../security-audit/useAuditEntry'

export function InventoryReport() {
  useAuditEntry('Sensitive report access', true)
  const { products, stock, availableBranches } = useAdmin()
  const [branch, setBranch] = useState<Branch | 'All'>('All')
  const scope = branch === 'All' || !availableBranches.includes(branch) ? availableBranches : [branch]
  const rows = products.map((product) => {
    const quantities = scope.map((name) => productStock(stock, product.id, name))
    const total = quantities.reduce((sum, number) => sum + number, 0)
    return [product.name, product.artist, product.category, ...quantities, total, total * product.price]
  })
  const low = products.flatMap((product) => scope.flatMap((name) => {
    const quantity = productStock(stock, product.id, name)
    return quantity <= lowStockThreshold ? [[product.name, name, quantity, product.supplier]] : []
  }))
  const value = rows.reduce((sum, row) => sum + Number(row.at(-1)), 0)
  const stockColumns = ['Product', 'Group', 'Category', ...scope, 'Total', 'Retail value']
  return <>
    <PageHeading title="Inventory report" description="Stock and retail value for each branch." />
    <section className="product-filter-bar panel" aria-label="Inventory report filters">
      <label><span>Branch</span><select value={branch} onChange={(event) => setBranch(event.target.value as Branch | 'All')}>
        <option>All</option>{availableBranches.map((name) => <option key={name}>{name}</option>)}
      </select></label>
    </section>
    <section className="workspace-tools"><div className="management-summary"><strong>{money(value)}</strong><span>sample stock value at selling price</span></div></section>
    <ReportTable title="Stock by branch" file="inventory" columns={stockColumns} rows={rows} currency={[stockColumns.length - 1]} />
    <ReportTable title="Low or out of stock (5 or fewer)" file="low-stock" columns={['Product', 'Branch', 'Stock', 'Supplier']} rows={low} />
  </>
}

const names = { sales: 'Sales report', best: 'Best sellers', customers: 'Customer report' }

export default function ReportsPage({ kind }: { kind: keyof typeof names }) {
  useAuditEntry('Sensitive report access', true)
  const { orders, customers } = useAdmin()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [branch, setBranch] = useState('All')
  const selected = saleOrders(orders, from, to, branch)
  const revenue = selected.reduce((sum, order) => sum + orderTotal(order), 0)
  const branchNames = [...branches, 'Unassigned']
  const buyers = [...new Set(selected.map((order) => order.customerId))].map((id) => {
    const matches = selected.filter((order) => order.customerId === id)
    const customer = customers.find((item) => item.id === id)
    return [customer?.name ?? matches[0]?.customer ?? 'Walk-in customer', customer?.email ?? '', matches.length,
      matches.reduce((sum, order) => sum + orderTotal(order), 0)]
  }).sort((a, b) => Number(b[3]) - Number(a[3]))

  return <>
    <PageHeading title={names[kind]} description="Provisional figures from demonstration merchandise lines." />
    <section className="product-filter-bar panel" aria-label="Report filters">
      <label><span>From</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label><span>To</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      <label><span>Branch</span><select value={branch} onChange={(event) => setBranch(event.target.value)}>
        <option>All</option>{branchNames.map((name) => <option key={name}>{name}</option>)}
      </select></label>
      {(from || to || branch !== 'All') && <button className="clear-filters" type="button" onClick={() => { setFrom(''); setTo(''); setBranch('All') }}>Clear filters</button>}
      {from && to && from > to && <p className="form-error" role="status">Choose a start date on or before the end date.</p>}
    </section>
    <section className="workspace-tools"><div className="management-summary"><strong>{money(revenue)}</strong>
      <span>from {selected.length} sample sales, excluding pending and cancelled</span></div></section>
    {kind === 'sales' && <>
      <ReportTable title="Sales by branch" file="sales-by-branch" columns={['Branch', 'Sales', 'Revenue']} currency={[2]}
        rows={branchNames.flatMap((name) => {
          const matches = selected.filter((order) => (order.branch ?? 'Unassigned') === name)
          return matches.length ? [[name, matches.length, matches.reduce((sum, order) => sum + orderTotal(order), 0)]] : []
        })} />
      <ReportTable title="Sales list" file="sales" columns={['Order', 'Date', 'Customer', 'Branch', 'Items', 'Status', 'Total']} currency={[6]}
        rows={selected.map((order) => [order.id, order.date, order.customer, order.branch ?? 'Unassigned',
          order.lines.map((line) => line.quantity + ' × ' + line.name).join(', '), displayStatus(order), orderTotal(order)])} />
    </>}
    {kind === 'best' && <>
      <ReportTable title="Top products" file="best-selling-products" columns={['Product', 'Units sold', 'Revenue']} currency={[2]}
        rows={rankLines(selected, (line) => line.name)} />
      <ReportTable title="Top groups" file="best-selling-groups" columns={['Group', 'Units sold', 'Revenue']} currency={[2]}
        rows={rankLines(selected, (line) => line.artist)} />
    </>}
    {kind === 'customers' && <ReportTable title="Top buyers" file="customers" columns={['Customer', 'Email', 'Sales', 'Total spent']} currency={[3]} rows={buyers} />}
  </>
}
