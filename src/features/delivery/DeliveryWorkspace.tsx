import { useState, useSyncExternalStore, type FormEvent } from 'react'
import { Link } from 'react-router'
import { PageHeading, PanelHead, Status } from '../../admin/components/Workspace'
import { useAdmin } from '../../admin/context'
import { money } from '../../utils/money'
import { destinations } from './fixtures'
import { deliveryZones, modeLabel, zoneIds, type Courier, type DeliveryVersion, type Shipment } from './model'
import { manilaDeliveryDay } from './pricing'
import { activeDeliveryVersion, deliveryPreview } from './service'
import './delivery-workspace.css'

function AmountField({ name, label, value }: { name: string; label: string; value: number }) {
  return <label>{label}<input name={name} type="number" min="0" max="10000" step="0.01" required defaultValue={(value / 100).toFixed(2)} /></label>
}

function DeliverySettingsForm({ latest, today, saved }: { latest: DeliveryVersion; today: string; saved: (version: DeliveryVersion) => void }) {
  const { role } = useAdmin()
  const [couriers, setCouriers] = useState(latest.couriers)
  const [error, setError] = useState('')
  const minDay = latest.effectiveOn > today ? latest.effectiveOn : today
  function update(id: string, changes: Partial<Omit<Courier, 'id'>>) {
    setCouriers(current => current.map(row => row.id === id ? { ...row, ...changes } : row))
  }

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const amount = (name: string) => Math.round(Number(form.get(name)) * 100)
    const zones = { ...latest.zones }
    for (const id of zoneIds) {
      zones[id] = { enabled: form.has(id + '-enabled'), cod: form.has(id + '-cod'), fee: amount(id + '-fee') }
    }
    try {
      saved(deliveryPreview.publish(role, latest.id, String(form.get('effectiveOn')), {
        zones, couriers,
        heavy: { threshold: Number(form.get('heavy-threshold')), fee: amount('heavy-fee') },
        oversized: { threshold: Number(form.get('oversized-threshold')), fee: amount('oversized-fee') },
      }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Delivery settings could not be saved.')
    }
  }

  return <form onSubmit={publish} className="delivery-settings">
    <section className="panel">
      <PanelHead title="Coverage and standard rates" description="Each fee is in PHP. COD also requires an eligible service and a merchandise subtotal of ₱3,000 or less before discounts." />
      <div className="delivery-zone-grid">
        {zoneIds.map(id => <fieldset key={id}>
          <legend>{deliveryZones[id]}</legend>
          <p>{destinations.filter(row => row.zone === id).map(row => row.city).join(', ')}</p>
          <label className="delivery-check"><input type="checkbox" name={id + '-enabled'} defaultChecked={latest.zones[id].enabled} /> Delivery enabled</label>
          <label className="delivery-check"><input type="checkbox" name={id + '-cod'} defaultChecked={latest.zones[id].cod} /> Allow COD in this zone</label>
          <AmountField name={id + '-fee'} label="Standard rate (PHP)" value={latest.zones[id].fee} />
        </fieldset>)}
      </div>
    </section>
    <section className="panel">
      <PanelHead title="Delivery services" description="Manage fictional third-party couriers and in-house delivery, their coverage and COD eligibility.">
        <button className="row-action" type="button" onClick={() => setCouriers(current => [...current, {
          id: crypto.randomUUID(), name: '', mode: 'courier', enabled: false, cod: false, zones: [],
        }])}>Add delivery service</button>
      </PanelHead>
      <div className="delivery-service-grid">
        {couriers.map((row, index) => <fieldset key={row.id}>
          <legend>{latest.couriers.find(service => service.id === row.id)?.name ?? 'New service ' + (index + 1)}</legend>
          <label>Service name<input name={'service-name-' + index} maxLength={60} required value={row.name}
            onChange={(event) => update(row.id, { name: event.target.value })} /></label>
          <label>Delivery mode<select value={row.mode} onChange={(event) => update(row.id, { mode: event.target.value === 'in-house' ? 'in-house' : 'courier' })}>
            <option value="courier">Third-party courier</option><option value="in-house">In-house delivery</option>
          </select></label>
          <label className="delivery-check"><input type="checkbox" checked={row.enabled} onChange={(event) => update(row.id, { enabled: event.target.checked })} /> Service enabled</label>
          <label className="delivery-check"><input type="checkbox" checked={row.cod} onChange={(event) => update(row.id, { cod: event.target.checked })} /> Service supports COD</label>
          <fieldset className="delivery-service-zones"><legend>Service coverage</legend>
            {zoneIds.map(zone => <label className="delivery-check" key={zone}>
              <input type="checkbox" checked={row.zones.includes(zone)} onChange={(event) => update(row.id, {
                zones: event.target.checked ? [...row.zones, zone] : row.zones.filter(value => value !== zone),
              })} /> {deliveryZones[zone]}</label>)}
          </fieldset>
          {!latest.couriers.some(service => service.id === row.id) && <button className="row-action" type="button"
            onClick={() => setCouriers(current => current.filter(service => service.id !== row.id))}>Discard new service</button>}
        </fieldset>)}
      </div>
    </section>
    <section className="panel">
      <PanelHead title="Parcel surcharges" description="The sample parcel incurs each fee independently when it exceeds that threshold. The standard shipping waiver leaves both surcharges payable." />
      <div className="delivery-zone-grid">
        <fieldset><legend>Heavy parcel</legend>
          <label>Weight threshold (grams)<input name="heavy-threshold" type="number" min="1" max="100000" required defaultValue={latest.heavy.threshold} /></label>
          <AmountField name="heavy-fee" label="Heavy fee (PHP)" value={latest.heavy.fee} />
        </fieldset>
        <fieldset><legend>Oversized parcel</legend>
          <label>Longest side threshold (cm)<input name="oversized-threshold" type="number" min="1" max="100000" required defaultValue={latest.oversized.threshold} /></label>
          <AmountField name="oversized-fee" label="Oversized fee (PHP)" value={latest.oversized.fee} />
        </fieldset>
      </div>
    </section>
    <section className="panel delivery-publish">
      <label>Effective date (Asia/Manila)<input name="effectiveOn" type="date" min={minDay} required defaultValue={minDay} /></label>
      <button className="row-action" type="submit">Publish preview version</button>
      {error && <p role="alert">{error}</p>}
    </section>
  </form>
}

function ShipmentCard({ shipment }: { shipment: Shipment }) {
  const { role } = useAdmin()
  const [error, setError] = useState('')
  const { quote } = shipment
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const tracking = String(new FormData(event.currentTarget).get('tracking') ?? '')
    try {
      deliveryPreview.advance(role, shipment.reference, shipment.status, tracking)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The shipment could not be updated.')
    }
  }
  return <article>
    <h3>{shipment.reference}</h3><Status value={shipment.status} />
    <p>{quote.destination.city}, {quote.destination.province} · {quote.courier.name} · {modeLabel(quote.courier.mode)}</p>
    <p>Shipping {money(quote.shipping / 100)} · Accepted rate version {quote.version}</p>
    {shipment.tracking && <p>Tracking reference {shipment.tracking}</p>}
    <p><Link to={'/track-order?ref=' + shipment.reference}>Open customer tracking preview</Link></p>
    {(shipment.status === 'Preparing' || shipment.status === 'Dispatched') && <form onSubmit={submit}>
      {shipment.status === 'Preparing' && <label>Fictional tracking reference<input name="tracking" required minLength={3} maxLength={40} /></label>}
      <button className="row-action" type="submit">{shipment.status === 'Preparing' ? 'Mark as dispatched' : 'Mark as delivered'}</button>
      {error && <p role="alert">{error}</p>}
    </form>}
  </article>
}

