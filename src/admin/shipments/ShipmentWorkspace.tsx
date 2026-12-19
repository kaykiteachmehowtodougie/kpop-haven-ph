import { useState } from 'react'
import { Link, Route, Routes, useParams } from 'react-router'
import { PageHeading, PanelHead } from '../components/Workspace'
import { useAdmin } from '../context'
import { branches } from '../model'
import { canUsePurchaseOrders } from '../purchase-orders/model'
import { usePurchaseOrders } from '../purchase-orders/store'
import { countryName } from '../suppliers/model'
import { useProcurement } from '../suppliers/procurement-store'
import { procurementDay } from '../suppliers/quotation'
import { useSuppliers } from '../suppliers/supplier-store'
import { SupplierSelect } from '../suppliers/forms'
import { ShipmentRows } from './components'
import { arrivalMetrics, hasOpenException, postDispatch, shipmentPath, shipmentStatus, stages, visibleShipments, type Shipment } from './model'
import ShipmentDetail from './ShipmentDetail'
import ShipmentForm, { type WorkspaceShipmentContext } from './ShipmentForm'
import { dispatchShipment, useShipments } from './store'
import { mayEditRegistration } from './tracking'
import './shipments.css'

const views = ['Recently created', 'In transit', 'Delayed', 'Awaiting customs', 'Awaiting domestic delivery', 'Completed history']
const blank = { query: '', supplier: '', origin: '', branch: '', status: '', po: '', from: '', to: '', arrivalFrom: '', arrivalTo: '',
  exception: '', view: views[0] }

function Missing() {
  return <PageHeading title="Shipment unavailable" description="Check the shipment reference and current branch assignment.">
    <Link className="row-action" to={shipmentPath}>Shipment directory</Link>
  </PageHeading>
}

export default function ShipmentWorkspace() {
  const { preview, connected } = useAdmin()
  const orders = usePurchaseOrders()
  const shipments = useShipments()
  const suppliers = useSuppliers()
  const { rates } = useProcurement()
  const actor = preview?.actor && { ...preview.actor, verified: preview.security.entryAllowed }
  if (connected || !preview || !canUsePurchaseOrders(actor)) return <Missing />
  const staff = actor.role === 'admin' ? preview.management?.employees ?? [] :
    [...preview.staff, ...preview.managers].filter(employee => employee.branch === actor.branch)
  const employees = Object.fromEntries([
    ...staff.filter(employee => employee.active).map(item => [item.id, item.name]), [actor.id, actor.name],
  ])
  const context = { actor, suppliers, orders, rates, responsibleIds: Object.keys(employees), employees, today: procurementDay() }
  const visible = visibleShipments(shipments, actor)
  return <div className="shipment-workspace"><Routes>
    <Route index element={<Directory key={actor.id} context={context} shipments={visible} />} />
    <Route path="new" element={actor.role === 'admin' ? <ShipmentForm context={context} shipments={shipments} /> : <Missing />} />
    <Route path=":shipmentId" element={<Detail context={context} shipments={visible} />} />
    <Route path=":shipmentId/edit" element={<Detail context={context} shipments={visible} edit />} />
    <Route path="*" element={<Missing />} />
  </Routes></div>
}

function Detail({ context, shipments, edit }: { context: WorkspaceShipmentContext; shipments: readonly Shipment[]; edit?: boolean }) {
  const { shipmentId } = useParams()
  const shipment = shipments.find(item => item.id === shipmentId)
  if (!shipment) return <Missing />
  if (edit) return mayEditRegistration(shipment, context.actor)
    ? <ShipmentForm key={shipment.id + ':' + shipment.changes.length} context={context} shipments={shipments} shipment={shipment} /> : <Missing />
  return <ShipmentDetail key={shipment.id + ':' + context.actor.id} shipment={shipment} shipments={shipments} context={context} save={command => {
    const result = dispatchShipment(command, context)
    if ('error' in result) return result.error
  }} />
}

