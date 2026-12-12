import { ArrowLeft, ArrowRight, Banknote, Check, CircleAlert, CreditCard, ShieldCheck, Store, Truck, Upload, WalletCards } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { previewRules } from '../../features/checkout/preview'
import { money } from '../../utils/money'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useStorefront } from '../StorefrontContext'
import Button from '../components/Button'
import OrderSummary from '../checkout/OrderSummary'

export default function PaymentPage() {
  usePageTitle('Payment preview')
  const navigate = useNavigate()
  const { subtotal, fulfillment, details, count } = useStorefront()
  const [proof, setProof] = useState(false)
  const [method, setMethod] = useState('GCash')
  const [reviewing, setReviewing] = useState(false)
  const [result, setResult] = useState<'idle' | 'failed' | 'cancelled'>('idle')
  const methods = [
    ['GCash', WalletCards, 'Simulated wallet payment'],
    ['Maya', CreditCard, 'Simulated wallet payment'],
    ['Bank transfer', Banknote, 'Upload proof for staff verification'],
    ...(fulfillment === 'delivery'
      ? ([
          [
            'Cash on Delivery',
            Truck,
            subtotal <= previewRules.codLimit ? 'Available for eligible areas' : 'Unavailable above ' + money(previewRules.codLimit),
          ],
        ] as const)
      : ([['Cash on Pickup', Store, 'Pay at your selected store branch']] as const)),
  ] as const
  function pay() {
    if (count > 0) navigate('/order-confirmation', { state: { method } })
  }
  return (
    <div className="payment-page content-section">
      <button className="back-link" onClick={() => navigate('/checkout')}>
        <ArrowLeft size={15} /> Back to details
      </button>
      <div className="checkout-title">
        <span className="kicker">Payment</span>
        <h1>{reviewing ? 'Review your order' : 'Choose how to pay'}</h1>
        <p>This is a demo. No real payment or financial transaction will occur.</p>
        <div className="steps">
          <span className="active">1 Details</span>
          <i className="done" />
          <span className="active">2 Payment</span>
          <i />
          <span>3 Done</span>
        </div>
      </div>
      <div className="payment-layout">
        <section className="form-card">
          {reviewing ? (
            <>
              <div className="review-summary">
                <div>
                  <span>Customer</span>
                  <b>{details.name || 'Haven Demo Fan'}</b>
                  <small>{details.phone || 'Fictional contact preview'}</small>
                </div>
                <div>
                  <span>{fulfillment === 'pickup' ? 'Pickup' : 'Delivery'}</span>
                  <b>{fulfillment === 'pickup' ? (details.branch || previewRules.pickupBranches[0]) : (details.courier || 'J&T Express')}</b>
                  <small>
                    {fulfillment === 'pickup'
                      ? (details.date || 'Preferred pickup: next available date')
                      : ([details.city, details.province].filter(Boolean).join(', ') || 'Fictional delivery address')}
                  </small>
                </div>
                <div>
                  <span>Payment</span>
                  <b>{method}</b>
                  <small>
                    {method.includes('Cash')
                      ? 'Sample cash payment on fulfillment.'
                      : 'This payment will be simulated only.'}
                  </small>
                </div>
              </div>
              <div className="final-check">
                <CircleAlert size={17} />
                <p>
                  Confirm that your contact, fulfillment, items, and payment details are correct
                  before placing the order.
                </p>
              </div>
              <Button className="full" onClick={pay} disabled={count < 1}>
                Preview order confirmation
              </Button>
              <Button variant="ghost" className="full" onClick={() => setReviewing(false)}>
                <ArrowLeft size={15} /> Edit payment method
              </Button>
            </>
          ) : (
            <>
              <div className="payment-warning">
                <ShieldCheck size={18} />
                <span>
                  <b>Simulation mode</b>
                  <small>Choose a result below to test success, failure, or cancellation.</small>
                </span>
              </div>
              <div className="payment-methods">
                {methods.map(([name, Icon, text]) => {
                  const disabled = name === 'Cash on Delivery' && subtotal > previewRules.codLimit
                  return (
                    <button
                      disabled={disabled}
                      className={method === name ? 'selected' : ''}
                      aria-pressed={method === name}
                      onClick={() => { setMethod(name); setResult('idle') }}
                      key={name}
                    >
                      <Icon />
                      <span>
                        <b>{name}</b>
                        <small>{text}</small>
                      </span>
                      <i>{method === name && <Check />}</i>
                    </button>
                  )
                })}
              </div>
              {method === 'Bank transfer' && (
                <div className="upload-box">
                  <Upload />
                  <b>Upload proof of payment</b>
                  <small>Sample attachment and staff verification interface.</small>
                  <Button variant="secondary" onClick={() => setProof(true)}>Choose demo file</Button>
                  {proof && <small role="status">sample-proof.pdf selected for preview. No file was read.</small>}
                </div>
              )}
              {result === 'failed' && (
                <div className="result-box fail">
                  <CircleAlert />
                  <span>
                    <b>Payment failed</b>
                    <small>No charge was made. Try again or select another method.</small>
                  </span>
                </div>
              )}
              {result === 'cancelled' && (
                <div className="result-box cancel">
                  <CircleAlert />
                  <span>
                    <b>Payment cancelled</b>
                    <small>Try the sample payment flow again.</small>
                  </span>
                </div>
              )}
              <Button className="full" onClick={() => setReviewing(true)}>
                Review order <ArrowRight size={16} />
              </Button>
              <div className="simulation-actions">
                <button onClick={() => setResult('failed')}>Simulate failure</button>
                <button onClick={() => setResult('cancelled')}>Simulate cancellation</button>
              </div>
            </>
          )}
        </section>
        <OrderSummary />
      </div>
    </div>
  )
}
