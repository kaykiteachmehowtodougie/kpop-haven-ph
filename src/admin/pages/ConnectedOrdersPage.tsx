import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { orderDate, orderStatus } from '../../features/orders/orderRules'
import { readOrderDetail, readOrderList, type Fulfillment, type OrderDetail, type OrderSummary } from '../../services/orders'
import { money } from '../../utils/money'
import { DataTable, PageHeading, PanelHead, Status } from '../components/Workspace'
import { useAdmin } from '../context'
import ConnectedOrderDetails from '../orders/ConnectedOrderDetails'
import ConnectedWalkInForm from '../orders/ConnectedWalkInForm'

const filters: { label: string; state?: Fulfillment }[] = [
  { label: 'All' }, { label: 'Pending', state: 'placed' }, { label: 'Pickup', state: 'ready_for_pickup' }, { label: 'Cancelled', state: 'cancelled' },
]

export function ConnectedOrdersTable({ orders, params, empty }: { orders: OrderSummary[]; params?: URLSearchParams; empty?: string }) {
  return <DataTable label="Orders" columns={['Order', 'Customer', 'Item', 'Total', 'Status', 'Date', 'Actions']}
    empty={!orders.length ? empty ?? 'No orders found.' : undefined}>
    {orders.map((item) => {
      const next = new URLSearchParams(params)
      next.set('order', item.id)
      return <tr key={item.id}>
        <td><strong>{item.reference}</strong><br />{item.branch}</td>
        <td>{item.customer ?? 'Walk-in customer'}</td><td>{item.items}</td><td>{money(item.total_centavos / 100)}</td>
        <td><Status value={orderStatus(item.fulfillment)} /><br />{orderStatus(item.payment)}</td>
        <td>{orderDate(item.placed_at)}</td>
        <td><Link className="row-action" to={'/admin/orders?' + next} aria-label={'Open order ' + item.reference}>Open</Link></td>
      </tr>
    })}
  </DataTable>
}

export default function ConnectedOrdersPage() {
  const { role, availableBranches, catalog } = useAdmin()
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState<Fulfillment>()
  const [branch, setBranch] = useState('')
  const [cursor, setCursor] = useState<OrderSummary>()
  const [adding, setAdding] = useState(false)
  const [revision, setRevision] = useState(0)
  const [list, setList] = useState<{ records: OrderSummary[]; error?: boolean }>()
  const [detail, setDetail] = useState<{ key: string; order?: OrderDetail | null; error?: boolean }>()
  const id = params.get('order') ?? ''
  const query = params.get('q') ?? ''
  useEffect(() => {
    const controller = new AbortController()
    void readOrderList({ workspace: true, before: cursor, query, branch: branch || undefined, state: filter }, controller.signal)
      .then((records) => { if (!controller.signal.aborted) setList({ records }) })
      .catch(() => { if (!controller.signal.aborted) setList({ records: [], error: true }) })
    return () => controller.abort()
  }, [branch, cursor, filter, query, revision])
  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    void readOrderDetail(id, true, controller.signal).then((order) => {
      if (!controller.signal.aborted) setDetail({ key: id, order })
    }).catch(() => { if (!controller.signal.aborted) setDetail({ key: id, error: true }) })
    return () => controller.abort()
  }, [id, revision])
  const current = detail?.key === id ? detail : undefined
  const refresh = () => setRevision((value) => value + 1)
  const close = () => {
    const next = new URLSearchParams(params)
    next.delete('order')
    setParams(next)
  }

  return <>
    <PageHeading title="Orders" description="Manage customer orders, payments and fulfillment." />
    <section className="workspace-tools">
      <div className="management-summary"><label>Branch <select value={branch} onChange={(event) => {
        setList(undefined); setCursor(undefined); setBranch(event.target.value)
      }}>
        <option value="">All assigned branches</option>
        {availableBranches.map((name) => catalog?.branchIds[name] && <option key={name} value={catalog.branchIds[name]}>{name}</option>)}
      </select></label></div>
      <button className="primary" type="button" disabled={!catalog} onClick={() => setAdding(!adding)}>{adding ? 'Close form' : '+ New order'}</button>
    </section>
    {adding && <ConnectedWalkInForm close={() => setAdding(false)} saved={(newId) => {
      const next = new URLSearchParams(params)
      next.set('order', newId)
      setParams(next)
      setAdding(false)
      refresh()
    }} />}
    {id && !current && <p role="status">Loading order…</p>}
    {current?.error && <p role="alert">Could not load the order. <button type="button" onClick={refresh}>Retry</button></p>}
    {current?.order === null && <p role="status">Order unavailable. <button type="button" onClick={close}>Clear selection</button></p>}
    {current?.order && <ConnectedOrderDetails key={id} order={current.order} admin={role === 'admin'} refresh={refresh} close={close} />}
    <section className="panel orders-panel full-orders">
      <PanelHead title="Orders" description="Review payment and fulfillment status">
        <div className="segmented" aria-label="Order status filter">
          {filters.map(({ label, state }) => <button type="button" key={label} aria-pressed={filter === state}
            className={filter === state ? 'selected' : ''} onClick={() => {
              if (filter === state) return
              setList(undefined); setCursor(undefined); setFilter(state)
            }}>{label}</button>)}
        </div>
      </PanelHead>
      <form className="workspace-tools" role="search" onSubmit={(event) => {
        event.preventDefault()
        const value = String(new FormData(event.currentTarget).get('query') ?? '').trim()
        if (value === query) return
        const next = new URLSearchParams(params)
        if (value) next.set('q', value)
        else next.delete('q')
        setCursor(undefined)
        setList(undefined)
        setParams(next)
      }}>
        <label>Search orders <input key={query} name="query" defaultValue={query} placeholder="Reference, customer or item" /></label>
        <button type="submit" className="row-action">Search</button>
      </form>
      {!list && <p role="status">Loading orders…</p>}
      {list?.error && <p role="alert">Could not load the order list. <button type="button" onClick={refresh}>Retry</button></p>}
      {list && !list.error && <ConnectedOrdersTable orders={list.records} params={params} />}
      {cursor && <button type="button" className="row-action" onClick={() => { setList(undefined); setCursor(undefined) }}>Latest orders</button>}
      {list?.records.length === 30 && <button type="button" className="row-action" onClick={() => {
        setCursor(list.records.at(-1)); setList(undefined)
      }}>Older orders</button>}
    </section>
  </>
}
