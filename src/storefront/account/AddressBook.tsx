import { CircleAlert, MapPin } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { phoneDigits } from '../../utils/phone'
import { isSuggested, searchStreets } from '../../services/street-search'
import { readDeliveryAreas, type DeliveryArea } from '../../services/delivery-areas'
import type { SavedAddress } from '../StorefrontContext'
import Button from '../components/Button'

const blankAddress = (): SavedAddress => ({
  id: crypto.randomUUID(),
  label: '',
  recipient: '',
  phone: '',
  street: '',
  city: '',
  province: '',
  postalCode: '',
})

export default function AddressBook({
  addresses,
  onSave,
  onRemove,
  onSetDefault,
  addOnly = false,
}: {
  addresses: SavedAddress[]
  onSave: (address: SavedAddress) => void | Promise<void>
  onRemove?: (id: string) => void | Promise<void>
  addOnly?: boolean
  onSetDefault?: (id: string) => Promise<void>
}) {
  const [editing, setEditing] = useState<SavedAddress | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [areas, setAreas] = useState<DeliveryArea[]>()
  const [areasFailed, setAreasFailed] = useState(false)
  const formOpen = editing !== null

  useEffect(() => {
    if (!formOpen) return
    let current = true
    setAreasFailed(false)
    void readDeliveryAreas().then(
      (rows) => { if (current) setAreas(rows) },
      () => { if (current) setAreasFailed(true) },
    )
    return () => { current = false }
  }, [formOpen])

  // Saved addresses may differ in capitalisation from the served list.
  const area = areas?.find((item) =>
    item.city.toLowerCase() === editing?.city.trim().toLowerCase() &&
    item.province.toLowerCase() === editing.province.trim().toLowerCase() &&
    item.postalCode === editing.postalCode.trim())

  const [streets, setStreets] = useState<string[]>([])
  const offered = useRef(new Set<string>())
  const typed = editing?.street ?? ''
  const town = area?.city

  useEffect(() => {
    if (!town) return
    const controller = new AbortController()
    // Waits for a pause in typing; a failed search only means no suggestions.
    const timer = setTimeout(() => {
      void searchStreets(typed, town, controller.signal).then((found) => {
        found.forEach((option) => offered.current.add(town + '|' + option))
        setStreets(found.slice(0, 6))
      }, () => {})
    }, 500)
    return () => { clearTimeout(timer); controller.abort() }
  }, [typed, town])

  async function change(action: () => void | Promise<void>, close = false) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      if (close) setEditing(null)
    } catch {
      setError('Could not update the address book. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const saveAddress = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editing) return
    const required = [
      editing.label,
      editing.recipient,
      editing.phone,
      editing.street,
    ]
    if (required.some((value) => !value.trim())) {
      setError('Complete all address fields before saving.')
      return
    }
    if (!area) {
      setError('Choose a city or town we deliver to.')
      return
    }
    if (busy) return
    // Only streets OpenStreetMap knows in the chosen town are accepted.
    const prefix = area.city + '|'
    let known = isSuggested(editing.street, [...offered.current].filter((item) => item.startsWith(prefix)).map((item) => item.slice(prefix.length)))
    if (!known) {
      setBusy(true)
      try {
        known = isSuggested(editing.street, await searchStreets(editing.street, area.city, AbortSignal.timeout(8000)))
      } catch {
        setError('The street could not be checked right now. Please try again.')
        return
      } finally {
        setBusy(false)
      }
    }
    if (!known) {
      setError('Choose a street from the suggestions.')
      return
    }
    void change(() => onSave({ ...editing, ...area }), true)
  }

  return (
    <div className="address-book">
      <div className="address-book__head">
        {!addOnly && <div>
          <span className="kicker">Delivery details</span>
          <h2>Saved addresses</h2>
          <p>Add and update addresses for a faster checkout.</p>
        </div>}
        {!editing && <Button disabled={busy} onClick={() => setEditing(blankAddress())}>Add address</Button>}
      </div>

      {editing ? (
        <form className="address-form" onSubmit={(event) => void saveAddress(event)}>
          <div className="profile-editor__fields">
            {(
              [
                ['label', 'Address label', 'Home'],
                ['recipient', 'Recipient name', 'Full name'],
                ['phone', 'Phone number', '09XXXXXXXXX'],
              ] as const
            ).map(([field, label, placeholder]) => (
              <label className="field" key={field}>
                <span>{label}</span>
                <input
                  value={editing[field]}
                  inputMode={field === 'phone' ? 'numeric' : undefined}
                  placeholder={placeholder}
                  onChange={(event) => {
                    setEditing({ ...editing, [field]: field === 'phone' ? phoneDigits(event.target.value) : event.target.value })
                    setError('')
                  }}
                />
              </label>
            ))}
            <label className="field">
              <span>City / town</span>
              <select
                value={area?.city ?? ''}
                disabled={!areas}
                onChange={(event) => {
                  const next = areas?.find((item) => item.city === event.target.value)
                  setEditing({ ...editing, city: next?.city ?? '', province: next?.province ?? '', postalCode: next?.postalCode ?? '' })
                  setError('')
                }}
              >
                <option value="">{areas ? 'Choose a city or town' : areasFailed ? 'Not available' : 'Loading…'}</option>
                {areas?.map((item) => <option key={item.city} value={item.city}>{item.city}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Province</span>
              <input value={area?.province ?? ''} placeholder="Filled from city" readOnly />
            </label>
            <label className="field">
              <span>Postal code</span>
              <input value={area?.postalCode ?? ''} placeholder="Filled from city" readOnly />
            </label>
            <label className="field is-wide">
              <span>Street address</span>
              <input
                value={editing.street}
                placeholder="House number, street, barangay"
                list="street-suggestions"
                autoComplete="off"
                maxLength={200}
                onChange={(event) => {
                  setEditing({ ...editing, street: event.target.value })
                  setError('')
                }}
              />
              <datalist id="street-suggestions">
                {area && streets.map((street) => <option key={street} value={street} />)}
              </datalist>
            </label>
          </div>
          {areasFailed && (
            <p className="profile-editor__message is-error" role="alert">
              Delivery areas could not be loaded. Close this form and try again.
            </p>
          )}
          {error && (
            <div className="profile-editor__message is-error" role="alert">
              <CircleAlert size={16} />
              {error}
            </div>
          )}
          <div className="profile-editor__actions">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => { setEditing(null); setError('') }}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save address'}</Button>
          </div>
        </form>
      ) : addOnly ? null : addresses.length ? (
        <div className="address-book__list">
          {addresses.map((address) => (
            <article key={address.id}>
              <span>
                <MapPin />
              </span>
              <div>
                <strong>{address.label}{onSetDefault && address.isDefault ? ' · Default' : ''}</strong>
                <b>{address.recipient}</b>
                <p>
                  {address.street}, {address.city}, {address.province} {address.postalCode}
                </p>
                <small>{address.phone}</small>
              </div>
              <div>
                <Button variant="secondary" disabled={busy} onClick={() => setEditing(address)}>
                  Edit
                </Button>
                {onRemove && <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void change(() => onRemove(address.id))}
                >
                  Remove
                </Button>}
                {onSetDefault && !address.isDefault && <Button variant="ghost" disabled={busy}
                  onClick={() => void change(() => onSetDefault(address.id))}>Make default</Button>}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="address-book__empty">
          <MapPin />
          <strong>No saved addresses</strong>
          <p>Add a delivery address to speed up checkout.</p>
          <Button onClick={() => setEditing(blankAddress())}>Add your first address</Button>
        </div>
      )}
      {!editing && error && <p role="alert" className="profile-editor__message is-error">{error}</p>}
    </div>
  )
}
