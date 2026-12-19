import { ArrowRight, Check, Package, Truck } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import Button from '../components/Button'
import { previewRules } from '../../features/checkout/preview'
import { deliveryPreview } from '../../features/delivery/service'
import { modeLabel } from '../../features/delivery/model'
import { money } from '../../utils/money'
import { useCustomerPreview } from '../../features/checkout/customer-preview'
import { ownedPreviewOrder } from '../../features/checkout/preview-orders'

export default function ConfirmationPage() {
  usePageTitle('Order confirmation preview')
  const navigate = useNavigate()
  const { state } = useLocation()
  const customer = useCustomerPreview()
  const entry = ownedPreviewOrder(customer?.id, state?.reference)
  const shipment = deliveryPreview.getShipments().find(record => record.reference === entry?.shipmentReference)
  if (!entry) {
    return (
      <div className="confirmation-page">
        <div className="confirmation-card">
          <h1>No order preview to confirm</h1>
          <p>Complete the fictional checkout to see a confirmation for this visit.</p>
          <Button className="full" onClick={() => navigate('/checkout')}>Go to checkout preview</Button>
          <Button variant="ghost" onClick={() => navigate('/shop')}>Continue shopping</Button>
        </div>
      </div>
    )
  }
  const { order } = entry
  return (
    <div className="confirmation-page">
      <div className="confirmation-card">
        <span className="success-icon">
          <Check />
        </span>
        <span className="kicker">Order confirmation preview</span>
        <h1>Your haul is officially ours to pack.</h1>
        <p>
          This is a sample confirmation. No order, payment, or email was sent.
        </p>
        <div className="order-reference">
          <span>
            <small>Order reference</small>
            <b className="delivery-reference">{order.id}</b>
          </span>
          <span>
            <small>{order.method} preview</small>
            <b className="status pending">Pending</b>
          </span>
        </div>
        {order.branch && <p>Pickup at {order.branch} Branch</p>}
        {shipment && <p>{shipment.quote.courier.name} · {modeLabel(shipment.quote.courier.mode)}<br />
          {shipment.quote.destination.city}, {shipment.quote.destination.province} · Shipping {money(shipment.quote.shipping / 100)}
          {' · Rate version '}{shipment.quote.version}</p>}
        <div className="timeline-mini">
          <span className="active">
            <i>
              <Check />
            </i>
            <b>Placed</b>
            <small>{shipment ? shipment.placedOn + ' Manila' : 'Fictional pickup order'}</small>
          </span>
          <em />
          <span>
            <i>
              <Package />
            </i>
            <b>Processing</b>
            <small>Within {previewRules.pickupEstimate}</small>
          </span>
          <em />
          <span>
            <i>
              <Truck />
            </i>
            <b>{order.branch ? 'Ready for pickup' : 'Shipped'}</b>
            <small>{order.branch ? order.branch + ' Branch' : 'Tracking to follow'}</small>
          </span>
        </div>
        <Button className="full" onClick={() => navigate('/track-order?ref=' + encodeURIComponent(order.id))}>
          Track this order <ArrowRight size={16} />
        </Button>
        <Button variant="ghost" onClick={() => navigate('/shop')}>
          Continue shopping
        </Button>
        <small className="policy-note">
          The reference displays a {previewRules.unpaidHours}-hour unpaid window. Final policy is pending.
        </small>
      </div>
    </div>
  )
}
