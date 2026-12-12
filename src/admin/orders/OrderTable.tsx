import { Link } from 'react-router'
import { money } from '../../utils/money'
import { displayDate, displayStatus, orderTotal } from '../metrics'
import type { Order } from '../model'
import { DataTable, Status } from '../components/Workspace'

export function orderMatches(order: Order, query: string) {
  return [order.id, order.customer, order.branch, displayStatus(order), ...order.lines.map((line) => line.name)]
    .join(' ').toLowerCase().includes(query.trim().toLowerCase())
}

export default function OrderTable({ orders, empty = 'No orders found.', params }: {
  orders: Order[]; empty?: string; params?: URLSearchParams
}) {
  return <DataTable label="Orders" columns={['Order', 'Customer', 'Item', 'Total', 'Status', 'Date', 'Actions']}
    empty={!orders.length ? empty : undefined}>
    {orders.map((order) => {
      const next = new URLSearchParams(params)
      next.set('order', order.id)
      return <tr key={order.id}>
        <td><strong>{order.id}</strong></td>
        <td>{order.customer}</td><td>{order.lines.map((line) => line.name).join(', ')}</td>
        <td><strong>{money(orderTotal(order))}</strong></td>
        <td><Status value={displayStatus(order)} /></td><td>{displayDate(order.date)}</td>
        <td><Link className="row-action" aria-label={'Open order ' + order.id} to={'/admin/orders?' + next}>Open</Link></td>
      </tr>
    })}
  </DataTable>
}
