import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import OrderContents from '../../features/orders/OrderContents'
import { canSubmitProof, isElectronic, orderDate, orderStatus, paymentInstructions } from '../../features/orders/orderRules'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useAuth } from '../../services/auth-context'
import { checkoutError } from '../../services/checkout'
import { orderClient, privateUploadPath, readOrderDetail, uploadOrderFile, type OrderDetail } from '../../services/orders'
import { configuredEnvironment } from '../../services/supabase'
import { money } from '../../utils/money'

function UploadEvidence({ subject, payment, done }: { subject: string; payment: boolean; done: () => void }) {
  const { session } = useAuth()
  const [file, setFile] = useState<File>()
  const path = useRef<string>(undefined)
  const uploaded = useRef(false)
  const busy = useRef(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  return <form className="profile-form" onSubmit={async (event) => {
    event.preventDefault()
    if (busy.current || !file || !session) return
    const reference = String(new FormData(event.currentTarget).get('reference') ?? '').trim()
    busy.current = true
    setError('')
    try {
      path.current ??= privateUploadPath(session.user.id, subject, file)
      if (!uploaded.current) {
        setStatus('Uploading private file…')
        await uploadOrderFile(payment ? 'payment-proofs' : 'claim-evidence', path.current, file)
        uploaded.current = true
      }
      setStatus('Saving submission…')
      const { error: failure } = await (payment ? orderClient().rpc('register_payment_proof', {
        p_order: subject, p_object: path.current, p_reference: reference,
      }) : orderClient().rpc('attach_claim_evidence', { p_claim: subject, p_object: path.current }))
      if (failure) throw failure
      setFile(undefined)
      path.current = undefined
      done()
    } catch (failure) {
      setError(failure instanceof Error && failure.message.startsWith('Select a PDF') ? failure.message
        : checkoutError(failure, 'Could not save the private file. Try submitting again.'))
    } finally { busy.current = false; setStatus('') }
  }}>
    {payment && <label>Payment transaction reference<input name="reference" maxLength={200} required disabled={!!status} /></label>}
    <label>{payment ? 'Payment proof' : 'Return evidence'}
      <input type="file" accept=".pdf,.jpg,.jpeg,.png" required disabled={!!status} onChange={(event) => {
        path.current = undefined
        uploaded.current = false
        setFile(event.target.files?.[0])
      }} />
    </label>
    <button className="btn" type="submit" disabled={!!status}>{payment ? 'Submit payment proof' : 'Attach evidence'}</button>
    {status && <p role="status">{status}</p>}
    {error && <p role="alert">{error}</p>}
  </form>
}

function CustomerOrderActions({ order, reload }: { order: OrderDetail; reload: () => void }) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const canCancel = order.fulfillment === 'placed' && order.payment === 'unpaid'
  const cancellationPending = order.cancellations.some((row) => row.state === 'pending')
  const canRequest = ['placed', 'processing', 'packed', 'ready_for_pickup'].includes(order.fulfillment)
    && !cancellationPending && order.payment !== 'awaiting_verification' && order.payment !== 'failed'
  const claim = order.claims.find((row) => row.state === 'pending')
  const canReturn = ['shipped', 'completed'].includes(order.fulfillment)
    && !order.claims.some((row) => row.state === 'pending' || row.state === 'approved')
  const action = canCancel ? 'Cancel order' : canRequest ? 'Request cancellation' : canReturn ? 'Request a return' : ''
  return <>
    {isElectronic(order.payment_method) && order.fulfillment === 'placed' && order.payment !== 'paid' && <>
      {order.payment === 'awaiting_verification' ? <p>Payment proof is awaiting administrator review.</p> : <>
        {order.proofs[0]?.rejection_reason && <p>Proof rejected: {order.proofs[0].rejection_reason}</p>}
        <p>Proof deadline: {order.deadline ? orderDate(order.deadline) : 'Unavailable'} (Manila time)</p>
      </>}
      {canSubmitProof(order) && <>
        {configuredEnvironment === 'development' || configuredEnvironment === 'staging' ? <>
          <h3>{configuredEnvironment === 'development' ? 'Development' : 'Staging'} payment instructions</h3>
          <p>{paymentInstructions(order.payment_method)}</p>
          <p>Do not transfer real funds.</p>
        </> : <p>Online payment instructions are unavailable. Wait for approved instructions before transferring funds.</p>}
        <UploadEvidence key={order.proofs.length} subject={order.id} payment done={reload} />
      </>}
    </>}
    {order.method === 'pickup' && order.fulfillment === 'ready_for_pickup' && order.ready_notice_issued_at && <p>
      Pickup hold ends {orderDate(new Date(Date.parse(order.ready_notice_issued_at) + 3 * 86400000).toISOString())}.
    </p>}
    {order.cancellations.map((entry) => <p key={entry.id}>Cancellation request: {orderStatus(entry.state)}</p>)}
    {order.claims.map((entry) => <p key={entry.id}>Return request: {orderStatus(entry.state)} · {entry.evidence.length} attachment(s)</p>)}
    {order.refunds.map((entry) => <p key={entry.id}>Refund {money(entry.amount_centavos / 100)} · {orderStatus(entry.state)}</p>)}
    {claim && <UploadEvidence key={claim.id + claim.evidence.length} subject={claim.id} payment={false} done={reload} />}
    {action && <form className="profile-form" onSubmit={async (event) => {
      event.preventDefault()
      if (busy) return
      const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
      setBusy(true)
      setFailure('')
      try {
        const rpc = canCancel ? 'cancel_unpaid_order' : canRequest ? 'request_cancellation' : 'request_return'
        const { error } = await orderClient().rpc(rpc, { p_order: order.id, p_reason: reason })
        if (error) throw error
        reload()
      } catch (error) { setFailure(checkoutError(error, 'Could not update this order. Try again.')) }
      finally { setBusy(false) }
    }}>
      <label>Reason<input name="reason" required disabled={busy} /></label>
      <button type="submit" className="btn btn-secondary" disabled={busy}>{action}</button>
      {failure && <p role="alert">{failure}</p>}
    </form>}
  </>
}

