import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { branches, type Branch } from '../../admin/model'
import { useAdmin } from '../../admin/context'
import { DataTable, PageHeading, PanelHead } from '../../admin/components/Workspace'
import { products } from '../catalog/products'
import { destinations } from '../delivery/fixtures'
import { deliveryOptions, manilaDeliveryDay } from '../delivery/pricing'
import { activeDeliveryVersion, deliveryPreview } from '../delivery/service'
import { amountInCentavos, orderDate, paymentLabel } from '../orders/orderRules'
import { electronicMethods, isMethod, pesos, type Viewer } from '../payment-preview/model'
import { getCustomerPreview, useCustomerPreview } from '../checkout/customer-preview'
import { pickupBranch, pickupBranches } from '../checkout/preview-orders'
import { manilaDay } from '../support/calendar'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useStorefront } from '../../storefront/StorefrontContext'
import { reservationStates, stockFixtures, type Line, type Method, type Request } from './model'
import { reservationPreview } from './service'
import { TransferWorkspace } from './TransferWorkspace'
import { errorMessage, usePreviewAction as useAction } from './usePreviewAction'
import './reservations.css'

type OrderView = ReturnType<typeof reservationPreview.list>[number]
const label = (method: Method) => method === 'wallet' ? 'Full store credit' : paymentLabel(method)
const itemLabel = (line: Line) => {
  const row = stockFixtures.find(item => item.productId === line.productId && item.variantId === line.variantId)
  return row ? `${row.name} · ${row.variant}` : line.variantId
}

function OrderDetails({ row, customer, children }: { row: OrderView; customer?: boolean; children?: ReactNode }) {
  return <article className="reservation-order">
    <h3>{row.id}{!(customer && row.consolidation && row.request.fulfillment.kind === 'delivery') && ` · ${row.request.branch}`}</h3>
    <p>{row.state} · {label(row.request.method)} · {pesos(row.quote.total)} · Placed {orderDate(row.placedAt)} Manila</p>
    {row.status !== row.state && <p>{row.status}</p>}
    {row.cancellationRequested && <p>Cancellation requested</p>}
    {row.deadline && <p>Payment deadline {orderDate(row.deadline)} Manila</p>}
    {row.quote.delivery && <p>{row.quote.delivery.courier.name} · {row.quote.delivery.destination.city} · Shipping {pesos(row.quote.shipping)} · Rate version {row.quote.delivery.version}</p>}
    {row.handoff && <p>{row.handoff.kind === 'pickup' ? 'Pickup' : 'Delivery'} handoff {row.handoff.reference} · {orderDate(row.handoff.at)} Manila</p>}
    {row.handoff?.kind === 'delivery' && <p><Link to={(customer ? '/delivery-exceptions' : '/admin/delivery-exceptions') + '?order=' + encodeURIComponent(row.id)}>
      {customer ? 'Track delivery and report a concern' : 'Open delivery exception review'}
    </Link></p>}
    {row.request.credit > 0 && <p>Wallet tender {pesos(row.request.credit)} · External amount {pesos(row.quote.externalDue)}</p>}
    {row.payment && <p>Verified {pesos(row.payment.verified)} · Outstanding {pesos(row.payment.outstanding)} · Excess {pesos(row.payment.excess)}</p>}
    <ul>{row.request.lines.map(line => <li key={line.productId + '/' + line.variantId}>{itemLabel(line)} × {line.quantity}</li>)}</ul>
    {children}
  </article>
}

