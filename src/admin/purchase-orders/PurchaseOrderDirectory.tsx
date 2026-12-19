import { useState } from 'react'
import { Link } from 'react-router'
import { DataTable, PageHeading, PanelHead, Status } from '../components/Workspace'
import { supplierCurrencies } from '../suppliers/model'
import { SupplierSelect } from '../suppliers/forms'
import { approvalStatus, canAccessDestination, currentVersion, destinations, isPending, poStatuses,
  purchaseOrderPath, type PoActor, type PurchaseOrder } from './model'
import { formatQuoted, poTotals } from './money'
import { usePurchaseOrders } from './store'

const blank = { query: '', supplier: '', branch: '', status: '', approval: '', currency: '', creator: '', from: '', to: '', view: 'updated' }
const views = { updated: 'Recently updated', created: 'Recently created', pending: 'Pending approvals', history: 'Historical orders' }
const closed = (order: PurchaseOrder) => ['Closed', 'Cancelled', 'Rejected'].includes(order.status)
const dateTime = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })
export const poTime = (at: string) => dateTime.format(new Date(at))

function orderTotal(order: PurchaseOrder) {
  const version = currentVersion(order)
  return formatQuoted(poTotals(version).quoted, version.currency)
}

function OrderRows({ orders, label }: { orders: readonly PurchaseOrder[]; label: string }) {
  return <DataTable label={label} columns={['Reference', 'Supplier', 'Destination', 'Order date', 'Currency', 'Quoted total', 'Prepared by', 'Approval', 'Status']}
    empty={orders.length ? undefined : 'No purchase orders match.'}>
    {orders.map(order => <tr key={order.id}>
      <td><Link to={purchaseOrderPath + '/' + order.id}>{order.reference}</Link></td>
      <td>{order.supplier.name}</td><td>{order.destination}</td><td>{order.orderedOn}</td><td>{currentVersion(order).currency}</td>
      <td>{orderTotal(order)}</td><td>{order.creatorName}</td><td>{approvalStatus(order)}</td><td><Status value={order.status} /></td>
    </tr>)}
  </DataTable>
}

export function SupplierPurchaseOrderHistory({ supplierId, actor }: { supplierId: string; actor?: PoActor }) {
  const orders = usePurchaseOrders().filter(order => order.supplier.id === supplierId && canAccessDestination(actor, order.destination))
  return <section className="panel data-panel"><PanelHead title="Purchase order history" description="Fictional orders created in this preview." />
    <OrderRows orders={orders} label="Supplier purchase order history" />
  </section>
}

function counts(orders: readonly PurchaseOrder[], getLabel: (order: PurchaseOrder) => string) {
  const result = new Map<string, number>()
  for (const order of orders) {
    const label = getLabel(order)
    result.set(label, (result.get(label) ?? 0) + 1)
  }
  return [...result].sort(([left], [right]) => left.localeCompare(right))
}

function Counts({ label, values }: { label: string; values: [string, number][] }) {
  return <div><h3>{label}</h3><dl className="po-facts">
    {values.map(([name, count]) => <div key={name}><dt>{name}</dt><dd>{count}</dd></div>)}
  </dl>{!values.length && <p>No activity yet.</p>}</div>
}

function Summary({ orders }: { orders: readonly PurchaseOrder[] }) {
  const commitmentRows = supplierCurrencies.map(currency => {
    const approved = orders.filter(order => ['Approved', 'Closed'].includes(order.status) && currentVersion(order).currency === currency)
    const total = approved.reduce((amount, order) => amount + poTotals(currentVersion(order)).quoted, 0n)
    const incomplete = approved.filter(order => poTotals(currentVersion(order)).missing > 0).length
    return { currency, count: approved.length, total, incomplete }
  })
  return <section className="panel data-panel po-summary">
    <PanelHead title="Procurement summary" description="Organization-wide fictional activity. Commitments cover known quoted amounts." />
    <Counts label="Approval queue" values={[
      ['Draft', orders.filter(order => order.status === 'Draft').length], ['Pending approval', orders.filter(isPending).length],
      ['Approved', orders.filter(order => order.status === 'Approved').length], ['Rejected', orders.filter(order => order.status === 'Rejected').length],
    ]} />
    <div className="po-fields">
      <Counts label="Orders by supplier" values={counts(orders, order => order.supplier.name + ' (' + order.supplier.code + ')')} />
      <Counts label="Orders by branch" values={counts(orders, order => order.destination)} />
      <Counts label="Orders by currency" values={counts(orders, order => currentVersion(order).currency)} />
    </div>
    <DataTable label="Approved quoted commitments" columns={['Currency', 'Approved or closed orders', 'Known quoted commitment', 'Orders with unspecified charges']}>
      {commitmentRows.map(row => <tr key={row.currency}><td>{row.currency}</td><td>{row.count}</td>
        <td>{formatQuoted(row.total, row.currency)}</td><td>{row.incomplete}</td></tr>)}
    </DataTable>
    <p>Payments and inventory receipts are separate from these simulated approvals.</p>
    <details><summary>Recent procurement activity</summary>
      <ul>{orders.flatMap(order => order.events.map(event => ({ order, event }))).sort((a, b) => b.event.at.localeCompare(a.event.at))
        .slice(0, 20).map(({ order, event }) => <li key={order.id + ':' + event.versionId + ':' + event.action}>
          <Link to={purchaseOrderPath + '/' + order.id}>{order.reference}</Link> · {event.to} · {event.actorName} · {poTime(event.at)}
        </li>)}</ul>
    </details>
  </section>
}

