import { ArrowLeft, Check, CreditCard } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '../../services/auth-context'
import { checkoutError, findCheckoutOrder, orderingUnavailable, readCheckoutOptions, reviewCheckout, submitCheckout,
  type CheckoutPayment, type CheckoutSelection, type CheckoutQuote, type OrderingAvailability } from '../../services/checkout'
import { usePageTitle } from '../../hooks/usePageTitle'
import { money } from '../../utils/money'
import { useStorefront } from '../StorefrontContext'
import Skeleton from '../../admin/components/Skeleton'
import { readAttempt, recoverOrder, saveAttempt } from '../checkout/checkout-request'
import MockPaymentDialog from '../checkout/MockPaymentDialog'
import ConnectedCheckoutSummary from '../checkout/ConnectedCheckoutSummary'
import Button from '../components/Button'

const paymentHints: Record<CheckoutPayment, string> = {
  gcash: 'Scan a QR code and enter your reference number', maya: 'Scan a QR code and enter your reference number',
  bank_transfer: 'Enter your card details',
  cod: 'Pay in cash when your order arrives', cash_pickup: 'Pay in cash when you collect your order',
}
const codLimitCentavos = 300_000
const onHand: CheckoutPayment[] = ['cod', 'cash_pickup']

const paymentLabels: Record<CheckoutPayment, string> = {
  gcash: 'GCash', maya: 'Maya', bank_transfer: 'Debit or credit card', cod: 'Pay on delivery', cash_pickup: 'Cash on Pickup',
}

type Quotes = Partial<Record<CheckoutPayment, CheckoutQuote>>