function CustomerOrder({ row, viewer }: { row: OrderView; viewer: Viewer }) {
  const { run, busy, feedback } = useAction()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void run(async () => {
      const time = reservationPreview.clock()
      const at = manilaDay(time.toISOString()) + 'T' + new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).format(time)
      await reservationPreview.submit(viewer, row.id, {
        method: row.request.method, reference: String(data.get('reference')), sender: 'Demo Reservation Customer',
        amount: String(data.get('amount')), transferredAt: at, remarks: '',
        file: new File(['%PDF-1.4\nFictional reservation receipt\n%%EOF'], 'reservation-demo.pdf', { type: 'application/pdf' }),
      })
      return 'Fictional receipt submitted for verification. Stock remains temporary.'
    })
  }
  return <OrderDetails row={row} customer>
    {row.consolidation && <section aria-label="Order tracking preview">
      <h4>Order tracking · {row.consolidation.current}</h4>
      {row.consolidation.proposal && row.request.fulfillment.kind === 'pickup' && !row.consolidation.proposal.consented &&
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run(() => {
          reservationPreview.consentToPickup(viewer, row.id, row.consolidation!.proposal!.destination)
          return 'Pickup change authorized for Administrator review.'
        })}>Authorize pickup at {row.consolidation.proposal.destination}</button>}
      <details><summary>In-app notifications and fictional email previews</summary>
        <ol>{row.notifications.map((entry, index) => <li key={index}>
          <strong>{orderDate(entry.at)} Manila</strong><p>{entry.message}</p><p>Email preview for {row.id} · {entry.message}</p>
        </li>)}</ol>
      </details>
    </section>}
    {row.state === 'temporary' && isMethod(row.request.method) && !row.pending && row.payment?.canSubmit && !row.referred &&
      row.status !== 'Unpaid deadline reached' && <form onSubmit={submit} className="reservation-fields">
        <label>Fictional receipt reference<input name="reference" placeholder="DEMO-RECEIPT-001" required /></label>
        <label>Receipt amount (PHP)<input name="amount" type="number" min="0.01" step="0.01" required /></label>
        <button type="submit" className="btn btn-secondary" disabled={busy}>Submit fictional receipt</button>
      </form>}
    {row.state === 'temporary' && row.payment?.status === 'preference' && <button className="btn btn-secondary" disabled={busy} onClick={() => void run(async () => {
      await reservationPreview.discrepancy(viewer, row.id, { kind: 'request', preference: 'refund' })
      return 'Fictional original-method review requested.'
    })}>Request original-method excess review</button>}
    {(row.state === 'temporary' || row.state === 'confirmed') && !row.cancellationRequested &&
      <button className="btn btn-secondary" disabled={busy} onClick={() => void run(() => {
        reservationPreview.requestCancellation(viewer, row.id)
        return 'Cancellation submitted to the preview.'
      })}>Cancel or request review</button>}
    {feedback}
  </OrderDetails>
}

