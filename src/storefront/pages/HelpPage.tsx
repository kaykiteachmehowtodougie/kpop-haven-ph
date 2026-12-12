import { Check, ChevronRight } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { money } from '../../utils/money'
import { usePageTitle } from '../../hooks/usePageTitle'
import { previewRules } from '../../features/checkout/preview'

export default function HelpPage() {
  usePageTitle('Help center')
  const [params, setParams] = useSearchParams()
  const topic = params.get('topic') === 'returns' ? 'Returns & refunds' : 'Shipping & pickup'
  const content: Record<string, { title: string; points: string[] }> = {
    'Shipping & pickup': {
      title: 'Shipping & store pickup',
      points: [
        'J&T Express and LBC delivery is shown as ' + previewRules.deliveryEstimate + ' after processing in this preview.',
        'The reference offers free shipping from ' + money(previewRules.freeShippingFrom) + '; regional and weight-based pricing are pending.',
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
  }
  const active = content[topic] || content['Shipping & pickup']
  return (
    <div className="help-page content-section">
      <div className="shop-heading">
        <span className="kicker">Customer help</span>
        <h1>How can we help?</h1>
        <p>Preview of the original shipping and returns guidance. Final policies await approval.</p>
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
        </section>
      </div>
    </div>
  )
}
