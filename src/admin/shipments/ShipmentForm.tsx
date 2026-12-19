import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { PageHeading, PanelHead } from '../components/Workspace'
import { branches } from '../model'
import { currentVersion, purchaseOrderPath, type PoActor } from '../purchase-orders/model'
import { countryName, supplierCountries, supplierName } from '../suppliers/model'
import type { ShipmentContext } from './commands'
import { Choice, Entry, field, Notes } from './components'
import { lineBalance, shipmentEligible, type AllocationInput } from './manifest'
import { shipmentPath, transportMethods, type Registration, type Shipment } from './model'
import { dispatchShipment } from './store'

export type WorkspaceShipmentContext = Omit<ShipmentContext, 'at' | 'key' | 'actor'> & {
  actor: PoActor; employees: Record<string, string>
}
type FormLine = { key: string; selection: string; units: string; packageReference: string }
const blank = (): FormLine => ({ key: crypto.randomUUID(), selection: '', units: '', packageReference: '' })

function RegistrationFields({ value, context }: { value?: Registration; context: WorkspaceShipmentContext }) {
  return <>
    <Entry name="supplierReference" label="Supplier shipment reference" value={value?.supplierReference} />
    <Choice name="originCountry" label="Country of origin" empty="Select origin"
      values={supplierCountries.filter(country => country !== 'PH')} initial={value?.originCountry} display={countryName} />
    <Entry name="originLocation" label="Departure location" required value={value?.originLocation} />
    <Entry name="destinationLocation" label="Philippine port or receiving location" required value={value?.destinationLocation} />
    <Choice name="method" label="Transport method" values={transportMethods} initial={value?.method ?? 'Unconfirmed'} />
    <Entry name="provider" label="International carrier or forwarder" value={value?.provider} />
    <Entry name="tracking" label="International tracking reference" value={value?.tracking} />
    <Entry name="billOfLading" label="Bill of lading reference" value={value?.billOfLading} />
    <Entry name="airwayBill" label="Airway bill reference" value={value?.airwayBill} />
    <Entry name="container" label="Container reference" value={value?.container} />
    <Entry name="estimatedTransit" label="Estimated transit days" value={value?.estimatedTransit} />
    <Entry name="commercialReference" label="Common commercial documentation reference" value={value?.commercialReference} />
    <Choice name="responsible" label="Responsible procurement employee" values={context.responsibleIds}
      initial={value?.responsible ?? context.actor.id} display={id => context.employees[id]} />
    <Notes value={value?.notes} label="Shipment notes" />
  </>
}

