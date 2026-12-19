import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { branches } from '../../admin/model'
import { useAdmin } from '../../admin/context'
import { DataTable, PageHeading, PanelHead } from '../../admin/components/Workspace'
import { usePageTitle } from '../../hooks/usePageTitle'
import { destinations } from '../delivery/fixtures'
import { orderDate, amountInCentavos } from '../orders/orderRules'
import { pesos, type Viewer } from '../payment-preview/model'
import { stockFixtures } from '../reservations/model'
import { usePreviewAction } from '../reservations/usePreviewAction'
import { manilaDay } from '../support/calendar'
import { sampleOrderOwner, useCustomerPreview } from '../checkout/customer-preview'
import { claimStates, reasons, responsibility, states, variantKey, type Responsibility, type Reason, type ClaimState } from './model'
import { deliveryExceptions as preview } from './preview'
import { supportTopics, type Command } from './service'
import './exceptions.css'

type Row = ReturnType<typeof preview.operations>[number]
const read = (data: FormData, name: string) => String(data.get(name) ?? '')
const cents = (data: FormData, name: string) => amountInCentavos(read(data, name) || '0')
const number = (data: FormData, name: string) => Number(read(data, name) || '0')
const labelFor = (product: string, variant: string) => {
  const row = stockFixtures.find(item => item.productId === product && item.variantId === variant)
  return row ? `${row.name} · ${row.variant}` : `${product} · ${variant}`
}

function Field({ name, label, type = 'text', required = true }: { name: string; label: string; type?: string; required?: boolean }) {
  return <label>{label}<input name={name} type={type} required={required} {...(type === 'number' ? {
    min: '0', step: /cost|amount|cod/i.test(name) ? '0.01' : '1',
  } : { maxLength: 300 })} /></label>
}

function Select({ name, label, options }: { name: string; label: string; options: readonly (string | { id: string; name: string })[] }) {
  return <label>{label}<select name={name} required>
    {options.map(option => typeof option === 'string' ? <option key={option}>{option}</option> : <option key={option.id} value={option.id}>{option.name}</option>)}
  </select></label>
}

function Operation({ viewer, id, button, children, command }: { viewer: Viewer; id: string; button: string; children?: ReactNode;
  command: (data: FormData, key: string) => Command }) {
  const { run, busy, feedback } = usePreviewAction()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    void run(() => {
      preview.act(viewer, id, command(new FormData(form), crypto.randomUUID()))
      form.reset()
      return 'Fictional action recorded.'
    })
  }
  return <form className="exception-action" onSubmit={submit}>
    <div className="exception-fields">{children}</div>
    <button className={viewer.role === 'customer' ? 'btn btn-secondary' : 'row-action'} type="submit" disabled={busy}>{button}</button>{feedback}
  </form>
}

const note = <Field name="note" label="Review or action note" />
const evidence = <Field name="evidence" label="Fictional evidence reference (DEMO-)" />
const options = Object.entries(reasons).map(([id, name]) => ({ id, name }))

