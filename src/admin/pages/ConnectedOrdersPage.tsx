import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { orderDate, orderStatus } from '../../features/orders/orderRules'
import { readOrderDetail, readOrderList, type Fulfillment, type OrderDetail, type OrderSummary } from '../../services/orders'
import { money } from '../../utils/money'
import { DataTable, PageHeading, PanelHead, Status } from '../components/Workspace'
import { useAdmin } from '../context'
import ConnectedOrderDetails from '../orders/ConnectedOrderDetails'
import ConnectedWalkInForm from '../orders/ConnectedWalkInForm'
import { useReport } from '../reports/report-api'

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
        <td>{item.customer ?? '—'}</td><td>{item.items ?? '—'}</td><td>{money(item.total_centavos / 100)}</td>
        <td><Status value={orderStatus(item.fulfillment)} /><br />Payment: {orderStatus(item.payment)}</td>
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
  const [page, setPage] = useState<{ selection: string; cursor: OrderSummary }>()
  const [adding, setAdding] = useState(false)
  const [revision, setRevision] = useState(0)
  const [detail, setDetail] = useState<{ key: string; revision: number; order?: OrderDetail | null; error?: boolean }>()
  const [savedOrder, setSavedOrder] = useState('')
  const id = params.get('order') ?? ''
  const query = params.get('q') ?? ''
  const branch = params.get('branch') ?? ''
  const validScope = !branch || availableBranches.some((name) => catalog?.branchIds[name] === branch)
  const selection = JSON.stringify([branch, filter, query])
  const cursor = page?.selection === selection ? page.cursor : undefined
  const loadOrders = useCallback((signal: AbortSignal) => readOrderList({ workspace: true, before: cursor, query,
    branch: branch || undefined, state: filter }, signal), [cursor, query, branch, filter])
  const list = useReport(loadOrders, validScope)
  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    void readOrderDetail(id, true, controller.signal).then((order) => {
      if (!controller.signal.aborted) setDetail({ key: id, revision, order })
    }).catch(() => { if (!controller.signal.aborted) setDetail({ key: id, revision, error: true }) })
    return () => controller.abort()
  }, [id, revision])
  const current = detail?.key === id ? detail : undefined
  const updating = !!id && current?.revision !== revision
  const refresh = () => { setRevision((value) => value + 1); list.retry() }
  const close = () => {
    const next = new URLSearchParams(params)
    next.delete('order')
    setParams(next)
    setSavedOrder('')
  }

  return <>
    <PageHeading title="Orders" description="Manage customer orders, payments and fulfillment." />
    <section className="workspace-tools">
      <div className="management-summary"><label>Branch <select value={branch} onChange={(event) => {
        const next = new URLSearchParams(params)
        if (event.target.value) next.set('branch', event.target.value)
        else next.delete('branch')
        setPage(undefined)
        setParams(next)
      }}>
        <option value="">All assigned branches</option>
        {!validScope && <option value={branch}>Branch unavailable</option>}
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
    {updating && !current?.order && <p role="status">Loading order…</p>}
    {!updating && current?.error && <p role="alert">{savedOrder === id ? 'Order action saved, but the latest details could not be loaded.' : 'Could not load the order.'}{' '}
      <button type="button" className="row-action" onClick={() => setRevision((value) => value + 1)}>Retry order</button></p>}
    {!updating && current?.order === null && <p role="status">Order unavailable. <button type="button" onClick={close}>Clear selection</button></p>}
    {current?.order && <ConnectedOrderDetails key={id} order={current.order} admin={role === 'admin'} refreshing={updating}
      actionSaved={savedOrder === id} clearActionNotice={() => setSavedOrder('')}
      refresh={() => { setSavedOrder(id); refresh() }} close={close} />}
    <section className="panel orders-panel full-orders">
      <PanelHead title="Orders" description="Review payment and fulfillment status">
        <div className="segmented" role="group" aria-label="Fulfillment status filter">
          {filters.map(({ label, state }) => <button type="button" key={label} aria-pressed={filter === state}
            className={filter === state ? 'selected' : ''} onClick={() => {
              if (filter === state) return
              setPage(undefined); setFilter(state)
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
        setPage(undefined)
        setParams(next)
      }}>
        <label>Search orders <input key={query} name="query" defaultValue={query} placeholder="Reference, customer or item" /></label>
        <button type="submit" className="row-action">Search</button>
      </form>
      {!validScope ? <p role="status">{catalog ? 'Select an available branch to load orders.' : 'The selected branch could not be verified.'}</p>
        : list.error ? <p role="alert">Could not load the order list. <button className="row-action" type="button" onClick={list.retry}>Retry orders</button></p>
        : !list.data && <p role="status">Loading orders…</p>}
      {list.data && <ConnectedOrdersTable orders={list.data} params={params} />}
      {cursor && <button type="button" className="row-action" onClick={() => setPage(undefined)}>Latest orders</button>}
      {list.data?.length === 30 && <button type="button" className="row-action" onClick={() => {
        const last = list.data?.at(-1)
        if (last) setPage({ selection, cursor: last })
      }}>Older orders</button>}
    </section>
  </>
}
