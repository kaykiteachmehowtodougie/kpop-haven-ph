import { campaignDateFields } from './benefits.ts'
import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { DataTable } from '../../admin/components/Workspace'
import { usePurchaseOrders } from '../../admin/purchase-orders/store'
import { useReceipts } from '../../admin/receiving/store'
import { Choice, Entry, field, formatTime, ShipmentFacts, ShipmentFormAction } from '../../admin/shipments/components'
import { useShipments } from '../../admin/shipments/store'
import { usePageTitle } from '../../hooks/usePageTitle'
import { electronicMethods, paymentLabel } from '../payment-preview/model'
import type { Command } from './commands'
import { accountPath, campaignReservations, deadline, eligibleProduct, ownReservations, paymentState, previewCustomers, scopeStatus, shopPath,
  stageOf, statusOf, totalOf, verifiedTotal, versionOf, type Campaign, type Reservation } from './model'
import { choosePreorderCustomer, dispatchPreorder, usePreorderCatalog, usePreorderClock, usePreorderCustomer, usePreorders } from './store'
import { customerAlerts } from './views'
import { ExceptionRequest, pesos, type Save } from './WorkspaceForms'
import './preorders.css'

function CustomerSession() {
  const customer = usePreorderCustomer()
  return customer ? <div className="preorder-actions"><span>Verified fictional account · {customer.name}</span>
    <button className="btn btn-secondary" type="button" onClick={() => choosePreorderCustomer('')}>Sign out of pre-order preview</button></div> :
    <section className="preorder-panel"><h2>Open a verified fictional customer session</h2>
      <p>Use a demonstration account to try reservations and view its history.</p>
      <div className="preorder-actions">{previewCustomers.map(item => <button className="btn btn-secondary" type="button" key={item.id}
        onClick={() => choosePreorderCustomer(item.id)}>Open {item.name} pre-order preview</button>)}</div>
    </section>
}

function ReserveForm({ campaign, save }: { campaign: Campaign; save: (command: Command, key: string) => string | undefined }) {
  const key = useRef(crypto.randomUUID())
  const [confirmed, confirm] = useState(false)
  const version = versionOf(campaign)
  if (confirmed) return <p role="status">Fictional pre-order reserved. <Link to={accountPath}>Open my pre-orders</Link></p>
  return <ShipmentFormAction label="Reserve fictional pre-order" save={data => {
    const branch = version.terms.branches.find(item => item === field(data, 'preorderBranch'))
    const mode = version.terms.modes.find(item => item === field(data, 'preorderMode'))
    if (!branch || !mode || !data.has('acceptTerms')) return 'Choose an eligible branch and fulfillment option and accept the fictional campaign terms.'
    const error = save({ type: 'reserve', id: campaign.id, versionId: version.id, units: field(data, 'reservationUnits'), branch, mode,
      recipient: field(data, 'preorderRecipient'), arrangementRef: field(data, 'arrangementRef') }, key.current)
    if (!error) confirm(true)
    return error
  }}>
    <Entry name="reservationUnits" label="Quantity" value="1" required />
    <Choice name="preorderBranch" label="Fulfillment branch" values={version.terms.branches} />
    <Choice name="preorderMode" label="Fulfillment method" values={version.terms.modes} />
    <Entry name="preorderRecipient" label="Fictional authorized recipient" required />
    <Entry name="arrangementRef" label="Fictional pickup or delivery arrangement reference" required />
    <label><input type="checkbox" name="acceptTerms" required /> Accept the recorded price, payment schedule and fulfillment arrangement</label>
  </ShipmentFormAction>
}

