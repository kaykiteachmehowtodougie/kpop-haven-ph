import { useState } from 'react'
import { Link } from 'react-router'
import { DataTable, PageHeading, PanelHead } from '../components/Workspace'
import { destinations } from '../purchase-orders/model'
import { formatQuoted } from '../purchase-orders/money'
import { SupplierSelect } from '../suppliers/forms'
import { supplierCurrencies, supplierName } from '../suppliers/model'
import { invoiceBalance, payableSummary, settlementLabel, unallocated } from './ledger'
import { invoiceStates, invoiceVersion, type Payables } from './model'
import { sum } from './money'
import type { WorkspacePayables } from './PayableForms'
import { CreditRows, InvoiceRows, PaymentRows } from './PayablesTables'

const filtersInitial = { query: '', supplier: '', order: '', shipment: '', currency: '', branch: '', status: '', from: '', through: '',
  paymentFrom: '', paymentThrough: '' }
const settlement = ['Unpaid', 'Partially paid', 'Partially credited', 'Fully paid', 'Settled with credit', 'Overdue', 'Upcoming due']
const displayHorizon = (day: string) => new Date(Date.parse(day + 'T00:00:00Z') + 14 * 86_400_000).toISOString().slice(0, 10)

export default function PayablesDashboard({ context, state }: { context: WorkspacePayables; state: Payables }) {
  const [filters, setFilters] = useState(filtersInitial)
  const set = (key: keyof typeof filters, value: string) => setFilters(current => ({ ...current, [key]: value }))
  const today = context.today
  const soon = displayHorizon(today)
  const search = filters.query.trim().toLowerCase()
  const orderRefs = new Map(state.invoices.map(item => [item.orderId, item.orderReference]))
  const shipmentRefs = new Map(context.shipments.map(item => [item.id, item.reference]))
  const suppliers = new Map(context.suppliers.map(item => [item.id, supplierName(item)]))
  const filtered = state.invoices.filter(item => {
    const version = invoiceVersion(item)
    return (!filters.supplier || item.supplier.id === filters.supplier) && (!filters.order || item.orderId === filters.order) &&
      (!filters.shipment || version.shipmentIds.includes(filters.shipment)) && (!filters.branch || item.destination === filters.branch) &&
      (!filters.currency || version.total.currency === filters.currency) &&
      (!filters.from || version.invoiceDay >= filters.from) && (!filters.through || version.invoiceDay <= filters.through) &&
      [item.reference, version.supplierReference, item.supplier.name, item.orderReference, ...version.shipmentIds.map(id => shipmentRefs.get(id) ?? id)]
        .some(value => value.toLowerCase().includes(search))
  })
  const invoices = filtered.filter(item => {
    const due = invoiceVersion(item).dueDay
    const open = invoiceBalance(state, item).outstanding > 0n
    return !filters.status || item.status === filters.status || settlementLabel(state, item) === filters.status ||
      (filters.status === 'Overdue' && open && due < today) || (filters.status === 'Upcoming due' && open && due >= today && due <= soon)
  })
  const scope = new Set(invoices.map(item => item.id))
  const hasInvoiceFilters = Boolean(filters.query || filters.order || filters.shipment || filters.branch || filters.status || filters.from || filters.through)
  const payments = state.payments.filter(item => (!filters.supplier || item.supplierId === filters.supplier) &&
    (!filters.currency || item.money.currency === filters.currency) &&
    (!filters.paymentFrom || item.date >= filters.paymentFrom) && (!filters.paymentThrough || item.date <= filters.paymentThrough) &&
    (!hasInvoiceFilters || scope.has(item.invoiceId) || state.allocations.some(row => row.paymentId === item.id && scope.has(row.invoiceId))))
  const credits = state.credits.filter(item => scope.has(item.invoiceId) && item.status === 'Pending review')
  const byCurrency = payableSummary(state, invoices, today, soon)
  const options = (key: keyof typeof filters, label: string, values: Map<string, string>) =>
    <SupplierSelect name={key} label={label} options={[...values.keys()]} display={id => values.get(id) ?? id} empty={'All ' + label.toLowerCase() + ' options'}
      value={filters[key]} onChange={value => set(key, value)} />
  const groupHeads = ['Currency', 'Approved obligations', 'Allocated verified payments', 'Approved credits', 'Outstanding']
  return <>
    <PageHeading title="Supplier payments" description="Administrator-only fictional supplier accounts payable.">
      <Link className="row-action primary-action" to="invoices/new">Register supplier invoice</Link>
      <Link className="row-action" to="payments/new">Record supplier payment</Link>
    </PageHeading>
    <section className="panel data-panel">
      <PanelHead title="Supplier invoice directory" />
      <div className="admin-form shipment-fields">
        <label>Search invoices<input type="search" value={filters.query} onChange={event => set('query', event.target.value)} /></label>
        {options('supplier', 'Supplier', suppliers)}{options('order', 'Purchase order', orderRefs)}{options('shipment', 'Shipment', shipmentRefs)}
        <SupplierSelect name="currency" label="Original currency" options={supplierCurrencies} empty="All currencies"
          value={filters.currency} onChange={value => set('currency', value)} />
        <SupplierSelect name="branch" label="Destination branch" options={destinations} empty="All destinations"
          value={filters.branch} onChange={value => set('branch', value)} />
        <SupplierSelect name="status" label="Invoice status" options={[...invoiceStates, ...settlement]} empty="All statuses"
          value={filters.status} onChange={value => set('status', value)} />
        <label>Invoice from<input type="date" value={filters.from} onChange={event => set('from', event.target.value)} /></label>
        <label>Invoice through<input type="date" value={filters.through} onChange={event => set('through', event.target.value)} /></label>
      </div>
      <div className="shipment-actions"><button className="row-action" type="button" onClick={() => setFilters(filtersInitial)}>Clear filters</button>
        <span role="status">{invoices.length} of {state.invoices.length} invoices</span></div>
      <InvoiceRows state={state} invoices={invoices} today={today} label="Supplier invoice directory" />
    </section>
    <section className="panel data-panel">
      <PanelHead title="Accounts payable reporting" description="Approved obligations exclude pending invoices, purchase commitments and estimated quotation expenses. Upcoming covers the next 14 Manila calendar days." />
      <DataTable label="Accounts payable by currency" columns={[...groupHeads, 'Pending invoices', 'Overdue', 'Upcoming due']}>
        {byCurrency.map(row => <tr key={row.currency}><td>{row.currency}</td>
          {[row.approved, row.paid, row.credits, row.outstanding, row.pending].map((value, index) => <td key={index}>{formatQuoted(value, row.currency)}</td>)}
          <td>{row.overdue}</td><td>{row.upcoming}</td></tr>)}
      </DataTable>
      <dl className="shipment-facts">
        {settlement.slice(0, 5).map(label => <div key={label}><dt>{label}</dt><dd>{invoices.filter(item => settlementLabel(state, item) === label).length}</dd></div>)}
        <div><dt>Credits awaiting approval</dt><dd>{credits.length}</dd></div>
      </dl>
      <details><summary>Accounts payable by destination</summary>
        <DataTable label="Accounts payable by branch" columns={['Destination', ...groupHeads]}>
          {destinations.flatMap(branch => payableSummary(state, invoices.filter(item => item.destination === branch), today, soon)
            .map(row => <tr key={branch + row.currency}><td>{branch}</td><td>{row.currency}</td>
              {[row.approved, row.paid, row.credits, row.outstanding].map((value, index) => <td key={index}>{formatQuoted(value, row.currency)}</td>)}</tr>))}
        </DataTable>
      </details>
      <details open><summary>Supplier account summaries</summary>
        <DataTable label="Accounts payable by supplier" columns={['Supplier account', ...groupHeads]} empty={suppliers.size ? undefined : 'No suppliers.'}>
          {[...suppliers].filter(([id]) => !filters.supplier || filters.supplier === id).flatMap(([id, name]) =>
            payableSummary(state, invoices.filter(item => item.supplier.id === id), today, soon).filter(row => row.approved || row.pending || row.outstanding)
              .map(row => <tr key={id + row.currency}><td><Link to={'suppliers/' + id}>{name}</Link></td><td>{row.currency}</td>
                {[row.approved, row.paid, row.credits, row.outstanding].map((value, index) => <td key={index}>{formatQuoted(value, row.currency)}</td>)}</tr>))}
        </DataTable>
        <ul>{[...suppliers].filter(([id]) => !filters.supplier || filters.supplier === id).map(([id, name]) =>
          <li key={id}><Link to={'suppliers/' + id}>{name} account and statements</Link></li>)}</ul>
      </details>
    </section>
    <section className="panel data-panel">
      <PanelHead title="Payments by period" description="Recorded supplier transactions, verification and unallocated amounts are separate from customer collections." />
      <div className="admin-form shipment-fields">
        <label>Payment date from<input type="date" value={filters.paymentFrom} onChange={event => set('paymentFrom', event.target.value)} /></label>
        <label>Payment date through<input type="date" value={filters.paymentThrough} onChange={event => set('paymentThrough', event.target.value)} /></label>
      </div>
      <DataTable label="Supplier payment period totals" columns={['Currency', 'Recorded original amount', 'Verified amount', 'Unallocated verified amount']}>
        {supplierCurrencies.map(currency => {
          const all = payments.filter(item => item.money.currency === currency)
          const verified = all.filter(item => item.status === 'Verified')
          return <tr key={currency}><td>{currency}</td><td>{formatQuoted(sum(all, item => item.money.amount), currency)}</td>
            <td>{formatQuoted(sum(verified, item => item.money.amount), currency)}</td>
            <td>{formatQuoted(sum(verified, item => unallocated(state, item)), currency)}</td></tr>
        })}
      </DataTable>
      <PaymentRows state={state} payments={payments} label="Supplier payments by period" />
    </section>
    <section className="panel data-panel"><PanelHead title="Credit notes awaiting approval" />
      <CreditRows state={state} credits={credits} label="Proposed supplier credits" />
    </section>
  </>
}