export default function ConnectedPaymentPage() {
  usePageTitle('Review and place order')
  const navigate = useNavigate()
  const { session } = useAuth()
  const { selection, setSelection, bagRevision, bagBusy, orderPlaced, retryBag } = useStorefront()
  const identity = session?.user.id
  const [result, setResult] = useState<{ details: string; revision: number; quotes: Quotes; error?: string;
    availability?: OrderingAvailability }>()
  const [retry, setRetry] = useState(0)
  const [requestError, setRequestError] = useState('')
  const [busy, setBusy] = useState(false)
  const [paying, setPaying] = useState(false)
  const attempt = useRef<ReturnType<typeof readAttempt>>(identity ? readAttempt(identity) : undefined)
  const active = useRef(false)
  // Everything but the payment method. Every method's total is loaded at once, so switching is instant.
  const details = selection && JSON.stringify({ ...selection, payment: undefined })
  const current = selection && result?.revision === selection.revision ? result : undefined
  const matches = Boolean(current && current.details === details)
  const checked = matches && selection ? current?.quotes[selection.payment] : undefined
  const quote = checked ?? (current && Object.values(current.quotes)[0])
  const fresh = Boolean(checked)
  const quoteError = matches ? current?.error : undefined
  const placementAllowed = current?.availability?.placement_allowed === true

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
    if (!details) return
    const controller = new AbortController()
    // GCash is offered for delivery and pickup alike; its answer lists the other methods.
    const options = { ...JSON.parse(details), payment: 'gcash' } as CheckoutSelection
    const loaded = { details, revision: options.revision }
    void readCheckoutOptions(controller.signal).then(async (availability) => {
      const first = availability.placement_allowed ? await reviewCheckout(options, controller.signal) : undefined
      if (controller.signal.aborted) return
      const quotes: Quotes = first ? { gcash: first } : {}
      setResult({ ...loaded, quotes, availability })
      if (!first) return
      const others = await Promise.all(first.payment_methods.filter((method) => method !== 'gcash')
        .map(async (method) => [method, await reviewCheckout({ ...options, payment: method }, controller.signal)] as const))
      if (!controller.signal.aborted) setResult({ ...loaded, quotes: { ...quotes, ...Object.fromEntries(others) }, availability })
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ ...loaded, quotes: {}, error: checkoutError(error, 'Could not review the order. Try again.') })
    })
    return () => controller.abort()
  }, [details, retry])

  function finish(order: string, user: string) {
    saveAttempt(user)
    orderPlaced()
    setSelection(undefined)
    navigate('/order-confirmation?order=' + order, { replace: true })
  }

  async function place(reference?: string) {
    if (!identity || !selection || !quote || !fresh || !placementAllowed || active.current || bagRevision !== selection.revision) return
    if (attempt.current?.review !== quote.key) attempt.current = { key: crypto.randomUUID(), review: quote.key }
    const request = attempt.current
    saveAttempt(identity, request)
    setPaying(false)
    active.current = true
    setBusy(true)
    setRequestError('')
    try {
      const id = await submitCheckout(selection, quote.key, request.key, reference)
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
      <span className="kicker">Checkout</span>
      <h1>Review and place your order</h1>
      <div className="steps"><span>1 Details</span><i /><span className="active">2 Payment</span><i /><span>3 Done</span></div>
    </div>
    <div className="checkout-layout">
      <section className="form-card">
        <div className="form-title"><span><CreditCard size={17} /></span><div><h2>Payment method</h2><p>Choose how you want to pay.</p></div></div>
        {!selection && <p>Complete your delivery or pickup details first. <Link to="/checkout">Return to checkout</Link></p>}
        {selection && !current && <Skeleton label="Checking current prices and stock…" />}
        {current?.availability && !placementAllowed && <p role="status">{orderingUnavailable}</p>}
        {selection && quoteError && <p className="error-box" role="alert">{quoteError} <Button variant="ghost" onClick={() => setRetry((n) => n + 1)}>Review again</Button></p>}
        {quote && selection && <>
          {[
            { title: 'Pay now', methods: quote.payment_methods.filter((method) => !onHand.includes(method)) },
            { title: selection.method === 'delivery' ? 'Pay on delivery' : 'Pay at pickup', methods: quote.payment_methods.filter((method) => onHand.includes(method)) },
          ].map(({ title, methods }) => {
            const overLimit = !methods.length && title === 'Pay on delivery' && quote.subtotal > codLimitCentavos
            if (!methods.length && !overLimit) return null
            return <div className="pay-group" key={title}>
              <h3>{title}</h3>
              {methods.map((method) => <button type="button" className="pay-option" key={method} disabled={busy} aria-pressed={selection.payment === method}
                onClick={() => {
                  setRequestError('')
                  if (method !== selection.payment) setSelection({ ...selection, payment: method })
                }}>
                <i aria-hidden="true">{selection.payment === method && <Check />}</i>
                <span><b>{paymentLabels[method]}</b><small>{paymentHints[method]}</small></span>
              </button>)}
              {overLimit && <button type="button" className="pay-option" disabled>
                <i aria-hidden="true" />
                <span><b>Cash on delivery</b><small>Only for orders up to {money(codLimitCentavos / 100)}</small></span>
              </button>}
            </div>
          })}
          {!currentBag && <p role="status">Your bag changed. <Link to="/checkout">Review checkout details again</Link>.</p>}
          <Button className="full" disabled={busy || !fresh || !placementAllowed || !currentBag}
            onClick={() => onHand.includes(selection.payment) ? void place() : setPaying(true)}>
            {busy ? 'Placing order…' : !fresh ? 'Updating total…' : requestError ? 'Retry order' : 'Place order'}
          </Button>
        </>}
        {requestError && <p className="error-box" role="alert">{requestError}</p>}
      </section>
      <ConnectedCheckoutSummary quote={quote} />
    </div>
    {paying && quote && selection && <MockPaymentDialog method={paymentLabels[selection.payment]} card={selection.payment === 'bank_transfer'}
      total={(quote.subtotal - quote.discount + quote.shipping) / 100} onClose={() => setPaying(false)}
      onPaid={(reference) => void place(reference)} />}
  </div>
}