function CarrierActions({ row, viewer }: { row: Row; viewer: Viewer }) {
  const id = row.source.order
  const fields = { id, viewer }
  const attemptOpen = !row.deliveryAt && (!row.state || row.state === 'redelivery' && row.redelivery?.approved)
  const canReview = row.state && row.state !== 'resolved'
  return <section className="panel">
    <PanelHead title="Delivery attempts and responsibility" />
    {attemptOpen && <>
      <details><summary>Record failed delivery attempt</summary>
        <Operation {...fields} button="Record attempt" command={(data, key) => ({ kind: 'attempt', key, reference: read(data, 'reference'),
          reason: read(data, 'reason') as Reason, explanation: read(data, 'note'), evidence: read(data, 'evidence'),
          courierReference: read(data, 'courier'), communication: read(data, 'communication'), next: read(data, 'next'),
          at: read(data, 'attempt-time') ? `${read(data, 'attempt-time')}:00+08:00` : undefined })}>
          <Field name="reference" label="Attempt reference (DEMO-)" /><Select name="reason" label="Reported reason" options={options} />
          <Field name="attempt-time" label="Attempt time (Manila, optional)" type="datetime-local" required={false} />
          <Field name="note" label="Explanation (required for Other)" required={false} />{evidence}
          <Field name="courier" label="Fictional courier incident reference (DEMO-)" />
          <Field name="communication" label="Customer communication note" /><Field name="next" label="Proposed next action" />
        </Operation>
      </details>
      <details><summary>Record delivery confirmation</summary>
        <Operation {...fields} button="Confirm fictional delivery" command={(data, key) => ({ kind: 'delivered', key, recipient: read(data, 'recipient'),
          authorized: data.has('authorized'), method: read(data, 'method'), evidence: read(data, 'evidence'),
          courierReference: read(data, 'courier'), cod: cents(data, 'cod'), receipt: read(data, 'receipt') })}>
          <Field name="recipient" label="Fictional authorized recipient" />
          <Select name="method" label="Confirmation method" options={['Recipient acknowledgment', 'Courier handoff confirmation']} />
          <label><input type="checkbox" name="authorized" required /> Recipient authorization verified</label>
          <Field name="courier" label="Fictional courier confirmation reference (DEMO-)" />{evidence}
          {row.source.cod && <><Field name="cod" label="COD collected (PHP, leave blank if uncollected)" type="number" required={false} />
            <Field name="receipt" label="Fictional COD receipt (DEMO-, required when collected)" required={false} /></>}
        </Operation>
      </details>
    </>}
    <DataTable label="Delivery attempt history" columns={['Attempt', 'Manila time', 'Provider and tracking', 'Outcome / reported reason', 'Evidence / courier reference', 'Communication / next action']}
      empty={row.attempts.length ? undefined : 'No attempts recorded.'}>
      {row.attempts.map(item => <tr key={item.reference}><td>{item.number} · {item.reference}</td><td>{orderDate(item.at)}</td>
        <td>{item.provider} · {item.tracking}</td><td>{item.outcome}{item.classification && ` · ${reasons[item.classification]}`}
          {item.recipient && <p>{item.method} · {item.recipient} · authorized</p>}</td>
        <td>{item.evidence} · {item.courierReference} · {item.actor}</td><td>{item.communication} · {item.next}</td></tr>)}
    </DataTable>
    {(row.state === 'failed' || row.state === 'redelivery') && <Operation {...fields} button="Open investigation"
      command={(data, key) => ({ kind: 'investigate', key, note: read(data, 'note') })}>{note}</Operation>}
    {canReview && <details><summary>Review or recommend responsibility</summary>
      <Operation {...fields} button={viewer.role === 'admin' ? 'Save responsibility decision' : 'Send responsibility recommendation'}
        command={(data, key) => ({ kind: viewer.role === 'admin' ? 'assess' : 'recommend', key, value: read(data, 'responsibility') as Responsibility,
          note: read(data, 'note'), evidence: read(data, 'evidence') })}>
        <Select name="responsibility" label="Responsibility classification" options={responsibility} />{note}{evidence}
      </Operation>
    </details>}
    {row.assessment && <p>Reviewed responsibility · {row.assessment.value} · {row.assessment.event.reason}</p>}
    {row.defect && <p>Customer merchandise concern · {reasons[row.defect.reason]} · {row.defect.evidence} · {row.defect.reviewed ? 'Evidence reviewed' : 'Awaiting evidence review'}</p>}
    {viewer.role === 'admin' && row.state === 'investigation' && row.defect && !row.defect.reviewed &&
      <Operation {...fields} button="Attest timely unboxing evidence" command={(data, key) => ({ kind: 'review-defect', key,
        note: read(data, 'note'), evidence: read(data, 'evidence') })}>{note}{evidence}</Operation>}
  </section>
}

