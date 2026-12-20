import { useRef, useState, type FormEvent } from 'react'
import OrderContents from '../../features/orders/OrderContents'
import { amountInCentavos, canSettleCash, isElectronic, nextFulfillment, orderDate, orderStatus, refundableBalance } from '../../features/orders/orderRules'
import { checkoutError } from '../../services/checkout'
import { downloadOrderFile, orderClient, type OrderDetail } from '../../services/orders'
import { money } from '../../utils/money'
import { Dialog } from '../components/Workspace'

type Result = { error: unknown }
type Action = (fields: FormData, key: string, accept: boolean) => PromiseLike<Result>
const text = (fields: FormData, name: string) => String(fields.get(name) ?? '').trim()

function ActionForm({ label, alternate, run, refresh, amount, amountLabel = 'Amount received (PHP)', maximumAmount, reference, courier, tracking, reason = 'Reason', stock, initialReference }: {
  label: string; alternate?: string; run: Action; refresh: () => void; amount?: boolean; maximumAmount?: number; reference?: boolean
  amountLabel?: string; courier?: boolean; tracking?: boolean; reason?: string | false; stock?: OrderDetail['lines']; initialReference?: string | null
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const operation = useRef<{ key: string; fields: string }>(undefined)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current) return
    const trigger = (event.nativeEvent as SubmitEvent).submitter
    const accept = !(trigger instanceof HTMLButtonElement && trigger.value === 'alternate')
    const form = event.currentTarget
    const fields = new FormData(form)
    if (reason && !text(fields, 'reason')) {
      setError('Enter a ' + reason.toLowerCase() + '.')
      form.querySelector<HTMLInputElement>('input[name="reason"]')?.focus()
      return
    }
    const snapshot = JSON.stringify([accept, ...fields])
    if (operation.current?.fields !== snapshot) operation.current = { key: crypto.randomUUID(), fields: snapshot }
    lock.current = true
    setBusy(true)
    setError('')
    try {
      if (maximumAmount != null && amountInCentavos(text(fields, 'amount')) > maximumAmount) {
        setError('Refund exceeds remaining verified funds.')
        form.querySelector<HTMLInputElement>('input[name="amount"]')?.focus()
        return
      }
      const response = await run(fields, operation.current.key, accept)
      if (response.error) throw response.error
      form.reset()
      operation.current = undefined
      refresh()
    } catch (failure) {
      setError(failure instanceof Error && failure.message.startsWith('Enter a peso') ? failure.message
        : checkoutError(failure, 'Could not save this action. Check the order and retry.'))
    } finally { lock.current = false; setBusy(false) }
  }
  return <form className="admin-form order-action" aria-label={label} onSubmit={submit} onKeyDown={(event) => {
    if (alternate && event.key === 'Enter' && !event.nativeEvent.isComposing && event.target instanceof HTMLInputElement) {
      event.preventDefault()
      setError('Choose one of the action buttons to submit this decision.')
    }
  }}>
    {reason && <label>{reason}<input name="reason" required disabled={busy} /></label>}
    {amount && <label>{amountLabel}<input name="amount" inputMode="decimal" required disabled={busy} /></label>}
    {reference && <label>Reconciliation reference<input name="reference" defaultValue={initialReference ?? ''} required disabled={busy} /></label>}
    {courier && <label>Courier<input name="courier" required disabled={busy} /></label>}
    {tracking && <label>Tracking reference<input name="tracking" disabled={busy} /></label>}
    {stock && <fieldset className="span-row"><legend>Inspected units eligible for restock</legend>
      {stock.map((line) => <label key={line.variant_id}>{line.sku}<input type="number" name={line.variant_id} min="0" max={line.quantity} defaultValue={0} disabled={busy} /></label>)}
    </fieldset>}
    {error && <p className="form-error span-row" role="alert">{error}</p>}
    <div className="dialog-actions span-row">
      {alternate && <button className="row-action" type="submit" value="alternate" formNoValidate disabled={busy}>{alternate}</button>}
      <button className="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : label}</button>
    </div>
  </form>
}

