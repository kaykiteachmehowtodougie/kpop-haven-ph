import { useState, type FormEvent } from 'react'
import { DataTable, PanelHead } from '../../admin/components/Workspace'
import { orderDate } from '../orders/orderRules'
import type { Viewer } from '../payment-preview/model'
import { stockFixtures, type Line } from './model'
import { reservationPreview } from './service'
import { outstanding, type Intake, type Transfer } from './transfers'
import { usePreviewAction } from './usePreviewAction'

const productLabel = (line: Pick<Line, 'productId' | 'variantId'>) => {
  const fixture = stockFixtures.find(row => row.productId === line.productId && row.variantId === line.variantId)
  return fixture ? `${fixture.name} · ${fixture.variant}` : `${line.productId} · ${line.variantId}`
}

function TransferCard({ transfer, viewer }: { transfer: Transfer; viewer: Viewer }) {
  const { run, busy, feedback } = usePreviewAction()
  const [reason, setReason] = useState('')
  const [receiptKey, setReceiptKey] = useState(() => crypto.randomUUID())
  const administrator = viewer.role === 'admin'
  const canDispatch = viewer.role === 'staff' && viewer.branch === transfer.source && transfer.state === 'approved'
  const canReceive = viewer.role === 'staff' && viewer.branch === transfer.destination &&
    (transfer.state === 'in transit' || transfer.state === 'partially received')
  function dispatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    void run(() => {
      if (!fields.has('verified')) throw new Error('Verify the manifest and variants.')
      reservationPreview.dispatchTransfer(viewer, transfer.id, transfer.lines.map((line, index) => ({
        productId: line.productId, variantId: line.variantId, quantity: Number(fields.get('send-' + index)),
      })), String(fields.get('evidence') ?? ''))
      return 'Transfer dispatched into protected transit.'
    })
  }
  function receive(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    void run(() => {
      const lines = transfer.lines.flatMap<Intake>((line, index) => {
        const accepted = Number(fields.get('accepted-' + index))
        const damaged = Number(fields.get('damaged-' + index))
        const rejected = Number(fields.get('rejected-' + index))
        const missing = Number(fields.get('missing-' + index))
        const quantity = accepted + damaged + rejected + missing
        return quantity ? [{ productId: line.productId, variantId: line.variantId, quantity, accepted, damaged, rejected, missing }] : []
      })
      reservationPreview.receiveTransfer(viewer, transfer.id, receiptKey, lines, String(fields.get('notes') ?? ''), String(fields.get('evidence') ?? ''))
      setReceiptKey(crypto.randomUUID())
      form.reset()
      return 'Inspection saved. Accepted units are reserved at the destination.'
    })
  }
  return <article className="reservation-order transfer-card">
    <h3>{transfer.id} · {transfer.state}</h3>
    <p>Order {transfer.order} · {transfer.source} → {transfer.destination}</p>
    <p>Order-linked consolidation. Admin approval, source Staff dispatch, and destination Staff inspection are required.</p>
    {transfer.state === 'requested' && <p role="status">Transfer request notification for {transfer.source} and {transfer.destination} Staff and Administrators.</p>}
    <DataTable label={`Transfer lines ${transfer.id}`} columns={['Product and variant', 'Requested', 'Held at source', 'Dispatched', 'In transit', 'Accepted and reserved on receipt', 'Damaged', 'Rejected', 'Missing']}>
      {transfer.lines.map(line => <tr key={line.productId + '/' + line.variantId}>
        <td>{productLabel(line)}</td><td>{line.quantity}</td><td>{!transfer.dispatched && !['cancelled', 'superseded'].includes(transfer.state) ? line.quantity : 0}</td>
        <td>{transfer.dispatched ? line.quantity : 0}</td><td>{transfer.dispatched ? outstanding(line) : 0}</td>
        <td>{line.accepted}</td><td>{line.damaged}</td><td>{line.rejected}</td><td>{line.missing}</td>
      </tr>)}
    </DataTable>
    {transfer.state === 'rejected' && <p>Alternative allocation or controlled cancellation requires Administrator review. Source stock remains held.</p>}
    {transfer.lines.some(row => row.damaged || row.rejected || row.missing) && <p>Inspection discrepancy under review. Unaccepted units stay outside sellable stock.</p>}
    {administrator && transfer.state === 'requested' && <div className="reservation-actions">
      <label>Transfer decision reason<input name="transfer-reason" value={reason} onChange={event => setReason(event.target.value)} /></label>
      <button type="button" className="row-action" disabled={busy} onClick={() => void run(() => reservationPreview.decideTransfer(viewer, transfer.id, true, reason))}>Approve transfer</button>
      <button type="button" className="row-action" disabled={busy} onClick={() => void run(() => reservationPreview.decideTransfer(viewer, transfer.id, false, reason))}>Reject transfer</button>
    </div>}
    {canDispatch && <form onSubmit={dispatch} className="reservation-fields">
      {transfer.lines.map((line, index) => <label key={line.productId + '/' + line.variantId}>{productLabel(line)} dispatch quantity
        <input name={'send-' + index} type="number" min="1" step="1" required /></label>)}
      <label>Fictional dispatch evidence<input name="evidence" placeholder="DEMO-DISPATCH-001" /></label>
      <label><input type="checkbox" name="verified" required /> Manifest and variants verified</label>
      <button className="row-action" type="submit" disabled={busy}>Dispatch transfer</button>
    </form>}
    {canReceive && <form onSubmit={receive}>
      {transfer.lines.map((line, index) => outstanding(line) > 0 && <fieldset key={line.productId + '/' + line.variantId} className="reservation-fields">
        <legend>{productLabel(line)} · {outstanding(line)} pending inspection</legend>
        {['accepted', 'damaged', 'rejected', 'missing'].map(kind => <label key={kind}>{kind[0].toUpperCase() + kind.slice(1)} units
          <input name={kind + '-' + index} type="number" min="0" max={outstanding(line)} step="1" defaultValue="0" required /></label>)}
      </fieldset>)}
      <div className="reservation-fields">
        <label>Inspection notes<input name="notes" required /></label>
        <label>Fictional receiving evidence<input name="evidence" placeholder="DEMO-INSPECT-001" /></label>
        <button className="row-action" type="submit" disabled={busy}>Record inspected receipt</button>
      </div>
    </form>}
    {feedback}
    <details><summary>Transfer audit and inspections</summary>
      <ul>{transfer.events.map((row, index) => <li key={index}>{orderDate(row.at)} Manila · {row.actor} · {row.event} · {row.reason}</li>)}</ul>
      {transfer.receipts.map(receipt => <div key={receipt.key}>
        <p>{orderDate(receipt.event.at)} · {receipt.event.actor} · {receipt.evidence || 'No evidence reference entered'}</p>
        <ul>{receipt.lines.map(line => <li key={line.productId + '/' + line.variantId}>{productLabel(line)} · {line.quantity - line.missing} received · {line.accepted} accepted · {line.damaged} damaged · {line.rejected} rejected · {line.missing} missing</li>)}</ul>
      </div>)}
    </details>
  </article>
}