function MovementActions({ row, viewer }: { row: Row; viewer: Viewer }) {
  const fields = { id: row.source.order, viewer }
  const shipment = row.returnShipment
  const providers = row.providers
  const lines = shipment?.lines.map(line => ({ id: variantKey(line), name: labelFor(line.productId, line.variantId) })) ?? []
  return <section className="panel">
    <PanelHead title="Redelivery, return shipping and inspection" />
    {row.customerInfo && <p>Customer confirmed {destinations.find(item => item.id === row.customerInfo?.destination)?.city} and the fictional recipient {row.customerInfo.recipient}.</p>}
    {row.state === 'investigation' && row.customerInfo && !row.deliveryAt && <details><summary>Propose redelivery</summary>
      <Operation {...fields} button="Propose redelivery" command={(data, key) => ({ kind: 'redelivery', key,
        provider: read(data, 'provider'), tracking: read(data, 'tracking'), cost: cents(data, 'cost'), note: read(data, 'note') })}>
        <Select name="provider" label="Eligible redelivery service" options={providers} /><Field name="tracking" label="Fictional redelivery tracking (DEMO-)" />
        <Field name="cost" label="Proposed redelivery cost (PHP)" type="number" />{note}
      </Operation>
    </details>}
    {row.redelivery && <p>Redelivery · {row.redelivery.provider} · {row.redelivery.tracking} · Proposal {pesos(row.redelivery.cost)} · {row.redelivery.approved ? 'Approved for preview' : 'Awaiting approval'}</p>}
    {row.redeliveryHistory.length > 1 && <details><summary>Redelivery proposal history</summary><ul>{row.redeliveryHistory.map((item, index) =>
      <li key={index}>{item.provider} · {item.tracking} · {pesos(item.cost)} · {orderDate(item.event.at)} · {item.event.reason}</li>)}</ul></details>}
    {viewer.role === 'admin' && row.state === 'redelivery' && !row.redelivery?.approved &&
      <Operation {...fields} button="Approve redelivery preview" command={(data, key) => ({ kind: 'approve-redelivery', key,
        note: read(data, 'note'), evidence: read(data, 'evidence') })}>{note}{evidence}</Operation>}
    {viewer.role === 'admin' && !shipment && row.state && ['failed', 'investigation', 'redelivery'].includes(row.state) && <details><summary>Authorize return to sender</summary>
      <Operation {...fields} button="Request return to sender" command={(data, key) => ({ kind: 'return', key,
        provider: read(data, 'provider'), tracking: read(data, 'tracking'), note: read(data, 'note'),
        manifest: row.source.lines.flatMap((line, index) => { const quantity = number(data, 'return-' + index); return quantity ? [{ ...line, quantity }] : [] }) })}>
        <Select name="provider" label="Eligible return service" options={providers} /><Field name="tracking" label="Fictional return tracking (DEMO-)" />
        {row.source.lines.map((line, index) => <label key={variantKey(line)}>{labelFor(line.productId, line.variantId)} return quantity
          <input name={'return-' + index} type="number" min="0" step="1" max={line.quantity} defaultValue={line.quantity} required /></label>)}{note}
      </Operation>
    </details>}
    {shipment && <p>{shipment.reference} · {shipment.provider} · {shipment.tracking} → {shipment.branch}
      {shipment.dispatch && ` · Dispatched ${orderDate(shipment.dispatch)} Manila`}</p>}
    {row.state === 'requested' && <Operation {...fields} button="Record return dispatch" command={(data, key) => ({ kind: 'return-dispatch', key, note: read(data, 'note'), evidence: read(data, 'evidence') })}>{note}{evidence}</Operation>}
    {row.state === 'returning' && <>
      <details><summary>Record return transit update</summary><Operation {...fields} button="Save transit update"
        command={(data, key) => ({ kind: 'return-transit', key, note: read(data, 'note'), evidence: read(data, 'evidence') })}>{note}{evidence}</Operation></details>
      <details><summary>Record branch receipt</summary><Operation {...fields} button="Record return receipt"
        command={(data, key) => ({ kind: 'receive', key, line: read(data, 'line'), received: number(data, 'received'), missing: number(data, 'missing'),
          note: read(data, 'note'), evidence: read(data, 'evidence') })}>
        <Select name="line" label="Received product and variant" options={lines} /><Field name="received" label="Physically received units" type="number" />
        <Field name="missing" label="Missing units under investigation" type="number" />{note}{evidence}
      </Operation></details>
    </>}
    {row.state === 'received' && <details><summary>Inspect returned merchandise</summary><Operation {...fields} button="Record merchandise inspection"
      command={(data, key) => ({ kind: 'inspect', key, line: read(data, 'line'), accepted: number(data, 'accepted'), damaged: number(data, 'damaged'),
        rejected: number(data, 'rejected'), condition: read(data, 'condition'), note: read(data, 'note'), evidence: read(data, 'evidence') })}>
      <Select name="line" label="Inspected product and variant" options={lines} /><Field name="condition" label="Merchandise condition" />
      <Field name="accepted" label="Accepted units" type="number" /><Field name="damaged" label="Damaged units" type="number" />
      <Field name="rejected" label="Rejected units" type="number" />{note}{evidence}
    </Operation></details>}
    {viewer.role === 'admin' && row.state === 'resolution' && row.custody.some(line => line.held > 0) &&
      <Operation {...fields} button="Approve inspected restock" command={(data, key) => ({ kind: 'restock', key, note: read(data, 'note'), evidence: read(data, 'evidence') })}>{note}{evidence}</Operation>}
    <DataTable label="Return custody and inventory conservation" columns={['Product and variant', 'Dispatched', 'Original shipment / handed to customer', 'Return transit', 'Awaiting inspection', 'Accepted held', 'Quarantined', 'Missing', 'Restocked', 'Difference']}>
      {row.custody.map(line => <tr key={variantKey(line)}><td>{labelFor(line.productId, line.variantId)}</td>
        {[line.quantity, line.outbound, line.transit, line.awaiting, line.held, line.quarantine, line.missing, line.restored, line.difference].map((value, index) => <td key={index}>{value}</td>)}</tr>)}
    </DataTable>
    {shipment && <details><summary>Return receiving and inspection history</summary>
      <ul>{shipment.receipts.map((item, index) => <li key={'r' + index}>{item.line} · {item.received} received · {item.missing} missing · {item.event.actor} · {orderDate(item.event.at)} · {item.event.reason} · {item.event.evidence}</li>)}
        {shipment.inspections.map((item, index) => <li key={'i' + index}>{item.line} · {item.condition} · {item.accepted} accepted · {item.damaged} damaged · {item.rejected} rejected · {item.event.actor} · {orderDate(item.event.at)} · {item.event.reason} · {item.event.evidence}</li>)}</ul>
    </details>}
  </section>
}