export function ReservationCheckout() {
  usePageTitle('Stock reservation checkout preview')
  const { items, voucher, voucherState, fulfillment, details } = useStorefront()
  const { state } = useLocation()
  const customer = useCustomerPreview()
  const viewer: Viewer = { role: 'customer', id: customer?.id ?? '' }
  const [lines, setLines] = useState<Line[]>(() => items.length ? items.map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity }))
    : [{ productId: 'born-pink', variantId: 'holographic', quantity: 1 }])
  const [branch, setBranch] = useState<Branch | ''>(pickupBranch(details.branch) ?? '')
  const [consolidate, setConsolidate] = useState(false)
  const [mode, setMode] = useState<'pickup' | 'delivery'>(state?.fromCheckout ? (state.fulfillment ?? fulfillment) : 'pickup')
  const [location, setLocation] = useState(() => destinations.find(row => row.city === (state?.address?.city ?? details.city) && row.postal === (state?.address?.postal ?? details.postal))?.id ?? 'bacolod')
  const [courier, setCourier] = useState<string>(state?.courier || details.courier || 'express')
  const [code, setCode] = useState(voucherState === 'valid' ? voucher : '')
  const [credit, setCredit] = useState('0')
  const [method, setMethod] = useState<Method>('gcash')
  const [newLine, setNewLine] = useState('')
  const [prepared, setPrepared] = useState<{ id: string; key: string }>()
  const [failure, setFailure] = useState(false)
  const { run, busy, feedback } = useAction()
  useSyncExternalStore(reservationPreview.subscribe, reservationPreview.revision)
  const versions = useSyncExternalStore(deliveryPreview.subscribe, deliveryPreview.getVersions)
  const version = activeDeliveryVersion(versions, manilaDeliveryDay(reservationPreview.clock()))
  const destination = destinations.find(row => row.id === location) ?? destinations[0]
  const coverage = deliveryOptions(version, destination)
  const services = coverage.status === 'available' ? coverage.couriers : []
  const balance = reservationPreview.walletBalance(viewer)
  const displayedOrders = reservationPreview.list(viewer)
  function request(): Request {
    const selected = branch || (mode === 'delivery' && consolidate ? 'Bacolod' : undefined)
    if (!selected) throw new Error('Choose a branch to check stock.')
    if (!customer?.verified || getCustomerPreview()?.id !== customer.id) throw new Error('Sign in as a verified fictional customer.')
    return { branch: selected, lines, voucher: code, credit: amountInCentavos(credit), method, ...(consolidate ? { consolidate } : {}),
      fulfillment: mode === 'pickup' ? { kind: 'pickup' } : { kind: 'delivery', city: destination.city, province: destination.province,
        postal: destination.postal, courierId: courier } }
  }
  let current: ReturnType<typeof reservationPreview.review> | undefined
  let quoteError = ''
  try { current = reservationPreview.review(request()) } catch (cause) { quoteError = errorMessage(cause) }
  return <section className="content-section reservation-preview">
    <div className="checkout-title"><h1>Stock reservation checkout preview</h1><p>Fictional branch inventory and payment. Adding items creates no stock hold.</p></div>
    <p><Link to="/checkout">Back to checkout</Link> · <Link to="/admin/reservations">Open reservation workspace preview</Link></p>
    <form className="form-card" onSubmit={(event) => {
      event.preventDefault()
      void run(() => {
        const reviewed = reservationPreview.review(request())
        if (!reviewed.plan) throw new Error('No eligible consolidation can supply the requested items.')
        setPrepared({ id: crypto.randomUUID(), key: reviewed.key })
        return 'Cart, availability and price reviewed.'
      })
    }}>
      <div className="reservation-fields">
        <p>Verified fictional customer · {customer?.name} <Link to="/login?next=%2Fcheckout%2Freservations">Change customer</Link></p>
        {(!consolidate || mode === 'pickup') && <label>{mode === 'pickup' ? 'Pickup branch' : 'Dispatch branch'}<select name="reservation-branch" value={branch}
          onChange={event => { setBranch(pickupBranch(event.target.value) ?? ''); setPrepared(undefined) }}>
          <option value="">Choose a branch</option>
          {pickupBranches.map(name => <option key={name} value={name}>{name} Branch</option>)}</select></label>}
        <label>Fulfillment<select value={mode} onChange={event => setMode(event.target.value === 'pickup' ? 'pickup' : 'delivery')}>
          <option value="pickup">Store pickup</option><option value="delivery">Delivery</option></select></label>
        {mode === 'delivery' && <><label>Sample location<select value={location} onChange={event => {setLocation(event.target.value); setCourier('')}}>
          {destinations.map(row => <option key={row.id} value={row.id}>{row.city}, {row.province}</option>)}</select></label>
          <label>Delivery service<select value={courier} onChange={event => setCourier(event.target.value)}><option value="">Choose service</option>
            {services.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label></>}
        <label>Voucher code<input value={code} onChange={event => setCode(event.target.value)} /></label>
        <label>Wallet tender (PHP)<input value={credit} type="number" min="0" step="0.01" onChange={event => setCredit(event.target.value)} /></label>
        <label>Payment method<select name="reservation-method" value={method} onChange={event => setMethod(event.target.value as Method)}>
          {[...electronicMethods, mode === 'delivery' ? 'cod' : 'cash_pickup', 'wallet'].map(value => <option key={value} value={value}>{label(value as Method)}</option>)}</select></label>
      </div>
      <label><input name="consolidate" type="checkbox" checked={consolidate} onChange={event => {
        setConsolidate(event.target.checked); setPrepared(undefined)
      }} /> Find stock across branches</label>
      {consolidate && current && <div aria-label="Consolidation quote">
        {current.plan ? <p>{mode === 'pickup' ? `Pickup stays at ${current.plan.destination}.` : 'A fulfillment branch was selected for delivery.'}
          {' '}{current.plan.transferRequests ? 'Additional preparation is needed. Internal transfers are covered by KpopHAVEN PH.' : 'A single branch can supply the order.'}</p>
          : <p role="status">Insufficient eligible stock for the requested order or pickup branch.</p>}
        {mode === 'pickup' && current.alternatives.length > 0 && <p>Other eligible pickup branches · {current.alternatives.join(', ')}</p>}
      </div>}
      <p>Fictional wallet available {pesos(balance.available)} · Held {pesos(balance.reserved)}</p>
      {lines.map((line, index) => <div className="reservation-fields" key={line.productId + '/' + line.variantId}>
        <label>{itemLabel(line)} quantity<input name={'reservation-quantity-' + index} type="number" min="1" step="1" required value={Number.isFinite(line.quantity) ? line.quantity : ''} onChange={event => {
          const quantity = event.target.valueAsNumber
          setLines(previous => previous.map((row, position) => position === index ? { ...row, quantity } : row))
        }} /></label>
        <span>{!consolidate && current?.availability[index] && `${current.availability[index].available} available at ${branch}`}</span>
        <button type="button" className="btn btn-ghost" onClick={() => setLines(previous => previous.filter((_, position) => index !== position))}>Remove {itemLabel(line)}</button>
      </div>)}
      <div className="reservation-fields">
        <label>Add product variant<select value={newLine} onChange={event => setNewLine(event.target.value)}><option value="">Choose variant</option>
          {products.flatMap(product => product.variants.filter(variant => !lines.some(line => line.productId === product.id && line.variantId === variant.id))
            .map(variant => <option key={product.id + '/' + variant.id} value={product.id + '/' + variant.id}>{product.name} · {variant.label}</option>))}</select></label>
        <button type="button" className="btn btn-secondary" disabled={!newLine} onClick={() => {
          const [productId, variantId] = newLine.split('/')
          setLines(previous => [...previous, { productId, variantId, quantity: 1 }]);setNewLine('')
        }}>Add item</button>
      </div>
      {current && <p>Merchandise {pesos(current.quote.subtotal)} · Voucher {pesos(current.quote.discount)} · Shipping {pesos(current.quote.shipping)} · Total {pesos(current.quote.total)} · External due {pesos(current.quote.externalDue)}</p>}
      {current?.quote.delivery && <p>Standard {pesos(current.quote.delivery.standard)} · Waiver {pesos(current.quote.delivery.waiver)} · Heavy {pesos(current.quote.delivery.heavy)} · Oversized {pesos(current.quote.delivery.oversized)}</p>}
      {quoteError && <p role="status">{quoteError}</p>}
      <div className="reservation-actions">
        <button type="submit" className="btn btn-secondary" disabled={busy || !current}>Review stock and price</button>
        <button type="button" className="btn btn-primary" disabled={busy || !prepared} onClick={() => void run(() => {
          if (!prepared) return
          try { return 'Temporary reservation created for ' + reservationPreview.place(viewer, prepared.id, request(), prepared.key, failure) }
          catch (cause) { setPrepared(undefined); throw cause }
        })}>Place fictional reservation order</button>
        <label><input type="checkbox" checked={failure} onChange={event => setFailure(event.target.checked)} /> Simulate checkout failure</label>
      </div>
      {feedback}
    </form>
    <section className="form-card"><h2>My fictional reservations</h2>
      {displayedOrders.length ? displayedOrders.map(row => <CustomerOrder key={row.id} row={row} viewer={viewer} />) : <p>This customer has no reservations.</p>}
    </section>
  </section>
}

