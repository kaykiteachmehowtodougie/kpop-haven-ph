import { Link } from 'react-router'
import { DataTable, PageHeading, PanelHead } from '../components/Workspace'
import { purchaseOrderPath } from '../purchase-orders/model'
import { formatTime, Notes, ShipmentFacts, field } from '../shipments/components'
import { shipmentPath } from '../shipments/model'
import { mayCorrectReceipt } from './commands'
import type { WorkspaceReceiving } from './ReceivingForm'
import { Discrepancies, Inspections, PostingRegister, QuarantineRegister, ReceivingAction } from './ReceivingRegisters'
import { currentCounts, lineClassification, receiptStatus, receivingBalance, receivingPath, shipmentReceivingStatus, type Receipt } from './model'
import type { ReceivingCommand } from './commands'

export default function ReceivingDetail({ context, receipts, receipt, save }: {
  context: WorkspaceReceiving; receipts: readonly Receipt[]; receipt: Receipt; save: (command: ReceivingCommand) => string | undefined
}) {
  const shipment = context.shipments.find(item => item.id === receipt.shipmentId)!
  const props = { receipt, context, save }
  const base = receivingPath + '/' + receipt.id
  const editable = mayCorrectReceipt(receipts, receipt)
  return <>
    <PageHeading title={receipt.reference} description={receipt.supplierName + ' · ' + receipt.branch + ' · ' + receiptStatus(receipt)}>
      <Link to={receivingPath} className="row-action">Receiving directory</Link>
      <Link to={base + '/report'} className="row-action">Printable receiving report</Link>
      {editable && <Link to={base + '/edit'} className="row-action">Correct quantity count</Link>}
    </PageHeading>
    <section className="panel data-panel">
      <PanelHead title="Goods receipt and manifest" description="Quantities refer to the original approved and dispatched manifest lines. Manila time." />
      <ShipmentFacts values={[
        ['Supplier', receipt.supplierName], ['Shipment', receipt.shipmentReference], ['Destination branch', receipt.branch],
        ['Receiving personnel', receipt.audit[0].actorName], ['Received at', formatTime(receipt.receivedAt)],
        ['Delivery reference', receipt.deliveryReference], ['Manifest reference', receipt.manifestReference],
        ['Shipment receiving progress', shipmentReceivingStatus(shipment, receipts)], ['Notes', receipt.notes],
      ]} />
      <Link to={shipmentPath + '/' + shipment.id}>View shipment manifest</Link>
      <DataTable label="Receipt line quantities" columns={['PO and variant', 'Ordered', 'Expected / dispatched', 'Received', 'Awaiting inspection',
        'Accepted', 'Rejected', 'Damaged', 'Incorrect subset', 'Missing at count', 'Quarantined', 'Approved for posting', 'Posted', 'Shipment remaining']}>
        {currentCounts(receipt).map(line => {
          const item = line.allocation
          const qty = lineClassification(receipt, line)
          return <tr key={item.id}><td><Link to={purchaseOrderPath + '/' + item.orderId}>{item.orderReference}</Link>
            <small>{item.product} · {item.variant} · {item.supplierCode}</small></td>
            {[item.ordered, item.units, line.physical, qty.awaiting, qty.accepted, qty.rejected, qty.damaged,
              qty.incorrect, line.missing, qty.quarantined, qty.approved + qty.posted, qty.posted, receivingBalance(receipts, shipment.id, item).remaining]
              .map((value, index) => <td key={index}>{String(value)}</td>)}</tr>
        })}
      </DataTable>
      <details><summary>Quantity count history</summary>
        {receipt.versions.map((version, index) => <div key={version.id}>
          <h3>Count {index + 1} · {version.actorName} · {formatTime(version.at)}</h3><p>{version.reason}</p>
          <ul>{version.counts.map(item => <li key={item.allocation.id}>{item.allocation.product} · {item.allocation.variant} · {String(item.physical)} received
            · {String(item.damaged)} damaged · {String(item.incorrect)} incorrect · {String(item.missing)} newly missing · {item.evidence} {item.notes}</li>)}</ul>
        </div>)}
      </details>
      {editable && <details><summary>Cancel unprocessed receipt</summary>
        <ReceivingAction receipt={receipt} save={save} label="Cancel goods receipt"
          input={data => ({ type: 'cancel', reason: field(data, 'cancellationReason') })}>
          <Notes name="cancellationReason" label="Receiving cancellation reason" required />
        </ReceivingAction>
      </details>}
    </section>
    <Inspections {...props} />
    <QuarantineRegister receipts={[receipt]} />
    <Discrepancies {...props} />
    <PostingRegister {...props} />
    <section className="panel data-panel"><PanelHead title="Receiving audit preview" />
      <DataTable label="Receiving audit history" columns={['Event', 'Manila time', 'Actor', 'Action', 'Detail']}>
        {receipt.audit.map(item => <tr key={item.id}><td>{item.id}</td><td>{formatTime(item.at)}</td>
          <td>{item.actorName}</td><td>{item.action}</td><td>{item.detail}</td></tr>)}
      </DataTable>
    </section>
  </>
}
