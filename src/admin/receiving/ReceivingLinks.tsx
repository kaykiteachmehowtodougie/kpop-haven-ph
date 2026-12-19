import { Link } from 'react-router'
import { DataTable, PanelHead } from '../components/Workspace'
import { canAccessDestination, type PoActor, type PurchaseOrder } from '../purchase-orders/model'
import { postDispatch, type Allocation, type Shipment } from '../shipments/model'
import { useShipments } from '../shipments/store'
import { currentCounts, latestCases, lineClassification, postedInventory, readyAt, receiptStatus, receivingBalance,
  receivingPath, shipmentReceivingStatus, visibleReceipts, type Receipt } from './model'
import { PostedInventory } from './ReceivingRegisters'
import { useReceipts } from './store'

function History({ receipts, match, label }: { receipts: readonly Receipt[]; match: (line: Allocation) => boolean; label: string }) {
  return <DataTable label={label} columns={['Receipt and shipment', 'Product and variant', 'Received', 'Accepted', 'Rejected',
    'Damaged', 'Missing at count', 'Posted', 'Discrepancies', 'Status']} empty={receipts.length ? undefined : 'No receiving history.'}>
    {receipts.flatMap(receipt => currentCounts(receipt).filter(item => match(item.allocation)).map(item => {
      const totals = lineClassification(receipt, item)
      return <tr key={receipt.id + ':' + item.allocation.id}><td><Link to={receivingPath + '/' + receipt.id}>{receipt.reference}</Link>
        <small>{receipt.shipmentReference}</small></td><td>{item.allocation.product} · {item.allocation.variant}</td>
        {[item.physical, totals.accepted, totals.rejected, totals.damaged, item.missing, totals.posted]
          .map((value, column) => <td key={column}>{String(value)}</td>)}
        <td>{latestCases(receipt).filter(entry => entry.line.id === item.allocation.id)
          .map(entry => entry.reference + ' · ' + entry.status).join(', ') || 'None'}</td>
        <td>{receiptStatus(receipt)}</td></tr>
    }))}
  </DataTable>
}

export function ShipmentReceiving({ shipment, actor }: { shipment: Shipment; actor: PoActor }) {
  const receipts = visibleReceipts(useReceipts(), actor).filter(item => item.shipmentId === shipment.id)
  if (!canAccessDestination(actor, shipment.branch) || !postDispatch(shipment)) return null
  const status = shipmentReceivingStatus(shipment, receipts)
  return <section className="panel data-panel">
    <PanelHead title="Goods receiving progress" description={status}>
      {readyAt(shipment) && status !== 'Complete receiving' &&
        <Link to={receivingPath + '/new?shipment=' + shipment.id} className="row-action">Register goods receipt</Link>}
    </PanelHead>
    <History receipts={receipts} match={() => true} label="Shipment receiving history" />
  </section>
}

export function SupplierReceiving({ supplierId, actor }: { supplierId: string; actor?: PoActor }) {
  const receipts = visibleReceipts(useReceipts(), actor).filter(item => item.supplierId === supplierId)
  const open = receipts.flatMap(receipt => latestCases(receipt).filter(item => item.status !== 'Resolved').map(item => ({ receipt, item })))
  return <section className="panel data-panel">
    <PanelHead title="Goods receiving and inspection history" description="Fictional receipts and supplier discrepancies." />
    <History receipts={receipts} match={() => true} label="Supplier receiving history" />
    {open.length > 0 && <details><summary>Open supplier discrepancies</summary><ul>
      {open.map(({ receipt, item }) => <li key={item.caseId}><Link to={receivingPath + '/' + receipt.id}>{item.reference}</Link> · {item.category} · {item.status}</li>)}
    </ul></details>}
  </section>
}

export function PurchaseOrderReceiving({ order, actor }: { order: PurchaseOrder; actor: PoActor }) {
  const receipts = visibleReceipts(useReceipts(), actor)
  const shipments = useShipments().filter(item => canAccessDestination(actor, item.branch) && !item.cancelled &&
    item.manifest.some(line => line.orderId === order.id))
  if (!shipments.length) return null
  const scoped = receipts.filter(receipt => currentCounts(receipt).some(line => line.allocation.orderId === order.id) ||
    latestCases(receipt).some(item => item.line.orderId === order.id))
  const lines = shipments.flatMap(shipment => shipment.manifest.filter(line => line.orderId === order.id).map(line => ({ shipment, line })))
  return <section className="panel data-panel">
    <PanelHead title="Receiving and posting history" />
    <DataTable label="Purchase order outstanding receiving" columns={['Shipment', 'Variant', 'Allocated', 'Dispatched', 'Received', 'Outstanding from dispatch', 'Missing outstanding']}>
      {lines.map(({ shipment, line }) => {
        const dispatched = postDispatch(shipment)
        const qty = receivingBalance(scoped, shipment.id, line)
        return <tr key={line.id}><td>{shipment.reference}</td><td>{line.product} · {line.variant}</td><td>{String(line.units)}</td>
          <td>{String(dispatched ? line.units : 0n)}</td><td>{String(qty.received)}</td>
          <td>{String(dispatched ? qty.remaining : 0n)}</td><td>{String(qty.missing)}</td></tr>
      })}
    </DataTable>
    <History receipts={scoped} match={line => line.orderId === order.id} label="Purchase order receiving history" />
    <details><summary>PO inspection and inventory approval history</summary>
      <ul>{scoped.flatMap(receipt => {
        const ids = currentCounts(receipt).filter(item => item.allocation.orderId === order.id).map(item => item.allocation.id)
        return [...receipt.inspections.filter(item => ids.includes(item.lineId)).map(item =>
          <li key={item.id}><Link to={receivingPath + '/' + receipt.id}>{receipt.reference}</Link> · {item.outcome} · {String(item.units)} units · {item.actorName}</li>),
        ...receipt.postings.filter(item => ids.includes(item.lineId)).flatMap(request => request.events.map(event =>
          <li key={event.id}><Link to={receivingPath + '/' + receipt.id}>{receipt.reference}</Link> · {event.status} · {String(request.units)} units · {event.actorName} {event.movement}</li>))]
      })}</ul>
    </details>
    <ul>{scoped.flatMap(receipt => latestCases(receipt).filter(item => item.line.orderId === order.id).map(item =>
      <li key={item.caseId}><Link to={receivingPath + '/' + receipt.id}>{item.reference}</Link> · {item.status}</li>))}</ul>
  </section>
}

export function ProcurementInventoryPreview() {
  const receipts = useReceipts()
  return postedInventory(receipts).length ? <PostedInventory receipts={receipts} /> : null
}