const costLabels = {
  originalCourier: 'Actual original courier cost', redelivery: 'Proposed redelivery cost', returns: 'Proposed return shipping cost',
  absorbed: 'Business-absorbed expense', customer: 'Potential customer responsibility', recovery: 'Potential courier recovery',
} as const
const costKeys = Object.keys(costLabels) as (keyof typeof costLabels)[]

function FinancialActions({ row, viewer }: { row: Row; viewer: Viewer }) {
  const fields = { id: row.source.order, viewer }
  const source = row.source
  const isAdmin = viewer.role === 'admin'
  return <section className="panel">
    <PanelHead title="Financial review and courier claims" description="Cost proposals, claims and funding reviews are fictional. The accepted customer quote stays fixed." />
    <p>Shipping rule version {source.quote.version} · Original customer shipping charge {pesos(source.quote.shipping)} · Original shipping discount {pesos(source.quote.waiver)}</p>
    <p>Verified electronic {pesos(source.electronic)} · Applied wallet {pesos(source.wallet)} · {source.cod
      ? `COD collected ${pesos(row.codReceipt?.amount ?? 0)} · Uncollected ${pesos(row.codReceipt ? 0 : source.quote.total)}` : 'Electronic or wallet tender'}</p>
    {source.protectedPayment && <p>Verified partial or unresolved payment is protected for Finance review.</p>}
    {row.costs && <dl className="exception-fields">{costKeys.map(key => <div key={key}><dt>{costLabels[key]}</dt><dd>{pesos(row.costs!.values[key])}</dd></div>)}</dl>}
    {row.costHistory.length > 1 && <details><summary>Cost proposal history</summary><ul>{row.costHistory.map((item, index) => <li key={index}>
      {orderDate(item.event.at)} · {item.event.reason} · {costKeys.map(key => `${costLabels[key]} ${pesos(item.values[key])}`).join(' · ')}
    </li>)}</ul></details>}
    {isAdmin && row.assessment && row.state && !['failed', 'resolved'].includes(row.state) && <details><summary>Review separated cost proposals</summary>
      <Operation {...fields} button="Record cost review" command={(data, key) => ({ kind: 'costs', key,
        values: { originalCourier: cents(data, 'cost-originalCourier'), redelivery: cents(data, 'cost-redelivery'), returns: cents(data, 'cost-returns'),
          absorbed: cents(data, 'cost-absorbed'), customer: cents(data, 'cost-customer'), recovery: cents(data, 'cost-recovery') },
        note: read(data, 'note'), evidence: read(data, 'evidence') })}>
        {costKeys.map(key => <Field name={'cost-' + key} label={costLabels[key] + ' (PHP)'} type="number" required={false} key={key} />)}{note}{evidence}
      </Operation>
    </details>}
    {row.financial && <p>{row.financial.kind} requested with consent · {pesos(row.financial.amount)} · {row.financial.approval ? 'Approved proposal, no posting' : 'Awaiting Finance and Administrator review'}</p>}
    {isAdmin && row.state === 'resolution' && row.financial && !row.financial.approval &&
      <Operation {...fields} button="Approve financial proposal only" command={(data, key) => ({ kind: 'approve-financial', key, note: read(data, 'note'), evidence: read(data, 'evidence') })}>{note}{evidence}</Operation>}
    {row.reported && !row.claim && <details><summary>Draft courier claim</summary>
      <Operation {...fields} button="Save draft claim" command={(data, key) => ({ kind: 'claim', key,
        amount: cents(data, 'amount'), note: read(data, 'note'), evidence: read(data, 'evidence') })}>
        <Field name="amount" label="Claimed amount (PHP)" type="number" />{note}{evidence}
      </Operation>
    </details>}
    {row.claim && <>
      <p>{row.claim.reference} · {row.claim.provider} · {row.claim.status} · Claimed {pesos(row.claim.amount)} · No proceeds recorded
        {row.claim.submitted && ` · Submitted ${orderDate(row.claim.submitted)} Manila`}</p>
      <details><summary>Claim investigation history</summary><ul>{row.claim.events.map((item, index) => <li key={index}>
        {orderDate(item.at)} · {item.actor} · {item.action} · {item.reason} · {item.evidence}
      </li>)}</ul></details>
      {isAdmin && row.claim.status !== 'Resolved' && <Operation {...fields} button="Record claim decision" command={(data, key) => ({
        kind: 'claim-transition', key, status: read(data, 'claimStatus') as ClaimState, note: read(data, 'note'), evidence: read(data, 'evidence') })}>
        <Select name="claimStatus" label="Proposed claim status" options={claimStates} />{note}{evidence}
      </Operation>}
    </>}
    {isAdmin && row.state === 'investigation' && row.assessment && !row.returnShipment &&
      <Operation {...fields} button="Open resolution review" command={(data, key) => ({ kind: 'send-resolution', key, note: read(data, 'note') })}>{note}</Operation>}
    {isAdmin && row.state === 'resolution' && <Operation {...fields} button="Resolve operational exception"
      command={(data, key) => ({ kind: 'resolve', key, note: read(data, 'note') })}>{note}</Operation>}
  </section>
}