export default function ConnectedOrderDetails({ order, admin, refreshing, actionSaved, clearActionNotice, refresh, close }: {
  order: OrderDetail; admin: boolean; refreshing: boolean; actionSaved: boolean; clearActionNotice: () => void; refresh: () => void; close: () => void
}) {
  const [fileError, setFileError] = useState('')
  const next = nextFulfillment(order)
  const proof = order.proofs.find((item) => !item.reviewed_at)
  const cancellation = order.cancellations.find((item) => item.state === 'pending')
  const claim = order.claims.find((item) => item.state === 'pending')
  const cancellable = order.fulfillment === 'placed' || order.fulfillment === 'processing'
  const canAsk = cancellable && !cancellation
  const held = next === 'packed' && Boolean(cancellation)
  const canAuthorize = order.fulfillment === 'cancelled' || order.claims.some((item) => item.state === 'approved' || item.state === 'completed')
  const download = async (bucket: 'payment-proofs' | 'claim-evidence', path: string) => {
    setFileError('')
    try { await downloadOrderFile(bucket, path) } catch { setFileError('Private file could not be downloaded. Try again.') }
  }
  return <Dialog title={'Order ' + order.reference} close={close}>
    <div className="connected-order">
      <p className="order-who"><strong>{orderStatus(order.fulfillment)}</strong>{order.contact.name && <> · {order.contact.name}</>}
        {order.contact.phone && <> · {order.contact.phone}</>}</p>
      <OrderContents order={order} />
      {actionSaved && <p role="status">{refreshing ? 'Order action saved. Refreshing details…' : 'Order action saved.'}</p>}
      {fileError && <p role="alert">{fileError}</p>}
      <fieldset className="order-detail-actions" disabled={refreshing} aria-label="Order actions" onSubmitCapture={clearActionNotice}>
      {held && <p role="status">A cancellation request is waiting. {admin ? 'Branch staff need to decide it' : 'Decide it'} before packing this order.</p>}
      {next && !held && <section>
        <h3>Fulfillment</h3>
        <ActionForm key={next} label={{
          placed: 'Placed', processing: 'Start processing', packed: 'Mark packed', shipped: 'Dispatch order',
          ready_for_pickup: 'Mark ready for pickup', completed: order.method === 'delivery' ? 'Confirm delivery' : 'Confirm pickup',
          cancelled: 'Cancelled',
        }[next]} reason={false} refresh={refresh} courier={next === 'shipped'} tracking={next === 'shipped'}
          run={(fields) => orderClient().rpc('transition_fulfillment', { p_order: order.id, p_next: next,
            p_reason: 'Order updated', p_courier: text(fields, 'courier') || undefined, p_tracking: text(fields, 'tracking') || undefined })} />
      </section>}
      {canSettleCash(order) && <section><h3>Cash reconciliation</h3>
        <ActionForm label="Record cash collected" amount reference reason={false} refresh={refresh} run={(fields) =>
          orderClient().rpc('record_cash_settlement', { p_order: order.id, p_received: amountInCentavos(text(fields, 'amount')),
            p_reference: text(fields, 'reference') })} />
      </section>}
      {admin && !!order.proofs.length && <section className="order-workflow" aria-labelledby="order-proof-heading">
        <h3 id="order-proof-heading">Electronic payment review</h3>
        {proof && <p>Order total: {money(order.total_centavos / 100)}</p>}
        <ul>{order.proofs.map((item) => <li key={item.id}>
          <button className="row-action" type="button" onClick={() => void download('payment-proofs', item.object_name)}>Download proof</button>
          {' '}{item.submitted_reference ?? 'Reference unavailable'} · {orderDate(item.submitted_at)} · {item.accepted === true ? 'Approved' : item.accepted === false ? 'Rejected' : 'Awaiting review'}
          {item.rejection_reason && <> · {item.rejection_reason}</>}
        </li>)}</ul>
        {proof && <ActionForm key={proof.id} label="Approve electronic payment" alternate="Reject proof" reason="Payment review reason" amount reference
          initialReference={proof.submitted_reference} refresh={refresh} run={(fields, _, accept) => orderClient().rpc('review_payment_proof', {
            p_proof: proof.id, p_accept: accept, p_reason: text(fields, 'reason'),
            p_received: accept ? amountInCentavos(text(fields, 'amount')) : undefined,
            p_reference: accept ? text(fields, 'reference') : undefined,
          })} />}
      </section>}
      {admin && order.fulfillment === 'cancelled' && isElectronic(order.payment_method) && <section><h3>Late electronic funds</h3>
        <ActionForm label="Record late receipt" amount reference reason={false} refresh={refresh} run={(fields) =>
          orderClient().rpc('record_late_receipt', { p_order: order.id, p_received: amountInCentavos(text(fields, 'amount')),
            p_reference: text(fields, 'reference') })} />
      </section>}
      {canAsk && <section className="order-workflow" aria-labelledby="order-cancellation-heading">
        <h3 id="order-cancellation-heading">Cancellation request</h3>
        <ActionForm label="Request cancellation" reason="Cancellation request reason" refresh={refresh} run={(fields) =>
          orderClient().rpc('request_cancellation', { p_order: order.id, p_reason: text(fields, 'reason') })} />
      </section>}
      {!admin && cancellation && <section className="order-workflow" aria-labelledby="order-cancellation-heading">
        <h3 id="order-cancellation-heading">Cancellation review</h3><p>{cancellation.reason}</p>
        {order.payment === 'awaiting_verification' && <p>Review the payment proof before approving cancellation.</p>}
        {!cancellable && <p>This order is past processing, so the request can only be declined.</p>}
        <ActionForm key={cancellation.id} label={cancellable ? 'Approve cancellation' : 'Decline cancellation'} alternate={cancellable ? 'Decline cancellation' : undefined}
          reason="Cancellation decision reason" refresh={refresh} run={(fields, _, accept) => orderClient().rpc('review_cancellation', {
            p_request: cancellation.id, p_approve: cancellable && accept, p_reason: text(fields, 'reason') })} />
      </section>}
      {admin && (order.fulfillment === 'shipped' || order.fulfillment === 'completed') && !claim
        && !order.claims.some((item) => item.state === 'approved') && <ActionForm label="Open a return request" refresh={refresh} run={(fields) =>
        orderClient().rpc('request_return', { p_order: order.id, p_reason: text(fields, 'reason') })} />}
      {admin && !!order.claims.length && <section><h3>Returns</h3>
        {order.claims.map((item) => <div key={item.id}>
          <p>{orderStatus(item.state)} · {item.reason}</p>
          {item.evidence.map((path, index) => <button type="button" key={path} className="row-action"
            onClick={() => void download('claim-evidence', path)}>Download evidence {index + 1}</button>)}
        </div>)}
        {claim && <ActionForm key={claim.id} label="Approve inspected return" alternate="Decline return" stock={order.lines} refresh={refresh}
          run={(fields, _, accept) => orderClient().rpc('review_return', { p_claim: claim.id, p_approve: accept,
            p_condition: text(fields, 'reason'), p_restock: accept ? order.lines
              .map((line) => ({ variant_id: line.variant_id, quantity: Number(text(fields, line.variant_id)) }))
              .filter((line) => line.quantity > 0) : [],
          })} />}
      </section>}
      {admin && !!order.receipts.length && <section><h3>Payment and refund records</h3>
        {order.receipts.map((receipt) => {
          const balance = refundableBalance(receipt, order.refunds)
          return <div key={receipt.id}>
            <p>{orderStatus(receipt.kind)} · {money(receipt.amount_centavos / 100)} · {receipt.reference} · {orderDate(receipt.at)}
              {receipt.actor && <> · Actor {receipt.actor}</>}</p>
            {canAuthorize && <p>Refundable balance: {money(balance / 100)}</p>}
            {canAuthorize && balance > 0 && <ActionForm label={'Authorize refund for ' + receipt.reference} amount amountLabel="Refund amount (PHP)" maximumAmount={balance}
              refresh={refresh} run={(fields, key) => orderClient().rpc('authorize_refund', {
                p_receipt: receipt.id, p_amount: amountInCentavos(text(fields, 'amount')), p_reason: text(fields, 'reason'), p_key: key,
            })} />}
          {order.refunds.filter((refund) => refund.receipt_id === receipt.id).map((refund) => <div key={refund.id}>
            <p>{money(refund.amount_centavos / 100)} · {orderStatus(refund.state)} · {orderDate(refund.completed_at ?? refund.at)}</p>
            {refund.state === 'approved' && <ActionForm label="Record completed refund" alternate="Record unsuccessful refund" refresh={refresh}
              run={(fields, _, accept) => orderClient().rpc('record_refund_outcome', {
                p_refund: refund.id, p_completed: accept, p_reason: text(fields, 'reason'),
              })} />}
          </div>)}
        </div>
        })}
      </section>}
      </fieldset>
    </div>
    <div className="dialog-actions"><button className="row-action" type="button" onClick={close}>Close</button></div>
  </Dialog>
}