export default function ConnectedTrackingPage() {
  usePageTitle('Track order')
  const [params, setParams] = useSearchParams()
  const key = params.get('order') ?? ''
  const [draft, setDraft] = useState<{ key: string; text: string }>()
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ key: string; revision: number; order?: OrderDetail | null; error?: boolean }>()
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    void readOrderDetail(key, false, controller.signal).then((order) => {
      if (!controller.signal.aborted) setResult({ key, revision, order })
    }).catch(() => { if (!controller.signal.aborted) setResult({ key, revision, error: true }) })
    return () => controller.abort()
  }, [key, revision])
  const current = result?.key === key && result.revision === revision ? result : undefined
  const order = current?.order
  return <div className="tracking-page content-section">
    <div className="tracking-hero">
      <span className="kicker">Order tracking</span>
      <h1>Follow your haul,<br />every step of the way.</h1>
      <form className="track-search" onSubmit={(event) => {
        event.preventDefault()
        const reference = String(new FormData(event.currentTarget).get('reference') ?? '').trim()
        setDraft(undefined)
        setParams(reference ? { order: reference } : {})
        setRevision((value) => value + 1)
      }}>
        <input name="reference" value={draft?.key === key ? draft.text : order?.reference ?? key}
          onChange={(event) => setDraft({ key, text: event.target.value })} aria-label="Order reference" placeholder="Enter order reference" required />
        <button className="btn" type="submit">Track order</button>
      </form>
      {key && !current && <p role="status">Loading order…</p>}
      {!key && <p>Enter your order reference or open an order from your history.</p>}
      {current?.error && <p role="alert">Could not load the order. <button type="button" onClick={() => setRevision(revision + 1)}>Retry</button></p>}
      {current?.order === null && <p role="status">Order unavailable. Check the reference in your order history.</p>}
    </div>
    {order && <section className="tracking-card connected-order">
      <div className="tracking-head"><div role="status"><span>ORDER {order.reference}</span><h2>{orderStatus(order.fulfillment)}</h2></div></div>
      <OrderContents order={order} />
      <CustomerOrderActions key={order.id} order={order} reload={() => setRevision((value) => value + 1)} />
    </section>}
    <Link className="btn btn-ghost" to="/account/orders">Order history</Link>
  </div>
}