function WorkplaceOrder({ row, viewer }: { row: OrderView; viewer: Viewer }) {
  const { run, busy, feedback } = useAction()
  const administrator = viewer.role === 'admin'
  const [reason, setReason] = useState('')
  const [deadline, setDeadline] = useState('')
  const [cash, setCash] = useState(false)
  const [pickupVerified, setPickupVerified] = useState(false)
  const [override, setOverride] = useState(row.request.branch)
  const [receiptConfirmed, setReceiptConfirmed] = useState(false)
  const [refundEvidence, setRefundEvidence] = useState('')
  const [refundConfirmed, setRefundConfirmed] = useState(false)
  const button = (text: string, action: () => string | void | Promise<string | void>, disabled = false) =>
    <button type="button" className="row-action" disabled={busy || disabled} onClick={() => void run(action)}>{text}</button>

  return <OrderDetails row={row}>
    {row.consolidation && <section aria-label="Order consolidation">
      <h4>Consolidation · {row.consolidation.current}</h4>
      {row.state === 'consumed' ? <p>All required units handed over at {row.request.branch}.</p>
        : (row.state === 'temporary' || row.state === 'confirmed') && <p>{row.consolidation.here} units held at {row.request.branch} · {row.consolidation.ready
          ? 'All confirmed items are at the destination' : 'Handoff blocked until consolidation and payment clearance'}</p>}
      <ul>{row.consolidation.plan?.allocations.map(line => <li key={`${line.branch}/${line.productId}/${line.variantId}`}>
        {line.branch} · {itemLabel(line)} × {line.quantity}
      </li>)}</ul>
      <ul>{row.consolidation.transferStates?.map(transfer => <li key={transfer.id}>{transfer.source} · {transfer.state} · {transfer.lines.reduce((sum, line) => sum + line.accepted, 0)} accepted</li>)}</ul>
      {administrator && (row.state === 'temporary' || row.state === 'confirmed') && <div className="reservation-actions">
        <label>Proposed fulfillment branch<select value={override} onChange={event => setOverride(event.target.value as Branch)}>
          {branches.map(branch => <option key={branch}>{branch}</option>)}</select></label>
        <label>Plan or exception review reason<input value={reason} onChange={event => setReason(event.target.value)} /></label>
        {button('Propose allocation change', () => { reservationPreview.proposePlan(viewer, row.id, override, reason); return 'Allocation proposal recorded.' })}
        {row.consolidation.proposal && <><p>Proposed branch {row.consolidation.proposal.destination} · {row.consolidation.proposal.consented ? 'Ready for review' : 'Awaiting customer pickup authorization'}</p>
          {button('Apply allocation proposal', () => { reservationPreview.applyPlan(viewer, row.id); return 'Allocation replanned.' }, !row.consolidation.proposal.consented)}</>}
        {button('Record exception review', () => { reservationPreview.reviewException(viewer, row.id, reason); return 'Administrator and Finance review recorded. Stock remains protected.' })}
      </div>}
      {row.consolidation.audit && <details><summary>Allocation and order audit</summary>
        <ul>{row.consolidation.audit.map((entry, index) => <li key={index}>{orderDate(entry.at)} · {entry.actor} · {entry.event} · {entry.reason}</li>)}</ul>
      </details>}
      {row.state === 'confirmed' && !row.cancellationRequested && <div className="reservation-actions">
        {button('Start consolidated preparation', () => { reservationPreview.prepare(viewer, row.id, false); return 'Preparation started.' }, !row.consolidation.ready || !!row.preparation)}
        {button('Mark consolidated order ready', () => { reservationPreview.prepare(viewer, row.id, true); return 'Order preparation complete.' }, !row.consolidation.ready || row.preparation !== 'preparing')}
      </div>}
    </section>}
    {administrator && row.state === 'temporary' && <>
      {row.pendingProof && <div className="reservation-actions">
        <label><input type="checkbox" checked={receiptConfirmed} onChange={event => setReceiptConfirmed(event.target.checked)} /> Attest fictional receipt of {pesos(row.pendingProof.amount)}</label>
        {button('Verify receipt', async () => {
          if (!row.pendingProof) return
          await reservationPreview.decide(viewer, row.id, row.pendingProof.id, { kind: 'receipt', confirmed: receiptConfirmed,
            confirmedAmount: (row.pendingProof.amount / 100).toFixed(2), reviewedRisk: false })
          setReceiptConfirmed(false)
          return 'Receipt verified. Confirm the reservation only after settlement clearance.'
        }, !receiptConfirmed)}
        {button('Reject unreadable fictional receipt', async () => {
          if (!row.pendingProof) return
          await reservationPreview.decide(viewer, row.id, row.pendingProof.id, { kind: 'reject', reason: 'Unclear or unreadable receipt', explanation: '', staffRemark: '' })
          return 'Receipt rejected. Prior verified amounts remain recorded.'
        })}
      </div>}
      {row.payment?.verified && row.payment.outstanding > 0 ? <div className="reservation-actions">
        <label>Review reason<input name="reservation-review-reason" value={reason} onChange={event => setReason(event.target.value)} /></label>
        <label>New deadline (Manila)<input name="reservation-deadline" type="datetime-local" value={deadline} onChange={event => setDeadline(event.target.value)} /></label>
        {button('Extend supplementary deadline', async () => {
          await reservationPreview.discrepancy(viewer, row.id, { kind: 'extend', deadline, reason })
          return 'Supplementary deadline extended.'
        })}
        {row.payment.status === 'expired' && !row.referred && button('Refer expired partial payment', async () => {
          await reservationPreview.discrepancy(viewer, row.id, { kind: 'refer', reason })
          return 'Expired payment referred. Stock remains protected until an approved cancellation.'
        })}
      </div> : null}
      {row.payment?.status === 'approval' && button('Approve fictional excess disposition', async () => {
        await reservationPreview.discrepancy(viewer, row.id, { kind: 'approve' })
        return 'Excess disposition approved. Fulfillment remains protected until reviewed completion.'
      })}
      {row.payment?.status === 'disposition' && <div className="reservation-actions">
        <label>Fictional original-method evidence<input placeholder="DEMO-REFUND-001" value={refundEvidence} onChange={event => setRefundEvidence(event.target.value)} /></label>
        <label><input type="checkbox" checked={refundConfirmed} onChange={event => setRefundConfirmed(event.target.checked)} /> Attest fictional completion through the original method</label>
        {button('Record simulated disposition completed', async () => {
          await reservationPreview.discrepancy(viewer, row.id, { kind: 'complete', originalMethodConfirmed: refundConfirmed, refundReference: refundEvidence })
          return 'Fictional disposition recorded.'
        }, !refundConfirmed)}
      </div>}
      {button(isMethod(row.request.method) ? 'Confirm verified settlement' : row.request.method === 'wallet' ? 'Settle full wallet tender' : 'Accept cash arrangement', () => {
        reservationPreview.confirm(viewer, row.id)
        return 'Reservation confirmed without deducting physical stock.'
      }, row.pending || row.cancellationRequested || Boolean(row.payment && !row.payment.clearanceEligible))}
    </>}
    {administrator && row.cancellationRequested && (row.state === 'confirmed' || row.state === 'temporary') && <div className="reservation-actions">
      <label>Cancellation approval reason<input value={reason} onChange={event => setReason(event.target.value)} /></label>
      {button('Approve cancellation and release stock', () => {
        reservationPreview.approveCancellation(viewer, row.id, reason)
        return 'Stock released. Verified funds remain recorded for Finance review.'
      }, row.pending)}
    </div>}
    {row.state === 'confirmed' && !row.cancellationRequested && <div className="reservation-actions">
      {row.request.method === 'cash_pickup' && <label><input name="pickup-cash" type="checkbox" checked={cash} onChange={event => setCash(event.target.checked)} /> Fictional cash collected at pickup</label>}
      {row.consolidation && row.request.fulfillment.kind === 'pickup' && <label><input name="pickup-verified" type="checkbox" checked={pickupVerified}
        onChange={event => setPickupVerified(event.target.checked)} /> Fictional pickup reference and identity verified</label>}
      {button(row.request.fulfillment.kind === 'delivery' ? 'Dispatch and consume stock' : 'Complete pickup and consume stock', () => {
        reservationPreview.consume(viewer, row.id, row.request.branch, cash, pickupVerified)
        return 'Fictional physical stock deducted and reservation consumed.'
      }, row.request.method === 'cash_pickup' && !cash || !!row.consolidation && (row.preparation !== 'ready' || row.request.fulfillment.kind === 'pickup' && !pickupVerified))}
    </div>}
    {feedback}
  </OrderDetails>
}