export default function PurchaseOrderDirectory({ orders, actor }: { orders: readonly PurchaseOrder[]; actor: PoActor }) {
  const [filters, setFilters] = useState(blank)
  const update = (key: keyof typeof blank, value: string) => setFilters(current => ({ ...current, [key]: value }))
  const suppliers = Object.fromEntries(orders.map(order => [order.supplier.id, order.supplier.name]))
  const creators = Object.fromEntries(orders.map(order => [order.creator, order.creatorName]))
  const query = filters.query.trim().toLowerCase()
  const matching = orders.filter(order => {
    const version = currentVersion(order)
    return [order.reference, order.supplier.name, order.supplier.code, ...version.lines.map(line => line.quote.reference)]
      .some(value => value.toLowerCase().includes(query)) &&
      (!filters.supplier || order.supplier.id === filters.supplier) && (!filters.branch || order.destination === filters.branch) &&
      (!filters.status || order.status === filters.status) && (!filters.approval || approvalStatus(order) === filters.approval) &&
      (!filters.currency || version.currency === filters.currency) && (!filters.creator || order.creator === filters.creator) &&
      (!filters.from || order.orderedOn >= filters.from) && (!filters.to || order.orderedOn <= filters.to) &&
      (filters.view !== 'pending' || isPending(order)) && (filters.view !== 'history' || closed(order))
  }).sort((a, b) => filters.view === 'created' ? b.createdAt.localeCompare(a.createdAt) : b.updatedAt.localeCompare(a.updatedAt))
  return <>
    <PageHeading title="Purchase order management" description={actor.role === 'admin' ? 'Fictional organization procurement.'
      : 'Fictional procurement for ' + actor.branch + '.'}>
      <Link to="new" className="row-action primary-action">Prepare purchase order</Link>
    </PageHeading>
    <section className="panel data-panel">
      <PanelHead title="Purchase order directory" />
      <div className="admin-form po-fields">
        <label>Search purchase orders<input type="search" value={filters.query} onChange={event => update('query', event.target.value)} /></label>
        <SupplierSelect name="poView" label="View" value={filters.view} options={Object.keys(views)}
          display={key => views[key as keyof typeof views]} onChange={value => update('view', value)} />
        <SupplierSelect name="filterSupplier" label="Supplier" empty="All suppliers" value={filters.supplier}
          options={Object.keys(suppliers)} display={key => suppliers[key]} onChange={value => update('supplier', value)} />
        <SupplierSelect name="filterBranch" label="Branch" empty="All authorized destinations" value={filters.branch}
          options={destinations.filter(item => canAccessDestination(actor, item))} onChange={value => update('branch', value)} />
        <SupplierSelect name="filterStatus" label="PO status" empty="All statuses" value={filters.status}
          options={poStatuses} onChange={value => update('status', value)} />
        <SupplierSelect name="filterApproval" label="Approval status" empty="All approval states" value={filters.approval}
          options={['Not submitted', 'Pending approval', 'Approved', 'Rejected', 'Revision Required', 'Cancelled']} onChange={value => update('approval', value)} />
        <SupplierSelect name="filterCurrency" label="Currency" empty="All currencies" value={filters.currency}
          options={supplierCurrencies} onChange={value => update('currency', value)} />
        <SupplierSelect name="filterCreator" label="Created by" empty="All preparers" value={filters.creator}
          options={Object.keys(creators)} display={key => creators[key]} onChange={value => update('creator', value)} />
        <label>Order date from<input type="date" value={filters.from} onChange={event => update('from', event.target.value)} /></label>
        <label>Order date through<input type="date" value={filters.to} onChange={event => update('to', event.target.value)} /></label>
      </div>
      <div className="po-actions"><button className="row-action" type="button" onClick={() => setFilters(blank)}>Clear filters</button>
        <span role="status">{matching.length} of {orders.length} purchase orders</span></div>
      {filters.from && filters.to && filters.from > filters.to && <p role="alert">The end date must be on or after the start date.</p>}
      <OrderRows orders={matching} label="Purchase order directory" />
    </section>
    {actor.role === 'admin' && <Summary orders={orders} />}
  </>
}
