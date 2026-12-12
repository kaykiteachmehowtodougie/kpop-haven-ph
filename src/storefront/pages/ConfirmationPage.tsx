import { ArrowRight, Check, Package, Truck } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import Button from '../components/Button'
import { previewRules } from '../../features/checkout/preview'

export default function ConfirmationPage() {
  usePageTitle('Order confirmation preview')
  const navigate = useNavigate()
  const { state } = useLocation()
  const method = typeof state?.method === 'string' ? state.method : undefined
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
            <b>KPH-2026-0418</b>
          </span>
          <span>
            <small>{method ? method + ' preview' : 'Payment preview'}</small>
            <b className="status pending">Pending</b>
          </span>
        </div>
        <div className="timeline-mini">
          <span className="active">
            <i>
              <Check />
            </i>
            <b>Placed</b>
            <small>Today, 2:14 PM</small>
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
            <b>Shipped</b>
            <small>Tracking to follow</small>
          </span>
        </div>
        <Button className="full" onClick={() => navigate('/track-order')}>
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