export function ReservationWorkspace() {
  const { role, preview } = useAdmin()
  const staffBranch = preview?.actor?.branch ?? 'Talisay'
  const viewer: Viewer = role === 'admin' ? { role } : { role, branch: staffBranch }
  const [branch, setBranch] = useState('')
  const [product, setProduct] = useState('')
  const [variant, setVariant] = useState('')
  const [reference, setReference] = useState('')
  const [status, setStatus] = useState('')
  const [hours, setHours] = useState('24')
  const { run, busy, feedback } = useAction()
  useSyncExternalStore(reservationPreview.subscribe, reservationPreview.revision)
  const displayBranch = role === 'staff' ? staffBranch : branch
  const filterLine = (line: Pick<Line, 'productId' | 'variantId'>) => (!product || line.productId === product) && (!variant || line.variantId === variant)
  const orders = reservationPreview.list(viewer).filter(row => (!displayBranch || row.request.branch === displayBranch) &&
    row.id.toLowerCase().includes(reference.trim().toLowerCase()) && (!status || row.status === status || row.state === status) && row.request.lines.some(filterLine))
  const orderIds = new Set(orders.map(order => order.id))
  const history = reservationPreview.history(viewer).filter(row => orderIds.has(row.order) && filterLine({ productId: row.product, variantId: row.variant })).reverse()
  const stock = reservationPreview.stock(viewer, displayBranch ? displayBranch as Branch : undefined).filter(filterLine)
  return <div className="reservation-preview reservation-workspace">
    <PageHeading title="Stock reservations" description="Fictional stock, payment protection and fulfillment. Preview roles only." />
    <p><Link to="/checkout/reservations">Open reservation checkout preview</Link></p>
    {role === 'staff' && <Link to="/admin/login?next=%2Fadmin%2Freservations">Sign in to another Staff workspace</Link>}
    {role === 'admin' && <section className="panel">
      <PanelHead title="Preview clock" description={orderDate(reservationPreview.clock().toISOString()) + ' Manila. Run expiry manually to evaluate eligible unpaid orders.'} />
      <div className="reservation-actions"><label>Hours to advance<input type="number" step="any" min="0" value={hours} onChange={event => setHours(event.target.value)} /></label>
        <button className="row-action" type="button" disabled={busy} onClick={() => void run(() => reservationPreview.advance(viewer, Number(hours)))}>Advance preview clock</button>
        <button className="row-action" type="button" disabled={busy} onClick={() => void run(() => `${reservationPreview.expire(viewer)} eligible reservations expired.`)}>Run unpaid expiry preview</button></div>
      {feedback}
    </section>}
    <section className="panel">
      <PanelHead title="Branch inventory" description="Stock totals use branch, product and variant filters. Reference and status additionally filter reservation and movement history." />
      <div className="reservation-fields">
        <label>Branch filter<select value={displayBranch} disabled={role === 'staff'} onChange={event => setBranch(event.target.value)}><option value="">All branches</option>
          {branches.map(name => <option key={name}>{name}</option>)}</select></label>
        <label>Product filter<select value={product} onChange={event => {setProduct(event.target.value);setVariant('')}}><option value="">All products</option>
          {products.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label>Variant filter<select value={variant} onChange={event => setVariant(event.target.value)}><option value="">All variants</option>
          {products.filter(row => !product || row.id === product).flatMap(row => row.variants.map(option =>
            <option key={row.id + '/' + option.id} value={option.id}>{row.name} · {option.label}</option>))}</select></label>
        <label>Order reference filter<input value={reference} onChange={event => setReference(event.target.value)} /></label>
        <label>Reservation status filter<select value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>
          {[...reservationStates, 'Approaching expiry', 'Unpaid deadline reached', 'Pending verification protection', 'Verified partial payment protection',
            'Expired partial payment · Administrator review', 'Unresolved overpayment protection'].map(value => <option key={value}>{value}</option>)}</select></label>
      </div>
      <DataTable label="Fictional branch stock" columns={['Branch', 'Product and variant', 'On hand', 'Temporary', 'Confirmed', 'Active', 'Available', 'Released', 'Consumed', 'Expired']}
        empty={stock.length ? undefined : 'No stock matches these filters.'}>
        {stock.map(row => <tr key={`${row.branch}/${row.productId}/${row.variantId}`}><td>{row.branch}</td><td>{row.name} · {row.variant}</td>
          {[row.onHand, row.temporary, row.confirmed, row.reserved, row.available, row.released, row.consumed, row.expired].map((value, index) => <td key={index}>{value}</td>)}</tr>)}
      </DataTable>
    </section>
    <section className="panel"><PanelHead title="Reservation orders" />
      {orders.length ? orders.map(row => <WorkplaceOrder key={row.id} row={row} viewer={viewer} />) : <p>No reservations match these filters.</p>}
    </section>
    <TransferWorkspace viewer={viewer} />
    <section className="panel"><PanelHead title="Stock movement history" />
      <DataTable label="Reservation movements" columns={['Order', 'Branch', 'Product and variant', 'State', 'On-hand change', 'Reserved change', 'Manila time', 'Actor and reason']}
        empty={history.length ? undefined : 'No movements match these filters.'}>
        {history.map((row, index) => <tr key={index}><td>{row.order}</td><td>{row.branch}</td><td>{itemLabel({ productId: row.product, variantId: row.variant, quantity: row.quantity })}</td>
          <td>{row.state}</td><td>{row.onHandDelta}</td><td>{row.reservedDelta}</td><td>{orderDate(row.at)}</td><td>{row.actor} · {row.reason}</td></tr>)}
      </DataTable>
    </section>
  </div>
}
