import { ArrowLeft, Check, CreditCard } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '../../services/auth-context'
import { checkoutError, findCheckoutOrder, orderingUnavailable, readCheckoutOptions, reviewCheckout, submitCheckout,
  type CheckoutPayment, type CheckoutQuote, type OrderingAvailability } from '../../services/checkout'
import { configuredEnvironment } from '../../services/supabase'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useStorefront } from '../StorefrontContext'
import { readAttempt, recoverOrder, saveAttempt } from '../checkout/checkout-request'
import ConnectedCheckoutSummary from '../checkout/ConnectedCheckoutSummary'
import Button from '../components/Button'

const paymentLabels: Record<CheckoutPayment, string> = {
  gcash: 'GCash', maya: 'Maya', bank_transfer: 'Bank transfer', cod: 'Cash on Delivery', cash_pickup: 'Cash on Pickup',
}

export default function ConnectedPaymentPage() {
  usePageTitle('Review and place order')
  const navigate = useNavigate()
  const { session } = useAuth()
  const { selection, setSelection, bagRevision, bagBusy, orderPlaced, retryBag } = useStorefront()
  const identity = session?.user.id
  const [result, setResult] = useState<{ selection: typeof selection; data?: CheckoutQuote; error?: string;
    availability?: OrderingAvailability }>()
  const [retry, setRetry] = useState(0)
  const [requestError, setRequestError] = useState('')
  const [busy, setBusy] = useState(false)
  const attempt = useRef<ReturnType<typeof readAttempt>>(identity ? readAttempt(identity) : undefined)
  const active = useRef(false)
  const current = result?.selection === selection ? result : undefined
  const quote = current?.data
  const quoteError = current?.error
  const environment = current?.availability?.environment ?? configuredEnvironment ?? null
  const placementAllowed = current?.availability?.placement_allowed === true
  const testing = environment === 'development' || environment === 'staging'

  useEffect(() => {
    if (!identity) return
    let current = true
    void recoverOrder(identity).then((order) => {
      if (current && order) {
        saveAttempt(identity)
        navigate('/order-confirmation?order=' + order, { replace: true })
      }
    }).catch(() => {})
    return () => { current = false }
  }, [identity, navigate])

  useEffect(() => {
    if (!selection) return
    const controller = new AbortController()
    void readCheckoutOptions(controller.signal).then(async (availability) => {
      const data = availability.placement_allowed ? await reviewCheckout(selection, controller.signal) : undefined
      if (!controller.signal.aborted) setResult({ selection, data, availability })
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ selection, error: checkoutError(error, 'Could not review the order. Try again.') })
    })
    return () => controller.abort()
  }, [selection, retry])

  function finish(order: string, user: string) {
    saveAttempt(user)
    orderPlaced()
    setSelection(undefined)
    navigate('/order-confirmation?order=' + order, { replace: true })
  }

  async function place() {
    if (!identity || !selection || !quote || !placementAllowed || active.current || bagRevision !== selection.revision) return
    if (attempt.current?.review !== quote.key) attempt.current = { key: crypto.randomUUID(), review: quote.key }
    const request = attempt.current
    saveAttempt(identity, request)
    active.current = true
    setBusy(true)
    setRequestError('')
    try {
      const id = await submitCheckout(selection, quote.key, request.key)
      finish(id, identity)
    } catch (error) {
      let recovered: string | null = null
      try { recovered = await findCheckoutOrder(request.key) } catch { /* The same request can be retried safely. */ }
      if (recovered) finish(recovered, identity)
      else {
        const changed = Boolean(error && typeof error === 'object' && 'code' in error &&
          ['22023', '42501', '40001', 'P0001'].includes(String(error.code)))
        if (changed) {
          setResult(undefined)
          setRetry((n) => n + 1)
          retryBag()
        }
        setRequestError(checkoutError(error, 'Could not confirm the order. Retry to check the same request.'))
      }
    } finally {
      active.current = false
      setBusy(false)
    }
  }

  const currentBag = !bagBusy && bagRevision === selection?.revision
  return <div className="checkout-page content-section">
    <Button variant="ghost" disabled={busy} onClick={() => navigate('/checkout')}><ArrowLeft size={15} /> Back to checkout</Button>
    <div className="checkout-title">
      <span className="kicker">{environment === 'development' ? 'Development checkout' : environment === 'staging' ? 'Staging checkout' : 'Checkout'}</span>
      <h1>Review and place your order</h1>
      {testing && <p>Select a payment method for the fictional order. This checkout does not collect payments.</p>}
      <div className="steps"><span>1 Details</span><i /><span className="active">2 Payment</span><i /><span>3 Done</span></div>
    </div>
    <div className="checkout-layout">
      <section className="form-card">
        <div className="form-title"><span><CreditCard size={17} /></span><div><h2>Payment method</h2><p>Eligibility is checked against the current cart and destination.</p></div></div>
        {!selection && <p>Complete your delivery or pickup details first. <Link to="/checkout">Return to checkout</Link></p>}
        {selection && !current && <p role="status">Checking current prices and stock…</p>}
        {current?.availability && !placementAllowed && <p role="status">{orderingUnavailable(environment)}</p>}
        {selection && quoteError && <p className="error-box" role="alert">{quoteError} <Button variant="ghost" onClick={() => setRetry((n) => n + 1)}>Review again</Button></p>}
        {quote && selection && <>
          <div className="method-grid">
            {quote.payment_methods.map((method) => <button type="button" key={method} disabled={busy} aria-pressed={selection.payment === method}
              className={selection.payment === method ? 'selected' : ''} onClick={() => {
                setRequestError('')
                if (method !== selection.payment) setSelection({ ...selection, payment: method })
              }}>
              <span><b>{paymentLabels[method]}</b></span><i>{selection.payment === method && <Check />}</i>
            </button>)}
          </div>
          {!currentBag && <p role="status">Your bag changed. <Link to="/checkout">Review checkout details again</Link>.</p>}
          <Button className="full" disabled={busy || !placementAllowed || !currentBag} onClick={place}>
            {busy ? 'Placing order…' : requestError ? 'Retry order' : environment === 'development' ? 'Place development order'
              : environment === 'staging' ? 'Place staging order' : 'Place order'}
          </Button>
        </>}
        {requestError && <p className="error-box" role="alert">{requestError}</p>}
      </section>
      <ConnectedCheckoutSummary quote={quote} />
    </div>
  </div>
}