export function DeliveryExceptionWorkspace() {
  const { role, preview: workspace } = useAdmin()
  const [search] = useSearchParams()
  const staff = workspace?.actor?.branch ?? 'Talisay'
  const viewer: Viewer = role === 'admin' ? { role } : { role, branch: staff }
  const [branch, setBranch] = useState('')
  const [provider, setProvider] = useState('')
  const [reason, setReason] = useState('')
  const [status, setStatus] = useState('')
  const [assessed, setAssessed] = useState('')
  const [date, setDate] = useState('')
  const [selected, setSelected] = useState(search.get('order') ?? '')
  useSyncExternalStore(preview.subscribe, preview.revision)
  const rows = preview.operations(viewer)
  const allProviders = [...new Set(rows.flatMap(row => [row.source.quote.courier.name, ...row.attempts.map(attempt => attempt.provider)]))]
  const filtered = rows.filter(row => (!branch || branch === row.source.branch) && (!provider || row.source.quote.courier.name === provider || row.attempts.some(attempt => attempt.provider === provider)) &&
    (!reason || reason === row.reported || row.attempts.some(attempt => attempt.classification === reason)) &&
    (!status || status === (row.state ?? 'open')) && (!assessed || assessed === (row.assessment?.value ?? 'Pending')) &&
    (!date || row.attempts.some(attempt => manilaDay(attempt.at) === date) || manilaDay(row.source.dispatchedAt) === date || row.events.some(item => manilaDay(item.at) === date)))
  const row = filtered.find(item => item.source.order === selected) ?? filtered[0]
  const metrics = [
    ['Failed attempts', filtered.reduce((sum, item) => sum + item.attempts.filter(attempt => attempt.outcome === 'failed').length, 0)],
    ['Open exceptions', filtered.filter(item => item.state && item.state !== 'resolved').length],
    ['Redelivery pending', filtered.filter(item => item.state === 'redelivery').length],
    ['Returns in transit', filtered.filter(item => item.state === 'returning').length],
    ['Awaiting inspection', filtered.filter(item => item.state === 'received').length],
    ['Responsibility pending', filtered.filter(item => item.state && item.state !== 'resolved' && !item.assessment).length],
    ['Financial review pending', filtered.filter(item => item.financial && !item.financial.approval || item.source.protectedPayment).length],
    ['Courier claims', filtered.filter(item => item.claim).length], ['Resolved', filtered.filter(item => item.state === 'resolved').length],
  ] as const
  return <div className="exception-preview">
    <PageHeading title="Delivery exceptions" description="Fictional delivery attempts, redelivery, inspected returns and financial review." />
    <p><Link to="/delivery-exceptions">Open customer delivery tracking preview</Link></p>
    {role === 'staff' && <Link to="/admin/login?next=%2Fadmin%2Fdelivery-exceptions">Sign in to another Staff workspace</Link>}
    <section className="panel">
      <PanelHead title="Delivery and return queue" />
      <div className="exception-fields">
        {role === 'admin' && <label>Branch filter<select value={branch} onChange={event => setBranch(event.target.value)}><option value="">All branches</option>{branches.map(value => <option key={value}>{value}</option>)}</select></label>}
        <label>Manila date filter<input type="date" value={date} onChange={event => setDate(event.target.value)} /></label>
        <label>Provider filter<select value={provider} onChange={event => setProvider(event.target.value)}><option value="">All providers</option>{allProviders.map(value => <option key={value}>{value}</option>)}</select></label>
        <label>Reported reason filter<select value={reason} onChange={event => setReason(event.target.value)}><option value="">All reasons</option>{options.map(value => <option key={value.id} value={value.id}>{value.name}</option>)}</select></label>
        <label>Responsibility filter<select value={assessed} onChange={event => setAssessed(event.target.value)}><option value="">All assessments</option>{['Pending', ...responsibility].map(value => <option key={value}>{value}</option>)}</select></label>
        <label>Exception status filter<select value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option><option value="open">Original shipment</option>{Object.entries(states).map(([id, value]) => <option key={id} value={id}>{value}</option>)}</select></label>
      </div>
      <dl className="exception-fields exception-counts">{metrics.map(([title, value]) => <div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}</dl>
      {row ? <label>Delivery order<select name="delivery-order" value={row.source.order} onChange={event => setSelected(event.target.value)}>
        {filtered.map(item => <option key={item.source.order} value={item.source.order}>{item.source.order} · {item.source.branch} · {item.state ? states[item.state] : 'Original shipment'}</option>)}</select></label>
        : <p role="status">No deliveries match this view.</p>}
    </section>
    {row && <div key={row.source.order} className="exception-detail">
      <h2>{row.source.order} · {row.source.shipment}</h2>
      <p>{row.source.branch} · {row.source.quote.courier.name} · {row.source.tracking} · {row.state ? states[row.state] : row.deliveryAt ? 'Delivery recorded' : 'Dispatched'}</p>
      <CarrierActions row={row} viewer={viewer} /><MovementActions row={row} viewer={viewer} /><FinancialActions row={row} viewer={viewer} />
      <section className="panel"><PanelHead title="Operational audit and linked support" />
        {row.tickets.length ? <ul>{row.tickets.map(ticket => <li key={ticket.id}>{ticket.id} · {ticket.category} · <Link to="/admin/support">Support workspace</Link></li>)}</ul> : <p>No linked support tickets.</p>}
        <ul>{row.events.map((item, index) => <li key={index}>{orderDate(item.at)} · {item.actor} · {item.action} · {item.reason} · {item.evidence}</li>)}</ul>
      </section>
    </div>}
    {role === 'admin' && <section className="panel">
      <PanelHead title="COD reconciliation preview" description="Only recorded COD collection evidence appears here. Existing electronic reconciliation keeps its separate source basis." />
      <DataTable label="Confirmed fictional COD collections" columns={['Order', 'Receipt reference', 'Manila time', 'Collected']} empty={preview.cashFacts(viewer).length ? undefined : 'No fictional COD collections recorded.'}>
        {preview.cashFacts(viewer).map(item => <tr key={item.reference}><td>{item.order}</td><td>{item.reference}</td><td>{orderDate(item.at)}</td><td>{pesos(item.amount)}</td></tr>)}
      </DataTable>
      <p><Link to="/admin/reconciliation">Open electronic reconciliation preview</Link></p>
    </section>}
  </div>
}

export function CustomerDeliveryExceptions() {
  usePageTitle('Delivery issue tracking preview')
  const [search] = useSearchParams()
  const customer = useCustomerPreview()
  const [selected, setSelected] = useState(search.get('order') ?? '')
  const viewer: Viewer = { role: 'customer', id: customer?.id ?? '' }
  const { run, busy, feedback } = usePreviewAction()
  useSyncExternalStore(preview.subscribe, preview.revision)
  const rows = preview.tracking(viewer)
  const row = rows.find(item => item.order === selected) ?? (!selected ? rows[0] : undefined)
  function support(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void run(async () => `Support ticket ${await preview.openSupport(viewer, id, read(data, 'topic') as typeof supportTopics[number], read(data, 'description'))} linked.`)
  }
  return <div className="content-section exception-preview">
    <div className="checkout-title"><h1>Delivery issue tracking</h1><p>Fictional orders and notifications. Use sample information only.</p></div>
    <p><Link to="/track-order">Back to order tracking</Link> · <Link to="/admin/delivery-exceptions">Open delivery exception workspace</Link></p>
    <section className="form-card"><div className="exception-fields">
        <p>Verified fictional customer · {customer?.name} <Link to="/login?next=%2Fdelivery-exceptions">Change customer</Link></p>
      <label>My delivery order<select name="tracked-exception" value={row?.order ?? ''} onChange={event => setSelected(event.target.value)}>
        <option value="">Choose your order</option>{rows.map(item => <option key={item.order}>{item.order}</option>)}</select></label>
    </div></section>
    {row ? <section className="form-card" key={row.order}>
      <h2>{row.order}</h2><p role="status">{row.status}</p>
      {row.updates.length > 0 && <details><summary>In-app and fictional email updates</summary>
        <ol>{row.updates.map((item, index) => <li key={index}>{orderDate(item.at)} Manila · {item.text}
          <p>Email preview · {item.text}</p></li>)}</ol>
      </details>}
      {(row.state === 'failed' || row.state === 'investigation') && !row.delivered && <Operation viewer={viewer} id={row.order} button="Confirm redelivery details"
        command={(data, key) => ({ kind: 'address', key, destination: read(data, 'destination'), recipient: read(data, 'recipient') })}>
        <Select name="destination" label="Fictional delivery address" options={destinations.map(item => ({ id: item.id, name: `${item.city}, ${item.province}` }))} />
        <Field name="recipient" label="Fictional authorized recipient" />
      </Operation>}
      {row.delivered && !row.defectSubmitted && row.state !== 'resolved' && <details><summary>Report a merchandise concern</summary>
        <Operation viewer={viewer} id={row.order} button="Submit merchandise concern" command={(data, key) => ({ kind: 'defect', key,
          reason: read(data, 'defect') as 'damage' | 'incorrect' | 'missing', note: read(data, 'note'), evidence: read(data, 'evidence') })}>
          <Select name="defect" label="Merchandise concern" options={options.filter(item => ['damage', 'incorrect', 'missing'].includes(item.id))} />
          <Field name="evidence" label="Fictional unboxing video reference (DEMO-VIDEO-)" />{note}
        </Operation>
      </details>}
      {row.state === 'resolution' && !row.financialRequested && <details><summary>Request refund or store credit review</summary>
        <Operation viewer={viewer} id={row.order} button="Request financial review" command={(data, key) => ({ kind: 'financial-request', key,
          resolution: read(data, 'resolution') === 'refund' ? 'refund' : 'store credit', amount: cents(data, 'amount'), consent: data.has('consent') })}>
          <Select name="resolution" label="Requested resolution" options={['refund', 'store credit']} /><Field name="amount" label="Proposed amount (PHP)" type="number" />
          <label><input type="checkbox" name="consent" required /> I consent to a fictional review of this request</label>
        </Operation>
      </details>}
      <details><summary>Contact support about this order</summary>
        <form className="exception-action" onSubmit={event => support(event, row.order)}>
          <div className="exception-fields"><Select name="topic" label="Delivery concern" options={supportTopics} /><Field name="description" label="Fictional description" /></div>
          <button type="submit" className="btn btn-secondary" disabled={busy}>Create linked support ticket</button>
        </form>
        {feedback}
      </details>
      {row.tickets.map(ticket => <p key={ticket.id}>{ticket.category} · {ticket.id} {customer?.id === sampleOrderOwner && <Link to={'/account/support/' + ticket.id}>Open ticket</Link>}</p>)}
    </section> : <p role="status">This delivery is unavailable in your customer preview.</p>}
  </div>
}