export default function ShipmentForm({ context, shipments, shipment }: {
  context: WorkspaceShipmentContext; shipments: readonly Shipment[]; shipment?: Shipment
}) {
  const [params] = useSearchParams()
  const linkedOrder = context.orders.find(item => item.id === params.get('po'))
  const [supplierId, setSupplierId] = useState(shipment?.supplierId ?? linkedOrder?.supplier.id ?? '')
  const [branch, setBranch] = useState(shipment?.branch ?? linkedOrder?.destination ?? '')
  const [rows, setRows] = useState<FormLine[]>(() => shipment?.manifest.map(line => ({
    key: line.id, selection: line.lineId, units: String(line.units), packageReference: line.packageReference,
  })) ?? [blank()])
  const [issue, setIssue] = useState('')
  const navigate = useNavigate()
  const options = context.orders.filter(order => branches.some(item => item === branch && shipmentEligible(order, supplierId, item)))
    .flatMap(order => {
      const version = currentVersion(order)
      return version.lines.map(line => ({
        order, version, line, remaining: lineBalance(shipments, order.id, line.id, line.units, shipment?.id).available,
      })).filter(option => option.remaining > 0n)
    })
  const updateRow = (key: string, patch: Partial<FormLine>) =>
    setRows(current => current.map(row => row.key === key ? { ...row, ...patch } : row))
  const supplierOptions = context.suppliers.filter(supplier =>
    context.orders.some(order => branches.some(item => shipmentEligible(order, supplier.id, item))))
  const back = shipment ? shipmentPath + '/' + shipment.id : shipmentPath

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const registration = {
      supplierReference: field(data, 'supplierReference'), originCountry: field(data, 'originCountry'),
      originLocation: field(data, 'originLocation'), destinationLocation: field(data, 'destinationLocation'),
      method: field(data, 'method') as Registration['method'], provider: field(data, 'provider'), tracking: field(data, 'tracking'),
      billOfLading: field(data, 'billOfLading'), airwayBill: field(data, 'airwayBill'), container: field(data, 'container'),
      estimatedTransit: field(data, 'estimatedTransit'), commercialReference: field(data, 'commercialReference'),
      notes: field(data, 'notes'), responsible: field(data, 'responsible'),
    }
    const lines: AllocationInput[] = []
    for (const row of rows) {
      const matched = options.find(item => item.line.id === row.selection)
      if (!matched) {
        setIssue('Choose an approved line with an unallocated balance.')
        return
      }
      lines.push({ orderId: matched.order.id, lineId: matched.line.id, versionId: matched.version.id,
        units: row.units, packageReference: row.packageReference })
    }
    const result = dispatchShipment(shipment
      ? { type: 'manifest', id: shipment.id, expected: shipment.changes.length, lines, registration, reason: field(data, 'reason') }
      : { type: 'register', input: { reference: field(data, 'reference'), supplierId, branch, registration, lines,
        estimated: field(data, 'estimated') } }, context)
    if ('error' in result) setIssue(result.error)
    else navigate(shipmentPath + '/' + result.id)
  }

  return <>
    <PageHeading title={shipment ? 'Edit shipment manifest' : 'Register international shipment'}
      description="Fictional procurement of approved PO quantities for one Philippine destination branch.">
      <Link className="row-action" to={back}>Back</Link>
    </PageHeading>
    <form className="admin-form panel data-panel shipment-action-form" onSubmit={submit}>
      <PanelHead title="Registration and transport" />
      <div className="shipment-fields">
        {shipment ? <p>{shipment.reference} · {shipment.supplierName} · {shipment.branch}</p> : <>
          <Entry name="reference" label="Shipment reference" required />
          <label>Supplier<select name="supplier" value={supplierId} required onChange={event => {
            setSupplierId(event.target.value)
            setRows([blank()])
          }}>
            <option value="">Select approved PO supplier</option>
            {supplierOptions.map(item => <option key={item.id} value={item.id}>{supplierName(item)}</option>)}
          </select></label>
          <label>Destination branch<select name="branch" value={branch} required onChange={event => {
            setBranch(event.target.value)
            setRows([blank()])
          }}>
            <option value="">Select Philippine branch</option>
            {branches.map(item => <option key={item}>{item}</option>)}
          </select></label>
          <Entry name="estimated" label="Original estimated Philippine arrival" type="date" />
        </>}
        <RegistrationFields value={shipment?.registration} context={context} />
        {shipment && <Notes name="reason" label="Manifest change reason" required />}
      </div>
      <PanelHead title="Shipment manifest" description="Allocate part or all of each eligible PO line. Consolidation uses a single source, branch, supplier and PO currency." />
      {!options.length && <p>Choose a supplier and branch with <Link to={purchaseOrderPath}>approved purchase order</Link> lines available for allocation.</p>}
      {rows.map((row, index) => <fieldset className="shipment-line" key={row.key}>
        <legend>Manifest line {index + 1}</legend>
        <div className="shipment-fields">
          <label>Approved PO line {index + 1}<select required value={row.selection}
            onChange={event => updateRow(row.key, { selection: event.target.value })}>
            <option value="">Select approved line</option>
            {options.map(({ order, version, line, remaining }) => <option value={line.id} key={line.id}>
              {order.reference} · {line.quote.productName} · {line.quote.variantName} · {version.currency} · {String(remaining)} available
            </option>)}
          </select></label>
          <label>Allocated quantity {index + 1}<input required inputMode="numeric" pattern="[0-9]{1,8}"
            value={row.units} onChange={event => updateRow(row.key, { units: event.target.value })} /></label>
          <label>Package reference {index + 1}<input value={row.packageReference} maxLength={150}
            onChange={event => updateRow(row.key, { packageReference: event.target.value })} /></label>
        </div>
        <button className="row-action" type="button" disabled={rows.length === 1}
          onClick={() => setRows(current => current.filter(item => item.key !== row.key))}>Remove line {index + 1}</button>
      </fieldset>)}
      <div className="shipment-actions">
        <button type="button" className="row-action" onClick={() => setRows(current => [...current, blank()])}>Add manifest line</button>
        <button type="submit" className="row-action primary-action">{shipment ? 'Save manifest revision' : 'Register shipment'}</button>
      </div>
      {issue && <p role="alert" className="error">{issue}</p>}
    </form>
  </>
}
