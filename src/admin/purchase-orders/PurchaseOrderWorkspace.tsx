import { useState, type FormEvent } from 'react'
import { Link, Route, Routes, useParams, useSearchParams } from 'react-router'
import { DataTable, PageHeading, PanelHead, Status } from '../components/Workspace'
import { useAdmin } from '../context'
import { useProcurement } from '../suppliers/procurement-store'
import { procurementDay } from '../suppliers/quotation'
import { useSuppliers } from '../suppliers/supplier-store'
import { PurchaseOrderShipments } from '../shipments/LinkedShipments'
import { PurchaseOrderReceiving } from '../receiving/ReceivingLinks'
import { PurchaseOrderInvoices } from '../payables/PayablesLinks'
import { poAmountFacts, poDocumentFacts } from './document'
import PurchaseOrderDirectory, { poTime } from './PurchaseOrderDirectory'
import PurchaseOrderDocument, { Facts, LineDetails } from './PurchaseOrderDocument'
import PurchaseOrderForm, { type WorkspacePoContext } from './PurchaseOrderForm'
import { canAccessDestination, canUsePurchaseOrders, currentVersion, mayRevise, mayTransition, previewPoPolicy,
  purchaseOrderPath, quoteIssues, type PurchaseOrder } from './model'
import { dispatchPo, usePurchaseOrders } from './store'
import './purchase-orders.css'

const actions = [
  ['submit', 'Submit for approval'],
  ['review', 'Begin review'],
  ['approve', 'Approve purchase order'],
  ['reject', 'Reject purchase order'],
  ['request-revision', 'Request revision'],
  ['cancel', 'Cancel purchase order'],
  ['close', 'Close purchase order'],
] as const

function MissingOrder() {
  return <><PageHeading title="Purchase order unavailable" description="Check the reference and your current branch assignment." />
    <Link className="row-action" to={purchaseOrderPath}>Back to purchase orders</Link></>
}

export default function PurchaseOrderWorkspace() {
  const { preview, connected, procurementCatalog } = useAdmin()
  const suppliers = useSuppliers()
  const procurement = useProcurement()
  const orders = usePurchaseOrders()
  const actor = preview?.actor && { ...preview.actor, verified: preview.security.entryAllowed }
  if (connected || !canUsePurchaseOrders(actor)) return <MissingOrder />
  const context: WorkspacePoContext = { actor, suppliers, catalog: procurementCatalog, procurement, today: procurementDay(), policy: previewPoPolicy }
  const visible = orders.filter(order => canAccessDestination(actor, order.destination))
  return <div className="purchase-orders"><Routes>
    <Route index element={<PurchaseOrderDirectory key={actor.id} actor={actor} orders={visible} />} />
    <Route path="new" element={<PurchaseOrderForm key={actor.id} context={context} />} />
    <Route path=":orderId" element={<OrderRoute context={context} orders={visible} />} />
    <Route path=":orderId/revise" element={<OrderRoute context={context} orders={visible} mode="revise" />} />
    <Route path=":orderId/document" element={<OrderRoute context={context} orders={visible} mode="document" />} />
    <Route path="*" element={<MissingOrder />} />
  </Routes></div>
}

function OrderRoute({ context, orders, mode }: { context: WorkspacePoContext; orders: readonly PurchaseOrder[]; mode?: 'revise' | 'document' }) {
  const { orderId } = useParams()
  const [query] = useSearchParams()
  const order = orders.find(item => item.id === orderId)
  if (!order) return <MissingOrder />
  const key = context.actor.id + ':' + order.id
  if (mode === 'revise') {
    return mayRevise(context.actor, order)
      ? <PurchaseOrderForm key={key + ':' + order.events.length} context={context} order={order} /> : <MissingOrder />
  }
  if (mode === 'document') {
    const requested = query.get('version')
    const version = requested ? order.versions.find(item => String(item.number) === requested) : currentVersion(order)
    return version ? <PurchaseOrderDocument order={order} version={version} /> : <MissingOrder />
  }
  return <Detail key={key} context={context} order={order} />
}

