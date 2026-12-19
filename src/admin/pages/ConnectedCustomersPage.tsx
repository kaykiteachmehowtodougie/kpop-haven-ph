import { useCallback, useEffect, useRef, useState } from 'react'
import { money } from '../../utils/money'
import Icon from '../components/Icon'
import { DataTable, PageHeading, PanelHead } from '../components/Workspace'
import { customerPageSize, readCustomerDirectory, readCustomerManagementDetail, type CustomerActivity } from '../customers/customer-api'
import { reportDataset } from '../reports/FinancialSummary'
import { useReport } from '../reports/report-api'
import { ConnectedOrdersTable } from './ConnectedOrdersPage'

function PageButtons({ offset, total, change, label }: { offset: number; total: number; change: (offset: number) => void; label: string }) {
  if (!offset && total <= customerPageSize) return null
  return <div className="workspace-tools" role="group" aria-label={label}>
    <button type="button" className="row-action" disabled={!offset} onClick={() => change(offset - customerPageSize)}>Previous</button>
    <button type="button" className="row-action" disabled={offset + customerPageSize >= total}
      onClick={() => change(offset + customerPageSize)}>Next</button>
  </div>
}

function CustomerDetails({ id, close }: { id: string; close: () => void }) {
  const [offset, setOffset] = useState(0)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => { panel.current?.focus() }, [])
  const load = useCallback((signal: AbortSignal) => readCustomerManagementDetail(id, offset, signal), [id, offset])
  const { data, error, retry } = useReport(load)
  const customer = data?.customer
  return <section ref={panel} tabIndex={-1} className="panel orders-panel" aria-label="Customer details">
    <PanelHead title={customer?.display_name ?? 'Customer details'} description={customer?.email ?? undefined}>
      <button type="button" className="row-action" onClick={close}>Close details</button>
    </PanelHead>
    {error && <p role="alert">Could not load customer details. <button type="button" onClick={retry}>Retry</button></p>}
    {!error && data === undefined && <p role="status">Loading customer details…</p>}
    {data === null && <p role="status">Customer unavailable.</p>}
    {data && <>
      <div className="report-financial-summary"><dl>
        <div><dt>Phone</dt><dd>{data.customer.phone || '—'}</dd></div>
        <div><dt>Favorite artist</dt><dd>{data.customer.favorite_artist || '—'}</dd></div>
        <div><dt>Profile status</dt><dd>{data.customer.archived ? 'Archived' : 'Active'}</dd></div>
      </dl></div>
      <PanelHead title="Linked order history" />
      <ConnectedOrdersTable orders={data.orders} empty="No linked orders." />
      <PageButtons offset={offset} total={data.order_total} change={setOffset} label="Customer order history pages" />
    </>}
  </section>
}

export default function ConnectedCustomersPage() {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [activity, setActivity] = useState<CustomerActivity>('all')
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<string>()
  const opener = useRef<HTMLButtonElement>(null)
  const pendingSearch = query.trim() !== search
  useEffect(() => {
    if (!pendingSearch) return
    const timeout = window.setTimeout(() => { setSearch(query.trim()); setOffset(0) }, 250)
    return () => window.clearTimeout(timeout)
  }, [pendingSearch, query])
  const load = useCallback((signal: AbortSignal) => readCustomerDirectory(search, activity, offset, signal), [search, activity, offset])
  const { data, error, retry } = useReport(load, !pendingSearch)

  return <>
    <PageHeading title="Customers" description="View customer profiles and linked order history." />
    {data && <p className="notice report-environment" role="status">{reportDataset(data.environment)}</p>}
    <section className="workspace-tools">
      <div className="management-summary"><strong>{data?.total ?? '—'}</strong><span>customer records</span></div>
    </section>
    <section className="product-filter-bar panel" aria-label="Customer filters">
      <label className="product-search"><Icon name="search" size={16} />
        <input aria-label="Search customers" placeholder="Search customer or email…" maxLength={254} value={query}
          onChange={(event) => setQuery(event.target.value)} />
      </label>
      <label><span>Purchase activity</span><select value={activity} onChange={(event) => {
        setActivity(event.target.value as CustomerActivity); setOffset(0)
      }}>
        <option value="all">All customers</option><option value="has_orders">Has orders</option><option value="no_orders">No orders</option>
      </select></label>
    </section>
    {selected && <CustomerDetails key={selected} id={selected} close={() => { setSelected(undefined); opener.current?.focus() }} />}
    {error && <p role="alert">Could not load the customer directory. <button type="button" onClick={retry}>Retry</button></p>}
    {!data && !error && <p role="status">Loading customers…</p>}
    {data && <section className="panel data-panel">
      <DataTable label="Customers" columns={['Customer', 'Contact', 'Orders', 'Lifetime net collections', 'Actions']}
        empty={!data.customers.length ? 'No matching customers.' : undefined}>
        {data.customers.map((customer) => <tr key={customer.id}>
          <td><strong>{customer.display_name}</strong></td><td>{customer.email ?? '—'}</td><td>{customer.order_count}</td>
          <td>{money(customer.lifetime_net_centavos / 100)}</td>
          <td><button type="button" className="row-action" aria-label={'View ' + customer.display_name}
            onClick={(event) => { opener.current = event.currentTarget; setSelected(customer.id) }}>View</button></td>
        </tr>)}
      </DataTable>
      <PageButtons offset={offset} total={data.total} change={setOffset} label="Customer directory pages" />
    </section>}
  </>
}
