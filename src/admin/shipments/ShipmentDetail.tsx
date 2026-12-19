import { Link } from 'react-router'
import { DataTable, PageHeading, PanelHead } from '../components/Workspace'
import { purchaseOrderPath } from '../purchase-orders/model'
import { ShipmentReceiving } from '../receiving/ReceivingLinks'
import { countryName } from '../suppliers/model'
import { Choice, Entry, field, formatTime, manilaClock, Notes, ShipmentFacts, ShipmentFormAction } from './components'
import { lineBalance } from './manifest'
import { arrivalMetrics, shipmentPath, shipmentStatus, type Shipment, type Stage } from './model'
import { Customs, Documents, Domestic, Exceptions, Expenses, type SaveShipment } from './ShipmentRegisters'
import type { WorkspaceShipmentContext } from './ShipmentForm'
import { allowedTracking, mayEditRegistration, mayOperate } from './tracking'

export default function ShipmentDetail({ shipment, shipments, context, save }: {
  shipment: Shipment; shipments: readonly Shipment[]; context: WorkspaceShipmentContext; save: SaveShipment
}) {
  const registration = shipment.registration
  const action = { id: shipment.id, expected: shipment.changes.length }
  const date = arrivalMetrics(shipment, context.today)
  const admin = context.actor.role === 'admin'
  const editable = mayEditRegistration(shipment, context.actor)
  const allowed = [...allowedTracking(shipment, context.actor), ...(admin && mayOperate(shipment, context.actor) &&
    !shipment.delay && !['Arrived at Destination Branch', 'Ready for Receiving', 'Completed'].includes(shipment.stage) ? ['Delayed'] as const : [])]
  return <>
    <PageHeading title={shipment.reference} description={shipment.supplierName + ' · ' + shipment.branch + ' · ' + shipmentStatus(shipment)}>
      <Link className="row-action" to={shipmentPath}>Shipment directory</Link>
      {admin && <Link className="row-action" to={'/admin/landed-cost?shipment=' + encodeURIComponent(shipment.id)}>Landed cost preview</Link>}
      {editable && <Link className="row-action" to={shipmentPath + '/' + shipment.id + '/edit'}>Edit manifest and transport</Link>}
    </PageHeading>
    <section className="panel data-panel">
      <PanelHead title="Shipment and arrival monitoring" description="Manual fictional tracking · Asia/Manila" />
      {date.overdue && <p className="shipment-overdue" role="status">Overdue estimated Philippine arrival</p>}
      <ShipmentFacts values={[
        ['Shipment status', shipmentStatus(shipment)], ['Underlying stage', shipment.stage], ['Registered', shipment.registeredOn],
        ['Supplier shipment reference', registration.supplierReference], ['Transport', registration.method], ['Carrier', registration.provider],
        ['Tracking reference', registration.tracking], ['Origin', countryName(registration.originCountry) + ' · ' + registration.originLocation],
        ['Arrival location', 'Philippines · ' + registration.destinationLocation], ['Destination branch', shipment.branch],
        ['Dispatch date', date.dispatched], ['Estimated transit days', registration.estimatedTransit],
        ['Original estimated arrival', date.original], ['Latest estimated arrival', date.latest], ['Actual Philippine arrival', date.arrived],
        ['Days in transit', date.dispatched ? String(date.transitDays) : ''], ['Delay relative to first estimate (days)', String(date.delayDays)],
        ['Last delay reason', shipment.tracking.filter(event => event.status === 'Delayed').at(-1)?.description ?? ''],
        ['Last tracking update', formatTime(shipment.tracking.at(-1)!.occurredAt)],
        ['Responsible employee', context.employees[registration.responsible] ?? registration.responsible],
        ...(admin ? [
          ['Bill of lading', registration.billOfLading], ['Airway bill', registration.airwayBill], ['Container', registration.container],
          ['Common commercial reference', registration.commercialReference], ['Notes', registration.notes],
        ] as [string, string][] : []),
      ]} />
      {shipment.estimates.length > 0 && <details><summary>Estimated arrival history</summary>
        <DataTable label="Arrival estimate history" columns={['Estimate', 'Reason', 'Actor', 'Recorded']}>
          {shipment.estimates.map(item => <tr key={item.id}><td>{item.day}</td><td>{item.reason}</td><td>{item.actorName}</td><td>{formatTime(item.at)}</td></tr>)}
        </DataTable>
      </details>}
      {admin && !date.arrived && mayOperate(shipment, context.actor) && <ShipmentFormAction label="Record revised estimate" reset save={data =>
        save({ type: 'estimate', ...action, day: field(data, 'revisedArrival'), reason: field(data, 'estimateReason') })}>
        <Entry name="revisedArrival" label="Revised arrival date" type="date" required />
        <Notes name="estimateReason" label="Estimate change reason" required />
      </ShipmentFormAction>}
    </section>
    <section className="panel data-panel" aria-label="Shipment manifest">
      <PanelHead title="Shipment manifest" description={'Approved PO currency · ' + shipment.currency} />
      <DataTable label="Shipment manifest" columns={['PO and quote version', 'Product and variant', 'Supplier code and package', 'Ordered', 'This allocation',
        'Dispatched on other shipments', 'Remaining unshipped', 'Available to allocate']}>
        {shipment.manifest.map(line => {
          const previous = lineBalance(shipments, line.orderId, line.lineId, line.ordered, shipment.id)
          const total = lineBalance(shipments, line.orderId, line.lineId, line.ordered)
          return <tr key={line.id}>
            <td><Link to={purchaseOrderPath + '/' + line.orderId}>{line.orderReference}</Link><small>{line.quoteReference}</small>
              {admin && <small>{line.versionId} · {line.lineId}</small>}</td>
            <td>{line.product} · {line.variant}<small>{line.description}</small></td><td>{line.supplierCode}<small>{line.packageReference || 'Unconfirmed'}</small></td>
            <td>{String(line.ordered)}</td><td>{String(line.units)}</td><td>{String(previous.shipped)}</td>
            <td>{String(total.unshipped)}</td><td>{String(total.available)}</td>
          </tr>
        })}
      </DataTable>
      <details><summary>Manifest revision history</summary>
        {shipment.manifestHistory.map(item => <div key={item.id}><p>{formatTime(item.at)} · {item.actorName} · {item.reason}</p>
          <ul>{item.lines.map(line => <li key={line.id}>{line.orderReference} · {line.product} · {line.variant} · {String(line.units)}</li>)}</ul>
        </div>)}
      </details>
      {editable && <ShipmentFormAction label="Cancel prepared shipment" save={data =>
        save({ type: 'cancel', ...action, reason: field(data, 'cancelReason') })}>
        <Notes name="cancelReason" label="Cancellation reason" required />
      </ShipmentFormAction>}
    </section>
    <section className="panel data-panel" aria-label="Shipment tracking">
      <PanelHead title="Tracking history" />
      <DataTable label="Shipment tracking history" columns={['Event reference', 'Manila event time', 'Location', 'Previous status', 'New status', 'Details', 'Recorded by']}>
        {shipment.tracking.map(item => <tr key={item.id}>
          <td>{item.id}</td><td>{formatTime(item.occurredAt)}</td><td>{item.location}</td><td>{item.previous || '—'}</td>
          <td>{item.status}</td><td>{item.description}<small>{item.support} {item.notes}</small></td><td>{item.actorName}</td>
        </tr>)}
      </DataTable>
      {allowed.length > 0 && <ShipmentFormAction key={shipment.tracking.length} label="Record tracking event" reset save={data => save({
        type: 'track', ...action, status: field(data, 'trackingStatus') as Stage | 'Delayed', time: field(data, 'eventTime'),
        location: field(data, 'eventLocation'), description: field(data, 'eventDescription'),
        support: field(data, 'eventSupport'), notes: field(data, 'eventNotes'),
      })}>
        <Choice name="trackingStatus" label="New tracking status" values={allowed} />
        <Entry name="eventTime" label="Event date and time (Manila)" type="datetime-local" value={manilaClock()} required />
        <Entry name="eventLocation" label="Event location" required />
        <Notes name="eventDescription" label="Event description" required />
        <Entry name="eventSupport" label="Tracking supporting reference" />
        <Notes name="eventNotes" label="Tracking notes" />
      </ShipmentFormAction>}
    </section>
    {admin && <>
      <Documents shipment={shipment} context={context} save={save} />
      <Customs shipment={shipment} context={context} save={save} />
      <Expenses shipment={shipment} context={context} save={save} />
    </>}
    <Domestic shipment={shipment} context={context} save={save} />
    <ShipmentReceiving shipment={shipment} actor={context.actor} />
    <Exceptions shipment={shipment} context={context} save={save} />
    {admin && <section className="panel data-panel">
      <PanelHead title="Notification previews" description="Fictional in-app and email drafts." />
      <ul>{shipment.notices.map(item => <li key={item.id}><details>
        <summary>{item.subject} · {formatTime(item.at)}</summary>
        <p>In-app preview · {item.message}</p><p>Email preview · {item.subject}</p><p>{item.message}</p>
      </details></li>)}</ul>
    </section>}
  </>
}