function Directory({ context, shipments }: { context: WorkspaceShipmentContext; shipments: readonly Shipment[] }) {
  const [filters, setFilters] = useState(blank)
  const set = (key: keyof typeof blank, value: string) => setFilters(current => ({ ...current, [key]: value }))
  const suppliers = new Map(shipments.map(item => [item.supplierId, item.supplierName]))
  const orders = new Map(shipments.flatMap(item => item.manifest.map(line => [line.orderId, line.orderReference] as const)))
  const origins = [...new Set(shipments.map(item => item.registration.originCountry))]
  const search = filters.query.trim().toLowerCase()
  const rows = shipments.filter(shipment => {
    const date = arrivalMetrics(shipment, context.today)
    const open = hasOpenException(shipment)
    const allowed = filters.view === views[0] || filters.view === 'In transit' && postDispatch(shipment) &&
      !date.arrived || filters.view === 'Delayed' && (date.overdue || shipment.delay) ||
      filters.view === 'Awaiting customs' && ['Arrived in Philippines', 'Customs Processing', 'Customs Clearance Pending'].includes(shipment.stage) ||
      filters.view === 'Awaiting domestic delivery' && ['Customs Cleared', 'Awaiting Domestic Dispatch', 'In Domestic Transit'].includes(shipment.stage) ||
      filters.view === 'Completed history' && (shipment.stage === 'Completed' || shipment.cancelled)
    return allowed && [shipment.reference, shipment.supplierName, shipment.registration.tracking, shipment.registration.supplierReference,
      ...shipment.manifest.map(line => line.orderReference)].some(value => value.toLowerCase().includes(search)) &&
      (!filters.supplier || shipment.supplierId === filters.supplier) && (!filters.origin || shipment.registration.originCountry === filters.origin) &&
      (!filters.branch || shipment.branch === filters.branch) && (!filters.status || shipmentStatus(shipment) === filters.status) &&
      (!filters.po || shipment.manifest.some(line => line.orderId === filters.po)) &&
      (!filters.from || shipment.registeredOn >= filters.from) && (!filters.to || shipment.registeredOn <= filters.to) &&
      (!filters.arrivalFrom || date.latest && date.latest >= filters.arrivalFrom) && (!filters.arrivalTo || date.latest && date.latest <= filters.arrivalTo) &&
      (!filters.exception || filters.exception === 'Open' && open || filters.exception === 'Past' && !open && shipment.exceptions.length > 0 ||
        filters.exception === 'None' && !shipment.exceptions.length)
  }).sort((a, b) => b.changes[0].at.localeCompare(a.changes[0].at))
  return <>
    <PageHeading title="International shipments" description="Fictional procurement shipments and branch delivery coordination.">
      {context.actor.role === 'admin' && <Link className="row-action primary-action" to="new">Register shipment</Link>}
    </PageHeading>
    <section className="panel data-panel">
      <PanelHead title="Shipment directory" />
      <div className="shipment-fields admin-form">
        <label>Search shipments<input type="search" value={filters.query} onChange={event => set('query', event.target.value)} /></label>
        <SupplierSelect name="shipmentView" label="Shipment view" options={views} value={filters.view} onChange={value => set('view', value)} />
        <SupplierSelect name="shipmentSupplier" label="Supplier" options={[...suppliers.keys()]} empty="All suppliers"
          value={filters.supplier} display={id => suppliers.get(id) ?? id} onChange={value => set('supplier', value)} />
        <SupplierSelect name="shipmentOrigin" label="Country of origin" options={origins} empty="All origins" display={countryName}
          value={filters.origin} onChange={value => set('origin', value)} />
        <SupplierSelect name="shipmentBranch" label="Destination branch" options={branches.filter(branch => context.actor.role === 'admin' || branch === context.actor.branch)}
          empty="All authorized branches" value={filters.branch} onChange={value => set('branch', value)} />
        <SupplierSelect name="shipmentStatus" label="Shipment status" options={[...stages, 'Delayed', 'Exception Reported', 'Cancelled']}
          empty="All statuses" value={filters.status} onChange={value => set('status', value)} />
        <SupplierSelect name="shipmentOrder" label="Purchase order" options={[...orders.keys()]} empty="All orders"
          value={filters.po} display={id => orders.get(id) ?? id} onChange={value => set('po', value)} />
        <SupplierSelect name="shipmentException" label="Exception filter" options={['Open', 'Past', 'None']} empty="Any exception state"
          value={filters.exception} onChange={value => set('exception', value)} />
        {([['from', 'Registered from'], ['to', 'Registered through'], ['arrivalFrom', 'Expected arrival from'],
          ['arrivalTo', 'Expected arrival through']] as const).map(([key, label]) => <label key={key}>{label}
          <input type="date" value={filters[key]} onChange={event => set(key, event.target.value)} /></label>)}
      </div>
      <div className="shipment-actions"><button type="button" className="row-action" onClick={() => setFilters(blank)}>Clear filters</button>
        <span role="status">{rows.length} of {shipments.length} shipments</span></div>
      <ShipmentRows shipments={rows} today={context.today} label="Shipment directory" />
    </section>
  </>
}
