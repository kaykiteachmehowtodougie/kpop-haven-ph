import { Check, CircleAlert, User } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type { CustomerProfile } from '../StorefrontContext'
import Button from '../components/Button'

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
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  const updateField = (field: keyof CustomerProfile, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }))
    setError('')
    setSaved(false)
  }

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    if (!draft.fullName.trim() || (!connected && (!draft.email.trim() || !draft.phone.trim()))) {
      setError(connected ? 'Enter your full name.' : 'Name, email, and phone number are required.')
      return
    }
    if (!connected && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email)) {
      setError('Enter a valid email address.')
      return
    }
    if (draft.phone.trim() && draft.phone.replace(/\D/g, '').length < 10) {
      setError('Enter a valid phone number.')
      return
    }

    const normalized = {
      ...draft,
      fullName: draft.fullName.trim(),
      email: draft.email.trim().toLowerCase(),
      phone: draft.phone.trim(),
      favoriteArtist: draft.favoriteArtist.trim(),
    }
    setBusy(true)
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
            autoComplete="name"
            value={draft.fullName}
            onChange={(event) => updateField('fullName', event.target.value)}
          />
        </label>
        <label className="field">
          <span>Email address</span>
          <input
            autoComplete="email"
            inputMode="email"
            type="email"
            readOnly={connected}
            value={draft.email}
            onChange={(event) => updateField('email', event.target.value)}
          />
        </label>
        <label className="field">
          <span>Phone number</span>
          <input
            autoComplete="tel"
            inputMode="tel"
            value={draft.phone}
            onChange={(event) => updateField('phone', event.target.value)}
          />
        </label>
        <label className="field">
          <span>
            Favorite artist <small>Optional</small>
          </span>
          <input
            value={draft.favoriteArtist}
            onChange={(event) => updateField('favoriteArtist', event.target.value)}
          />
        </label>
      </div>
      {error && (
        <div className="profile-editor__message is-error" role="alert">
          <CircleAlert size={16} />
          {error}
        </div>
      )}
      {saved && (
        <div className="profile-editor__message is-success" role="status">
          <Check size={16} />
          {connected ? 'Profile saved.' : 'Sample profile updated for this visit.'}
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
