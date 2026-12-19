import { useState, type FormEvent, type ReactNode } from 'react'
import { DataTable } from '../components/Workspace'
import { Link } from 'react-router'
import { arrivalMetrics, shipmentDay, shipmentPath, shipmentStatus, type Shipment } from './model'

export const field = (data: FormData, name: string) => String(data.get(name) ?? '')
export const timestamp = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })
export const formatTime = (at: string) => timestamp.format(new Date(at))
export const manilaClock = () => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
}).format(new Date()).replace(' ', 'T')

export function Entry({ name, label, value, type = 'text', required }: {
  name: string; label: string; value?: string; type?: string; required?: boolean
}) {
  return <label>{label}<input name={name} type={type} defaultValue={value} required={required} maxLength={250} /></label>
}

export function Notes({ name = 'notes', label = 'Notes', value, required }: { name?: string; label?: string; value?: string; required?: boolean }) {
  return <label>{label}<textarea name={name} defaultValue={value} rows={3} required={required} maxLength={2000} /></label>
}

export function Choice({ name, label, values, initial, empty, display }: { name: string; label: string; values: readonly string[];
  initial?: string; empty?: string; display?: (value: string) => string }) {
  return <label>{label}<select name={name} defaultValue={initial ?? (empty ? '' : undefined)} required={!empty}>
    {empty && <option value="">{empty}</option>}
    {values.map(value => <option key={value} value={value}>{display ? display(value) : value}</option>)}
  </select></label>
}

export function ShipmentFormAction({ children, label, save, reset = false, success = 'Shipment update recorded.' }: {
  children: ReactNode; label: string; save: (data: FormData) => string | undefined; reset?: boolean; success?: string
}) {
  const [issue, setIssue] = useState('')
  const [saved, setSaved] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = save(new FormData(event.currentTarget))
    setIssue(result ?? '')
    setSaved(!result)
    if (!result && reset) event.currentTarget.reset()
  }
  return <form className="admin-form shipment-action-form" onSubmit={submit}>
    <div className="shipment-fields">{children}</div>
    <button type="submit" className="row-action primary-action">{label}</button>
    {issue && <p role="alert" className="error">{issue}</p>}
    {saved && <p role="status">{success}</p>}
  </form>
}

export function ShipmentFacts({ values }: { values: [string, string][] }) {
  return <dl className="shipment-facts">{values.map(([label, value]) =>
    <div key={label}><dt>{label}</dt><dd>{value || 'Unconfirmed'}</dd></div>)}</dl>
}

export function ShipmentRows({ shipments, today, label }: { shipments: readonly Shipment[]; today: string; label: string }) {
  return <DataTable label={label} columns={['Shipment', 'Supplier', 'Linked POs', 'Origin', 'Destination', 'Dispatch', 'Estimated arrival', 'Actual arrival', 'Status']}
    empty={shipments.length ? undefined : 'No shipments match.'}>
    {shipments.map(shipment => {
      const dates = arrivalMetrics(shipment, today)
      return <tr key={shipment.id}>
        <td><Link to={shipmentPath + '/' + shipment.id}>{shipment.reference}</Link><small>Registered {shipment.registeredOn}</small></td>
        <td>{shipment.supplierName}</td><td>{[...new Set(shipment.manifest.map(line => line.orderReference))].join(', ')}</td>
        <td>{shipment.registration.originCountry} · {shipment.registration.originLocation}</td><td>{shipment.branch}</td><td>{shipmentDay(shipment, 'Dispatched') || 'Unconfirmed'}</td>
        <td>{dates.latest || 'Unconfirmed'}{dates.overdue && <small className="shipment-overdue">Overdue</small>}</td>
        <td>{dates.arrived || 'Unconfirmed'}</td><td>{shipmentStatus(shipment)}</td>
      </tr>
    })}
  </DataTable>
}
