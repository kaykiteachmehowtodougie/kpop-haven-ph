import { Link } from 'react-router'
import { DataTable, PanelHead } from '../components/Workspace'
import { branches } from '../model'
import { currentVersion, type PoActor, type PurchaseOrder } from '../purchase-orders/model'
import { procurementDay } from '../suppliers/quotation'
import { ShipmentRows } from './components'
import { lineBalance, shipmentEligible } from './manifest'
import { currentDocuments, latestExceptions, shipmentPath, shipmentStatus, visibleShipments } from './model'
import { useShipments } from './store'

export function SupplierShipments({ supplierId, actor }: { supplierId: string; actor?: PoActor }) {
  const shipments = visibleShipments(useShipments(), actor).filter(item => item.supplierId === supplierId)
  return <section className="panel data-panel">
    <PanelHead title="International shipment history" description="Fictional shipments linked to this supplier." />
    <ShipmentRows shipments={shipments} today={procurementDay()} label="Supplier shipment history" />
  </section>
}

export function PurchaseOrderShipments({ order, actor }: { order: PurchaseOrder; actor: PoActor }) {
  const shipments = visibleShipments(useShipments(), actor).filter(item => item.manifest.some(line => line.orderId === order.id) ||
    item.manifestHistory.some(version => version.lines.some(line => line.orderId === order.id)))
  const version = currentVersion(order)
  const canRegister = actor.role === 'admin' && branches.some(branch => shipmentEligible(order, order.supplier.id, branch)) &&
    version.lines.some(line => lineBalance(shipments, order.id, line.id, line.units).available > 0n)
  const showBalances = order.status === 'Approved' || shipments.length > 0
  return <section className="panel data-panel">
    <PanelHead title="International shipments" description="Dispatched quantities describe transit. Receiving and inventory acceptance belong to Phase 15E.">
      {canRegister && <Link className="row-action" to={shipmentPath + '/new?po=' + order.id}>Allocate to shipment</Link>}
    </PanelHead>
    <DataTable label="Purchase order shipment quantities" columns={['Product and variant', 'Approved units', 'Allocated', 'Dispatched', 'Remaining unshipped', 'Available to allocate']}
      empty={showBalances ? undefined : 'Approve the purchase order to start shipment allocation.'}>
      {showBalances && version.lines.map(line => {
        const balance = lineBalance(shipments, order.id, line.id, line.units)
        return <tr key={line.id}><td>{line.quote.productName} · {line.quote.variantName}</td><td>{String(line.units)}</td>
          <td>{String(balance.allocated)}</td><td>{String(balance.shipped)}</td><td>{String(balance.unshipped)}</td><td>{String(balance.available)}</td></tr>
      })}
    </DataTable>
    <DataTable label="Linked international shipments" columns={['Shipment and tracking', 'Manifest quantity', 'Status', 'Customs', 'Import references', 'Exceptions']}
      empty={shipments.length ? undefined : 'No shipments linked.'}>
      {shipments.map(shipment => <tr key={shipment.id}>
        <td><Link to={shipmentPath + '/' + shipment.id}>{shipment.reference}</Link><small>{shipment.registration.tracking || 'Tracking unconfirmed'}</small></td>
        <td>{String(shipment.manifest.filter(line => line.orderId === order.id).reduce((sum, line) => sum + line.units, 0n))}</td>
        <td>{shipmentStatus(shipment)}</td><td>{shipment.tracking.filter(item => item.status.startsWith('Customs')).at(-1)?.status ?? 'Pending preview'}</td>
        <td>{currentDocuments(shipment).filter(item => !item.orderId || item.orderId === order.id).map(item => item.reference).join(', ') || 'Unconfirmed'}</td>
        <td>{latestExceptions(shipment).map(item => item.reference + ' · ' + item.status).join(', ') || 'None reported'}</td>
      </tr>)}
    </DataTable>
  </section>
}
