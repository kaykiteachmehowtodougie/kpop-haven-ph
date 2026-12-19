import { Link, Route, Routes, useParams } from 'react-router'
import { PageHeading } from '../components/Workspace'
import { useAdmin } from '../context'
import { canUsePurchaseOrders } from '../purchase-orders/model'
import { usePurchaseOrders } from '../purchase-orders/store'
import { visibleShipments } from '../shipments/model'
import { useShipments } from '../shipments/store'
import { mayCorrectReceipt } from './commands'
import ReceivingDetail from './ReceivingDetail'
import ReceivingDirectory from './ReceivingDirectory'
import ReceivingDocument from './ReceivingDocument'
import ReceivingForm, { type WorkspaceReceiving } from './ReceivingForm'
import { receivingPath, visibleReceipts, type Receipt } from './model'
import { dispatchReceiving, useReceipts } from './store'
import '../shipments/shipments.css'
import '../purchase-orders/purchase-orders.css'
import './receiving.css'

function Missing() {
  return <PageHeading title="Receiving record unavailable" description="Check the receiving reference and your current branch assignment.">
    <Link className="row-action" to={receivingPath}>Receiving directory</Link>
  </PageHeading>
}

export default function ReceivingWorkspace() {
  const { preview, connected } = useAdmin()
  const shipments = useShipments()
  const orders = usePurchaseOrders()
  const receipts = useReceipts()
  const actor = preview?.actor && { ...preview.actor, verified: preview.security.entryAllowed }
  if (connected || !preview || !canUsePurchaseOrders(actor)) return <Missing />
  const employees = actor.role === 'admin' ? preview.management?.employees ?? [] :
    [...preview.staff, ...preview.managers].filter(item => item.branch === actor.branch)
  const names = Object.fromEntries(employees.filter(item => item.active).map(item => [item.id, item.name]))
  names[actor.id] = actor.name
  const context: WorkspaceReceiving = { actor, shipments: visibleShipments(shipments, actor), orders, eligibleReviewers: Object.keys(names), employees: names }
  const visible = visibleReceipts(receipts, actor)
  return <div className="shipment-workspace receiving-workspace"><Routes>
    <Route index element={<ReceivingDirectory key={actor.id} context={context} receipts={visible} />} />
    <Route path="new" element={<ReceivingForm key={actor.id} context={context} receipts={visible} />} />
    <Route path=":receiptId" element={<Detail context={context} receipts={visible} />} />
    <Route path=":receiptId/edit" element={<Detail context={context} receipts={visible} mode="edit" />} />
    <Route path=":receiptId/report" element={<Detail context={context} receipts={visible} mode="report" />} />
    <Route path="*" element={<Missing />} />
  </Routes></div>
}

function Detail({ context, receipts, mode }: { context: WorkspaceReceiving; receipts: readonly Receipt[]; mode?: 'edit' | 'report' }) {
  const { receiptId } = useParams()
  const receipt = receipts.find(item => item.id === receiptId)
  if (!receipt || !context.shipments.some(shipment => shipment.id === receipt.shipmentId)) return <Missing />
  if (mode === 'report') return <ReceivingDocument receipt={receipt} />
  const key = receipt.id + ':' + context.actor.id
  if (mode === 'edit') return mayCorrectReceipt(receipts, receipt)
    ? <ReceivingForm key={key + ':' + receipt.audit.length} context={context} receipt={receipt} receipts={receipts} /> : <Missing />
  return <ReceivingDetail key={key} receipt={receipt} receipts={receipts} context={context} save={command => {
    const result = dispatchReceiving(command, context)
    if ('error' in result) return result.error
  }} />
}
