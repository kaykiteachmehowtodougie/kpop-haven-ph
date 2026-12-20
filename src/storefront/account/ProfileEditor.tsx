import { Check, CircleAlert, User } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import type { CustomerProfile } from '../StorefrontContext'
import Button from '../components/Button'
import { phoneDigits } from '../../utils/phone'

export default function ProfileEditor({
  profile,
  onSave,
  connected = false,
}: {
  profile: CustomerProfile
  onSave: (profile: CustomerProfile) => void | Promise<void>
  connected?: boolean
}) {
  const [draft, setDraft] = useState(profile)
  const [error, setError] = useState('')
  const [invalid, setInvalid] = useState<keyof CustomerProfile>()
  const errorId = useId()
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  const updateField = (field: keyof CustomerProfile, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }))
    setError('')
    setInvalid(undefined)
    setSaved(false)
  }

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    function reject(field: keyof CustomerProfile, message: string) {
      setInvalid(field)
      setError(message)
      const input = form.elements.namedItem(field)
      if (input instanceof HTMLInputElement) input.focus()
    }
    if (!draft.fullName.trim()) return reject('fullName', 'Enter your full name.')
    if (!connected && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email)) return reject('email', 'Enter a valid email address.')
    if ((!connected || draft.phone.trim()) && draft.phone.replace(/\D/g, '').length < 10) return reject('phone', 'Enter a valid phone number.')

    const normalized = {
      ...draft,
      fullName: draft.fullName.trim(),
      email: draft.email.trim().toLowerCase(),
      phone: draft.phone.trim(),
      favoriteArtist: draft.favoriteArtist.trim(),
    }
    setBusy(true)
    setError('')
    try {
      await onSave(normalized)
      setDraft(normalized)
      setSaved(true)
    } catch {
      setError('Could not save your profile. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="profile-editor" onSubmit={saveProfile}>
      <div className="profile-editor__head">
        <span>
          <User />
        </span>
        <div>
          <h2>Profile details</h2>
          <p>Keep your contact information up to date for smoother checkout.</p>
        </div>
      </div>
      <div className="profile-editor__fields">
        <label className="field">
          <span>Full name</span>
          <input
            name="fullName"
            autoComplete="name"
            disabled={busy}
            aria-invalid={invalid === 'fullName'} aria-describedby={invalid === 'fullName' ? errorId : undefined}
            value={draft.fullName}
            onChange={(event) => updateField('fullName', event.target.value)}
          />
        </label>
        <label className="field">
          <span>Email address</span>
          <input
            name="email"
            autoComplete="email"
            inputMode="email"
            type="email"
            readOnly={connected}
            disabled={busy}
            aria-invalid={invalid === 'email'} aria-describedby={invalid === 'email' ? errorId : undefined}
            value={draft.email}
            onChange={(event) => updateField('email', event.target.value)}
          />
        </label>
        <label className="field">
          <span>Phone number</span>
          <input
            name="phone"
            autoComplete="tel"
            inputMode="numeric"
            disabled={busy}
            aria-invalid={invalid === 'phone'} aria-describedby={invalid === 'phone' ? errorId : undefined}
            value={draft.phone}
            onChange={(event) => updateField('phone', phoneDigits(event.target.value))}
          />
        </label>
        <label className="field">
          <span>
            Favorite artist <small>Optional</small>
          </span>
          <input
            disabled={busy}
            value={draft.favoriteArtist}
            onChange={(event) => updateField('favoriteArtist', event.target.value)}
          />
        </label>
      </div>
      {error && (
        <div id={errorId} className="profile-editor__message is-error" role="alert">
          <CircleAlert size={16} />
          {error}
        </div>
      )}
      {saved && (
        <div className="profile-editor__message is-success" role="status">
          <Check size={16} />
          Profile saved.
        </div>
      )}
      <div className="profile-editor__actions">
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setDraft(profile)
            setError('')
            setInvalid(undefined)
            setSaved(false)
          }}
        >
          Cancel changes
        </Button>
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</Button>
      </div>
    </form>
  )
}
