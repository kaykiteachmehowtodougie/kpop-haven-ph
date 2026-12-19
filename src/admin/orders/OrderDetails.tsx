import { useState, type FormEvent } from 'react'
import { money } from '../../utils/money'
import { useAdmin } from '../context'
import { displayDate, lineTotal, orderTotal } from '../metrics'
import { fulfillmentStatuses, paymentStatuses, type Order } from '../model'
import { Confirm, DataTable, PanelHead, Status } from '../components/Workspace'

export default function OrderDetails({ order, close, saved }: { order: Order; close: () => void; saved: (message: string) => void }) {
  const { role, customers, setOrders } = useAdmin()
  const [confirm, setConfirm] = useState(false)
  const customer = customers.find(({ id }) => id === order.customerId)
  function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const status = data.get('status') as Order['status']
    const payment = role === 'admin' ? data.get('payment') as Order['payment'] : order.payment
    setOrders((items) => items.map((item) => item.id === order.id ? { ...item, status, payment } : item))
    saved('Sample statuses updated. Inventory and payment records are unaffected.')
  }
  function cancel() {
    setOrders((items) => items.map((item) => item.id === order.id ? { ...item, status: 'Cancelled' } : item))
    setConfirm(false)
    saved('Sample order cancelled. Stock quantities are unchanged.')
  }
  return <section className="panel orders-panel" aria-label="Order details">
    <PanelHead title={'Order ' + order.id} description={order.customer + ' · ' + displayDate(order.date) + ' · ' + (order.branch ?? 'Unassigned')}>
      <button type="button" onClick={close}>Close details</button>
    </PanelHead>
    <div className="order-meta">
      {customer && <span>Contact <b>{customer.email}</b></span>}
      <span>Payment <Status value={order.payment} /> · {order.method}</span>
      <span>Fulfillment <Status value={order.status} /> · {order.fulfillment}</span>
    </div>
    <DataTable label="Order items" columns={['Item', 'Variant', 'Qty', 'Price', 'Subtotal']}>
      {order.lines.map((line) => <tr key={line.productId + ':' + line.variantId}>
        <td><strong>{line.name}</strong></td><td>{line.variant}</td><td>{line.quantity}</td>
        <td>{money(line.price)}</td><td>{money(lineTotal(line))}</td>
      </tr>)}
    </DataTable>
    <div className="workspace-tools">
      <strong>Total: {money(orderTotal(order))}</strong>
      {order.status === 'Cancelled' ? <Status value="Cancelled" /> : <form className="heading-actions" onSubmit={update}>
        <select name="status" aria-label="Fulfillment status" defaultValue={order.status}>
          {fulfillmentStatuses.slice(0, -1).map((value) => <option key={value}>{value}</option>)}
        </select>
        <select name="payment" aria-label="Payment status" defaultValue={order.payment} disabled={role === 'staff'}>
          {paymentStatuses.map((value) => <option key={value}>{value}</option>)}
        </select>
        <button className="primary" type="submit">Update status</button>
        {role === 'admin' && <button className="danger-action" type="button" onClick={() => setConfirm(true)}>Cancel order</button>}
      </form>}
    </div>
    {confirm && <Confirm title="Cancel sample order?" message="This changes the local fulfillment preview. No stock or payment changes will occur."
      close={() => setConfirm(false)} accept={cancel} />}
  </section>
}