export function PreorderShop() {
  const state = usePreorders()
  const customer = usePreorderCustomer()
  const catalog = usePreorderCatalog()
  const [query, setQuery] = useState('')
  const at = usePreorderClock()
  usePageTitle('Pre-order campaigns')
  const campaigns = state.campaigns.filter(item => ['Open', 'Scheduled'].includes(scopeStatus(item, at)) && eligibleProduct(catalog, item.productId, item.variantId) &&
    [item.reference, versionOf(item).name, item.product, item.artist, item.variant].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <div className="content-section preorder-customer">
    <header className="preorder-heading"><h1>Pre-order campaigns</h1><p>Local campaign preview. Pre-order capacity is separate from current shop inventory.</p>
      <Link className="btn btn-secondary" to={accountPath}>My pre-orders</Link></header>
    <CustomerSession />
    <label>Search campaigns<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
    {!campaigns.length && <p>No eligible campaigns are currently listed.</p>}
    <div className="preorder-list">{campaigns.map(campaign => {
      const { terms, name, description } = versionOf(campaign)
      const window = scopeStatus(campaign, at)
      const available = terms.cap - totalOf(campaignReservations(state, campaign.id), row => row.units)
      return <article className="preorder-panel preorder-card" key={campaign.id}>
        {campaign.image && <img src={campaign.image} alt={campaign.product + ' · ' + campaign.variant} loading="lazy" />}
        <div><h2>{name}</h2><p>{campaign.product} · {campaign.variant} · {campaign.artist}</p><p>{description}</p>
          <ShipmentFacts values={[[ 'Campaign reference', campaign.reference ], ['Availability', window === 'Scheduled' ? 'Scheduled' : available ? String(available) + ' reservable' : 'Fully reserved'],
            ['Price per unit', pesos(terms.price)], ['Opening and closing (Manila)', formatTime(terms.opens) + ' / ' + formatTime(terms.closes)],
            ...campaignDateFields.map(([key, label]): [string, string] => [label, terms.dates?.[key] || 'Unrecorded']),
            ['Supplier fulfillment estimate', terms.supplierDay || 'Awaiting an estimate'], ['Estimated customer fulfillment', terms.fulfillFrom + ' through ' + terms.fulfillThrough],
            ['Payment', terms.arrangement === 'Down payment' ? pesos(terms.down) + ' initial per unit' : 'Full payment'], ['Initial deadline', formatTime(terms.initialDeadline)],
            ['Remaining balance deadline', terms.balanceDeadline ? formatTime(terms.balanceDeadline) : 'Full payment schedule'], ['Terms reference', terms.policy]]} />
          <Benefits terms={terms} />
          <p>Pre-orders are non-refundable once placed, subject to applicable requirements and approved exception review.</p>
          {customer && window === 'Open' && available > 0n && <ReserveForm key={campaign.id + ':' + versionOf(campaign).id} campaign={campaign} save={(command, key) => {
            const result = dispatchPreorder(command, { actor: customer, expected: state.events.length, orders: [], shipments: [], receipts: [] }, key)
            return 'error' in result ? result.error : undefined
          }} />}</div>
      </article>
    })}</div>
  </div>
}

function Benefits({ terms }: { terms: import('./model.ts').Terms }) {
  const visible = (terms.benefits ?? []).filter(row => row.status !== 'Draft')
  if (!visible.length) return null
  return <section aria-label="Campaign benefits"><h3>Campaign benefits</h3>
    <p>Benefits are subject to confirmed eligibility and availability. Reservations do not allocate benefits.</p>
    <ul>{visible.map(row => <li key={row.order}>
      <strong>{row.name}</strong> · {row.kind} · {row.status}
      <p>{row.description} Eligibility: {row.eligibility}. {row.quantity ? 'Documented quantity: ' + row.quantity + '.' : 'Quantity unconfirmed.'}</p>
      <p>Benefit window (Manila) {formatTime(row.from)} through {formatTime(row.through)}</p>
    </li>)}</ul>
  </section>
}

function CustomerReservation({ row, save, reference, at }: { row: Reservation; reference: string; save: Save; at: string }) {
  const paid = verifiedTotal(row)
  const stage = stageOf(row)
  const active = statusOf(row) === 'Reserved'
  return <article className="preorder-panel">
    <h2>{row.reference}</h2>
    <ShipmentFacts values={[[ 'Campaign', reference ], ['Quantity · accepted unit price', row.units + ' · ' + pesos(row.terms.price)], ['Reserved (Manila)', formatTime(row.at)],
      ['Original amount', pesos(row.total)], ['Required initial amount', pesos(row.initial)], ['Verified payments', pesos(paid)], ['Outstanding balance', pesos(row.total - paid)],
      ['Payment status', paymentState(row, at)], ['Applicable deadline', formatTime(deadline(row, stage))], ['Accepted terms', row.terms.policy],
      ['Estimated fulfillment', row.terms.fulfillFrom + ' through ' + row.terms.fulfillThrough], ['Accepted arrangement', row.branch + ' · ' + row.mode + ' · ' + row.arrangementRef],
      ['Status', statusOf(row)]]} />
    <p>Official release date at reservation: {row.terms.dates?.official || 'Unrecorded'}</p>
    <Benefits terms={row.terms} />
    <DataTable label="My pre-order payment evidence" columns={['Reference', 'Amount', 'Status', 'Review']}
      empty={!row.evidence.length ? 'No evidence submitted.' : undefined}>
      {row.evidence.map(item => <tr key={item.id}><td>{item.reference} · {paymentLabel(item.method)}</td><td>{pesos(item.amount)}</td><td>{item.state}</td>
        <td>{item.decision?.reason ?? 'Waiting for review'}</td></tr>)}
    </DataTable>
    {active && paid < row.total && at < deadline(row, stage) && !row.evidence.some(item => item.state === 'Pending') && <ShipmentFormAction label="Submit fictional pre-order payment evidence"
      reset success="Fictional payment evidence submitted for verification." save={data => save({ type: 'proof', id: row.id,
        method: field(data, 'preorderMethod'), reference: field(data, 'preorderPaymentRef'), amount: field(data, 'preorderAmount'), document: field(data, 'preorderDocument') })}>
      <Choice name="preorderMethod" label="Electronic method" values={electronicMethods}
        display={method => paymentLabel(electronicMethods.find(item => item === method)!)} />
      <Entry name="preorderPaymentRef" label="Fictional transaction reference" required />
      <Entry name="preorderAmount" label="Payment amount PHP" required />
      <Entry name="preorderDocument" label="Fictional evidence reference" required />
    </ShipmentFormAction>}
    {!!row.extensions.length && <ul>{row.extensions.map(item => <li key={item.id}>{item.stage} payment extension to {formatTime(item.until)}</li>)}</ul>}
    {!!row.progress.length && <section><h3>Fulfillment tracking</h3><ul>{row.progress.map(item => <li key={item.id}>{item.status} · {item.reference} · {formatTime(item.at)}</li>)}</ul></section>}
    {row.reviews.map(item => <p key={item.id}>{item.category} · {item.outcome ?? 'Awaiting review'}</p>)}
    {(active || statusOf(row) === 'Ready') && !row.reviews.some(item => !item.outcome) && <ExceptionRequest row={row} save={save} />}
  </article>
}

export function PreorderAccount() {
  const state = usePreorders()
  const customer = usePreorderCustomer()
  const orders = usePurchaseOrders()
  const shipments = useShipments()
  const receipts = useReceipts()
  const { id } = useParams()
  const at = usePreorderClock()
  usePageTitle('My pre-orders')
  const rows = ownReservations(state, customer)
  const detail = rows.find(item => item.id === id)
  const alerts = customerAlerts(state, customer, { orders, shipments, receipts, at })
  const save: Save = command => {
    const result = dispatchPreorder(command, { actor: customer, expected: state.events.length, orders, shipments, receipts })
    if ('error' in result) return result.error
  }
  return <section className="preorder-customer">
    <header className="preorder-heading"><h2>My pre-orders</h2><Link to={shopPath}>Browse campaigns</Link>{id && <p><Link to={accountPath}>Back to pre-order history</Link></p>}</header>
    <CustomerSession />
    {!customer ? <p>Pre-order history requires a verified fictional customer session.</p> : id && !detail ? <p>Pre-order unavailable for this account.</p> : id && detail ?
      <CustomerReservation key={detail.id} row={detail} reference={state.campaigns.find(item => item.id === detail.campaignId)?.reference ?? ''} at={at} save={save} /> :
      <DataTable label="My pre-order reservations" columns={['Reservation', 'Campaign and variant', 'Status', 'Balance']}
        empty={!rows.length ? 'No fictional pre-orders for this account.' : undefined}>
        {rows.map(item => { const campaign = state.campaigns.find(row => row.id === item.campaignId)!; return <tr key={item.id}>
          <td><Link to={accountPath + '/' + item.id}>{item.reference}</Link></td><td>{campaign.reference} · {campaign.variant}</td>
          <td>{statusOf(item)} · {paymentState(item, at)}</td><td>{pesos(item.total - verifiedTotal(item))}</td></tr> })}
      </DataTable>}
    {!!alerts.length && <details><summary>In-app and email notification previews</summary>
      <ul>{alerts.map(item => <li key={item.id}>{item.kind} · {item.at.length > 10 ? formatTime(item.at) : item.at}</li>)}</ul>
    </details>}
  </section>
}