function Detail({ context, order }: { context: WorkspacePoContext; order: PurchaseOrder }) {
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const version = currentVersion(order)
  const base = purchaseOrderPath + '/' + order.id
  const issues = quoteIssues(context, version)
  const allowed = actions.filter(([action]) => mayTransition(context.actor, order, action))

  function transition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    const action = allowed.find(([name]) => name === submitter?.getAttribute('value'))
    if (!action) return
    const form = event.currentTarget
    const reason = String(new FormData(form).get('reason') ?? '')
    const result = dispatchPo({ type: action[0], id: order.id, expectedEvents: order.events.length, reason }, context)
    setError('error' in result ? result.error : '')
    setNotice('error' in result ? '' : 'Purchase order status updated.')
    if (!('error' in result)) form.reset()
  }

  return <>
    <PageHeading title={order.reference} description={order.supplier.name + ' · ' + order.destination}>
      <Link className="row-action" to={purchaseOrderPath}>Directory</Link>
      <Link className="row-action" to={base + '/document'}>Printable PO preview</Link>
      {mayRevise(context.actor, order) && <Link className="row-action" to={base + '/revise'}>Revise purchase order</Link>}
    </PageHeading>
    <section className="panel data-panel">
      <PanelHead title="Approval workflow"><Status value={order.status} /></PanelHead>
      {issues.length > 0 && <div className="po-warning" role="status">
        <strong>Quotation review required. Recorded prices and FX remain on this version.</strong>
        <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
      </div>}
      {allowed.length > 0 && <form className="admin-form po-form" onSubmit={transition}>
        {allowed.some(([action]) => action !== 'submit') &&
          <label>Decision or action reason<textarea name="reason" maxLength={500} placeholder="Required for decisions, cancellation and closure" /></label>}
        <div className="po-actions">{allowed.map(([action, label]) => <button type="submit" className="row-action"
          value={action} key={action}>{label}</button>)}</div>
      </form>}
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </section>
    <section className="panel data-panel">
      <PanelHead title="Current purchase order" description={'Version ' + version.number} />
      <Facts values={[...poDocumentFacts(order, version), ['Internal procurement notes', version.internalNotes || 'None']]} />
      <LineDetails version={version} />
      <Facts values={poAmountFacts(version)} />
    </section>
    <PurchaseOrderShipments order={order} actor={context.actor} />
    <PurchaseOrderReceiving order={order} actor={context.actor} />
    <PurchaseOrderInvoices order={order} actor={context.actor} />
    <section className="panel data-panel">
      <PanelHead title="Revision history" description="Each saved version preserves its values and exact quotation snapshots." />
      {[...order.versions].reverse().map(item => <details className="po-revision" key={item.id}>
        <summary>Version {item.number} · {item.editorName} · {poTime(item.at)}</summary>
        <p>{item.reason}</p>
        <Link to={base + '/document?version=' + item.number}>Version {item.number} document</Link>
        <Facts values={[...poDocumentFacts(order, item), ['Internal procurement notes', item.internalNotes || 'None']]} />
        <LineDetails version={item} />
        <Facts values={poAmountFacts(item)} />
      </details>)}
    </section>
    <section className="panel data-panel">
      <PanelHead title="Approval and audit history" />
      <DataTable label="Purchase order audit history" columns={['Manila time', 'Actor', 'Action', 'Previous status', 'New status', 'Version', 'Reason']}>
        {[...order.events].reverse().map((event, index) => <tr key={index}>
          <td>{poTime(event.at)}</td><td>{event.actorName}<small>{event.actor}</small></td><td>{event.action}</td>
          <td>{event.from ?? '—'}</td><td>{event.to}</td><td>{event.version}</td><td>{event.reason || '—'}</td>
        </tr>)}
      </DataTable>
    </section>
  </>
}
