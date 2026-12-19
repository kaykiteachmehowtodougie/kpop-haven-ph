import { Check, ChevronRight } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { money } from '../../utils/money'
import { usePageTitle } from '../../hooks/usePageTitle'
import { previewRules } from '../../features/checkout/preview'
import { appMode } from '../../services/supabase'
import '../../features/support/support.css'

export default function HelpPage() {
  usePageTitle('Help center')
  const [params, setParams] = useSearchParams()
  const topic = params.get('topic') === 'returns' ? 'Returns & refunds' : 'Shipping & pickup'
  const demo = appMode === 'demo'
  const content: Record<string, { title: string; points: string[] }> = demo ? {
    'Shipping & pickup': {
      title: 'Shipping & store pickup',
      points: [
        'Checkout shows sample courier and in-house services, rates and Cash on Delivery eligibility for your location.',
        'Standard shipping is free from ' + money(previewRules.freeShippingFrom) + ' after discounts. Heavy and oversized surcharges remain payable.',
        'Sample pickup is ready in ' + previewRules.pickupEstimate + ' and held for ' + previewRules.pickupHoldDays + ' days. Bring your order number and a valid ID.',
      ],
    },
    'Returns & refunds': {
      title: 'Returns, refunds & cancellation',
      points: [
        'Orders may be cancelled before they are shipped.',
        'The reference requests an unboxing video within ' + previewRules.claimDays + ' days for damaged or incorrect items.',
        'Pre-orders are non-refundable once placed.',
      ],
    },
  } : {
    'Shipping & pickup': {
      title: 'Shipping & store pickup',
      points: [
        'Store pickup locations, hours and delivery estimates are unavailable here.',
        'For an existing order, sign in to check its fulfillment status and any shipment or pickup updates.',
      ],
    },
    'Returns & refunds': {
      title: 'Returns, refunds & cancellation',
      points: [
        'Full returns, refund and cancellation terms are currently unavailable here.',
        'Open your order to check whether you can cancel it, request a return or view a refund update.',
      ],
    },
  }
  const active = content[topic]
  return (
    <div className="help-page content-section">
      <div className="shop-heading">
        <span className="kicker">Customer help</span>
        <h1>How can we help?</h1>
        <p>{demo ? 'Preview of the original shipping and returns guidance. Final policies await approval.'
          : 'Find shipping, pickup and order help.'}</p>
      </div>
      {demo && <section className="support-card support-entry" aria-labelledby="help-support-title">
        <h2 id="help-support-title">Contact support</h2>
        <p>Try ticketing with fictional details. No messages are sent from this preview.</p>
        <div className="support-actions">
          <Link className="btn btn-primary" to="/account/support">Verified customer preview</Link>
          <Link className="btn btn-secondary" to="/help/inquiry">Guest inquiry</Link>
        </div>
      </section>}
      <div className="help-layout">
        <aside>
          {Object.keys(content).map((item) => (
            <button
              className={topic === item ? 'active' : ''}
              aria-pressed={topic === item}
              onClick={() => setParams(item === 'Returns & refunds' ? { topic: 'returns' } : {})}
              key={item}
            >
              {item}
              <ChevronRight size={15} />
            </button>
          ))}
        </aside>
        <section>
          <h2>{active.title}</h2>
          {active.points.map((point) => (
            <div key={point}>
              <Check size={16} />
              <p>{point}</p>
            </div>
          ))}
          {!demo && <Link to="/track-order">Track an order</Link>}
        </section>
      </div>
    </div>
  )
}
