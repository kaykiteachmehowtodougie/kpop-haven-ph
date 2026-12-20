import type { OrderDetail } from '../../services/orders'
import { money } from '../../utils/money'
import { orderDate, orderStatus, paymentLabel } from './orderRules'

export default function OrderContents({ order }: { order: OrderDetail }) {
  const address = ['street', 'city', 'province', 'postal_code', 'postalCode'].map((key) => order.destination[key]).filter(Boolean).join(', ')
  return <div className="order-contents">
    <div className="order-facts">
    <p>{order.method === 'pickup' ? 'Pickup at ' : 'Assigned branch: '}{order.branch} · {orderDate(order.placed_at)}</p>
    {address && <p>{address}</p>}
    <p>Payment: {paymentLabel(order.payment_method)} · {orderStatus(order.payment)}</p>
    {order.shipment && <p>Courier: {order.shipment.courier}{order.shipment.tracking_reference && <> · Tracking: {order.shipment.tracking_reference}</>}</p>}
    </div>
    <ul className="order-lines">{order.lines.map((line) => <li key={line.variant_id}>
      <span><strong>{line.name}</strong><small>{line.variant} · {line.sku}</small></span>
      <b>{line.quantity} × {money(line.unit_centavos / 100)}</b>
    </li>)}</ul>
    <dl className="order-totals">
      <dt>Subtotal</dt><dd>{money(order.subtotal_centavos / 100)}</dd>
      <dt>Discount</dt><dd>{money(order.discount_centavos / 100)}</dd>
      <dt>Delivery fee</dt><dd>{money(order.shipping_centavos / 100)}</dd>
      <dt><strong>Total</strong></dt><dd><strong>{money(order.total_centavos / 100)}</strong></dd>
    </dl>
    <h3>Status history</h3>
    <ol className="order-timeline">{order.timeline.map((event) => <li key={event.id}>
      {event.fulfillment ? orderStatus(event.fulfillment) : 'Payment · ' + orderStatus(event.payment ?? '')} · {orderDate(event.at)}
      {event.reason && <> · {event.reason}</>}{event.actor && <small> (Actor {event.actor})</small>}
    </li>)}</ol>
  </div>
}
