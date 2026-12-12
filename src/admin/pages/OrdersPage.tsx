import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAdmin } from '../context'
import { displayStatus } from '../metrics'
import { Notice, PageHeading, PanelHead } from '../components/Workspace'
import NewOrderForm from '../orders/NewOrderForm'
import OrderDetails from '../orders/OrderDetails'
import OrderTable, { orderMatches } from '../orders/OrderTable'

const filters = ['All', 'Pending', 'Pickup', 'Cancelled'] as const

export default function OrdersPage() {
  const { orders, setOrders } = useAdmin()
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState<(typeof filters)[number]>('All')
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState('')
  const selectedId = params.get('order')
  const selected = orders.find(({ id }) => id === selectedId)
  const visible = orders.filter((order) => orderMatches(order, params.get('q') ?? '') &&
    (filter === 'All' || displayStatus(order) === (filter === 'Pickup' ? 'Ready for Pickup' : filter)))
  const close = () => {
    const next = new URLSearchParams(params)
    next.delete('order')
    setParams(next)
  }
  return <>
    <PageHeading title="Orders" description="Review and process sample orders." />
    <section className="workspace-tools"><div className="management-summary"><span>Record a sample branch sale</span></div>
      <button className="primary" type="button" onClick={() => setAdding(!adding)}>{adding ? 'Close form' : '+ New order'}</button>
    </section>
    <Notice text={notice} dismiss={() => setNotice('')} />
    {adding && <NewOrderForm close={() => setAdding(false)} saved={(order) => {
      setOrders((items) => [order, ...items]); setAdding(false); setNotice('Sample order ' + order.id + ' saved.')
    }} />}
    {selected && <OrderDetails key={selected.id} order={selected} close={close} saved={setNotice} />}
    {selectedId && !selected && <Notice text="This sample order was not found." dismiss={close} />}
    <section className="panel orders-panel full-orders">
      <PanelHead title={filter === 'All' ? 'All orders' : filter + ' orders'} description="Review payment and fulfillment status">
        <div className="segmented" aria-label="Order status filter">
          {filters.map((value) => <button type="button" key={value} aria-pressed={filter === value}
            className={filter === value ? 'selected' : ''} onClick={() => setFilter(value)}>{value}</button>)}
        </div>
      </PanelHead>
      <OrderTable orders={visible} params={params} />
    </section>
  </>
}
