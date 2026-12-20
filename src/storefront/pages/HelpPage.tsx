import { Check, ChevronRight } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'

export default function HelpPage() {
  usePageTitle('Help center')
  const [params, setParams] = useSearchParams()
  const topic = params.get('topic') === 'returns' ? 'Returns & refunds' : 'Shipping & pickup'
  const content: Record<string, { title: string; points: string[] }> = {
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
        <p>Find shipping, pickup and order help.</p>
      </div>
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
          <Link to="/track-order">Track an order</Link>
          <p><small>Street suggestions use map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.</small></p>
        </section>
      </div>
    </div>
  )
}
