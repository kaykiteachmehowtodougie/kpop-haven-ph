import { CircleAlert, MapPin } from 'lucide-react'
import { useState, type FormEvent } from 'react'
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

  const saveAddress = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editing) return
    const required = [
      editing.label,
      editing.recipient,
      editing.phone,
      editing.street,
      editing.city,
      editing.province,
      editing.postalCode,
    ]
    if (required.some((value) => !value.trim())) {
      setError('Complete all address fields before saving.')
      return
    }
    void change(() => onSave(editing), true)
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
        <form className="address-form" onSubmit={saveAddress}>
          <div className="profile-editor__fields">
            {(
              [
                ['label', 'Address label', 'Home'],
                ['recipient', 'Recipient name', 'Full name'],
                ['phone', 'Phone number', '+63'],
                ['street', 'Street address', 'House number, street, barangay'],
                ['city', 'City', 'Quezon City'],
                ['province', 'Province / region', 'Metro Manila'],
                ['postalCode', 'Postal code', '1100'],
              ] as const
            ).map(([field, label, placeholder]) => (
              <label className={`field ${field === 'street' ? 'is-wide' : ''}`} key={field}>
                <span>{label}</span>
                <input
                  value={editing[field]}
                  placeholder={placeholder}
                  onChange={(event) => {
                    setEditing({ ...editing, [field]: event.target.value })
                    setError('')
                  }}
                />
              </label>
            ))}
          </div>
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