export function TransferWorkspace({ viewer }: { viewer: Viewer }) {
  const transfers = reservationPreview.transfers(viewer)
  const [filter, setFilter] = useState('')
  const shown = transfers.filter(row => !filter || `${row.id} ${row.state}`.toLowerCase().includes(filter.trim().toLowerCase()))
  const totals = viewer.role === 'admin' ? reservationPreview.conservation(viewer) : []
  return <>
    <section className="panel">
      <PanelHead title="Order-linked stock transfers" description="Fictional outgoing and incoming transfers. Internal transportation is absorbed by KpopHAVEN PH." />
      <label>Filter transfers<input value={filter} onChange={event => setFilter(event.target.value)} placeholder="Order, reference or status" /></label>
      {shown.length ? shown.map(transfer => <TransferCard transfer={transfer} viewer={viewer} key={transfer.id} />) : <p>No transfers match this view.</p>}
    </section>
    {totals.length > 0 && <section className="panel">
      <PanelHead title="Inventory conservation" description="Transit, missing and quarantined units do not contribute to branch availability." />
      <DataTable label="Organization inventory conservation" columns={['Product and variant', 'Opening', 'On hand', 'Reserved', 'Available', 'Transit', 'Damaged', 'Rejected', 'Missing', 'Fulfilled', 'Difference']}>
        {totals.map(row => <tr key={row.product + '/' + row.variant}><td>{productLabel({ productId: row.product, variantId: row.variant })}</td>
          {[row.starting, row.onHand, row.reserved, row.available, row.transit, row.damaged, row.rejected, row.missing, row.fulfilled, row.difference].map((value, index) => <td key={index}>{value}</td>)}</tr>)}
      </DataTable>
    </section>}
  </>
}
