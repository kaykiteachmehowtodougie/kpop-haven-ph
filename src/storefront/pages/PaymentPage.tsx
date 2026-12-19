import { ArrowLeft, ArrowRight, Banknote, Check, CircleAlert, CreditCard, ShieldCheck, Store, Truck, Upload, WalletCards } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { previewRules } from '../../features/checkout/preview'
import { modeLabel } from '../../features/delivery/model'
import { manilaDeliveryDay, quoteDelivery } from '../../features/delivery/pricing'
import { activeDeliveryVersion, deliveryPreview, deliveryReviewKey, type ReviewedDelivery } from '../../features/delivery/service'
import { money } from '../../utils/money'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useStorefront } from '../StorefrontContext'
import Button from '../components/Button'
import OrderSummary from '../checkout/OrderSummary'
import { previewDeliveryInput } from '../checkout/delivery-preview'
import { getCustomerPreview, useCustomerPreview } from '../../features/checkout/customer-preview'
import { pickupBranch, pickupReviewKey, pickupStockIssue, readPreviewStock, recordPreviewOrder, subscribePreviewOrders } from '../../features/checkout/preview-orders'
import { manilaToday } from '../../admin/metrics'

export default function PaymentPage() {
  usePageTitle('Payment preview')
  const navigate = useNavigate()
  const { subtotal, fulfillment, details, count, items, voucherState } = useStorefront()
  const { state } = useLocation()
  const review = state?.deliveryReview as ReviewedDelivery | undefined
  const pickup = state?.pickupReview as ReviewedDelivery | undefined
  const customer = useCustomerPreview()
  const stock = useSyncExternalStore(subscribePreviewOrders, readPreviewStock)
  const branch = pickupBranch(details.branch)
  const versions = useSyncExternalStore(deliveryPreview.subscribe, deliveryPreview.getVersions)
  const isDelivery = fulfillment === 'delivery'
  const { input, bagKey } = previewDeliveryInput(details, details.courier, items, subtotal, voucherState)
  const quote = isDelivery ? quoteDelivery(activeDeliveryVersion(versions, manilaDeliveryDay()), input) : undefined
  const current = customer?.verified && state?.owner === customer.id && (isDelivery
    ? quote && review?.key === deliveryReviewKey(quote, bagKey)
    : branch && pickup?.key === pickupReviewKey(branch, items) && !pickupStockIssue(branch, items, stock))
  const [proof, setProof] = useState(false)
  const [method, setMethod] = useState('GCash')
  const [reviewing, setReviewing] = useState(false)
  const [result, setResult] = useState<'idle' | 'failed' | 'cancelled'>('idle')
  const [deliveryError, setDeliveryError] = useState('')
  const codEligible = current && quote?.codEligible
  const canContinue = count > 0 && current && (method !== 'Cash on Delivery' || codEligible)
  const methods = [
    ['GCash', WalletCards, 'Simulated wallet payment'],
    ['Maya', CreditCard, 'Simulated wallet payment'],
    ['Bank transfer', Banknote, 'Upload proof for staff verification'],
    ...(fulfillment === 'delivery'
      ? ([
          [
            'Cash on Delivery',
            Truck,
            subtotal > previewRules.codLimit ? 'Unavailable above ' + money(previewRules.codLimit) + ' before discounts'
              : codEligible ? 'Available for this location and delivery service' : 'Unavailable for this location or delivery service',
          ],
        ] as const)
      : ([['Cash on Pickup', Store, 'Pay at your selected store branch']] as const)),
  ] as const
  function pay() {
    const owner = getCustomerPreview()
    if (!canContinue || !owner?.verified || owner.id !== state?.owner) return
    try {
      if (!isDelivery && (!branch || pickupStockIssue(branch, items))) throw new Error('Stock changed at the selected pickup branch. Return to checkout.')
      const shipmentReference = isDelivery && review
        ? deliveryPreview.place(review, input, bagKey, method === 'Cash on Delivery').reference : undefined
      const id = shipmentReference ?? 'KPH-PICKUP-' + pickup!.id.toUpperCase()
      recordPreviewOrder({ owner: owner.id, shipmentReference, order: {
        id, date: manilaToday(), customerId: null, customer: details.name || owner.name,
        branch: isDelivery ? null : branch ?? null, fulfillment: isDelivery ? 'Delivery' : 'Pickup',
        status: 'Pending', payment: 'Pending', method,
        lines: items.map(({ product, variant, quantity, price }) => ({
          productId: product.id, variantId: variant.id, name: product.name, artist: product.artist, variant: variant.label, quantity, price,
        })),
      } })
      navigate('/order-confirmation', { state: { reference: id } })
    } catch (error) {
      setDeliveryError(error instanceof Error ? error.message : 'Delivery could not be recorded.')
    }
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
          {!current && <p role="alert">{isDelivery ? 'Return to checkout to confirm the current delivery location, service and price.'
            : 'Return to checkout to confirm the pickup branch and check its stock.'}</p>}
          {deliveryError && <p role="alert">{deliveryError}</p>}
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
                  <b>{fulfillment === 'pickup' ? (branch ? branch + ' Branch' : 'Pickup branch required') : quote?.courier.name || 'Delivery service required'}</b>
                  <small>
                    {fulfillment === 'pickup'
                      ? (details.date || 'Preferred pickup: next available date')
                      : quote && `${modeLabel(quote.courier.mode)} · ${quote.destination.city}, ${quote.destination.province}`}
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
              <Button className="full" onClick={pay} disabled={!canContinue}>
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
                  const disabled = name === 'Cash on Delivery' && !codEligible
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
              <Button className="full" onClick={() => setReviewing(true)} disabled={!canContinue}>
                Review order <ArrowRight size={16} />
              </Button>
              <div className="simulation-actions">
                <button onClick={() => setResult('failed')}>Simulate failure</button>
                <button onClick={() => setResult('cancelled')}>Simulate cancellation</button>
              </div>
            </>
          )}
        </section>
        <OrderSummary delivery={quote} />
      </div>
    </div>
  )
}