export default function DeliveryWorkspace() {
  const versions = useSyncExternalStore(deliveryPreview.subscribe, deliveryPreview.getVersions)
  const shipments = useSyncExternalStore(deliveryPreview.subscribe, deliveryPreview.getShipments)
  const [notice, setNotice] = useState('')
  const today = manilaDeliveryDay()
  const active = activeDeliveryVersion(versions, today)
  const latest = versions[versions.length - 1]
  return <div className="delivery-workspace">
    <PageHeading title="Delivery management" description="Fictional coverage, shipping rates, delivery services and shipments for this browser visit." />
    <section className="panel">
      <PanelHead title="Rate versions" description={active ? `Version ${active.id} is active for ${today} Manila.` : 'No version is active for this Manila date.'} />
      <details><summary>Version history</summary>
        <ul>{versions.slice().reverse().map(row => <li key={row.id}>Version {row.id} · {row.effectiveOn}{row.id === active?.id ? ' · Active' : row.effectiveOn > today ? ' · Scheduled' : ' · Superseded'}</li>)}</ul>
      </details>
      <p>Editing version {latest.id}. Publishing creates a new version.</p>
      <p role="status">{notice}</p>
    </section>
    <DeliverySettingsForm key={latest.id} latest={latest} today={today}
      saved={(version) => setNotice(`Version ${version.id} published for ${version.effectiveOn} Manila.`)} />
    <section className="panel delivery-shipments">
      <PanelHead title="Preview shipments" description="Delivery confirmations from this browser visit appear here. Dispatch and tracking are simulated." />
      {shipments.length ? shipments.map(shipment => <ShipmentCard key={shipment.reference} shipment={shipment} />)
        : <p>No delivery previews have been recorded.</p>}
    </section>
  </div>
}
