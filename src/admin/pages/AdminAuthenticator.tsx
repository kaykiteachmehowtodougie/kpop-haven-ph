import { useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../services/auth-context'
import { supabase } from '../../services/supabase'

export default function AdminAuthenticator({ step }: { step: 'enroll' | 'challenge' }) {
  const auth = useAuth()
  const [setup, setSetup] = useState<{ id: string; qr: string }>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const disabled = busy || auth.status === 'loading'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || disabled || pending.current) return
    pending.current = true
    setBusy(true)
    setMessage('')
    const input = event.currentTarget.elements.namedItem('code')
    try {
      const mfa = supabase.auth.mfa
      const factors = await mfa.listFactors()
      if (factors.error) throw factors.error
      const enrolled = factors.data.totp.find(f => f.status === 'verified')
      if (step === 'enroll' && !setup) {
        if (enrolled) {
          auth.refreshAccess()
          return
        }
        const result = await mfa.enroll({ factorType: 'totp', issuer: 'K-Pop Haven PH' })
        if (result.error) throw result.error
        setSetup({ id: result.data.id, qr: result.data.totp.qr_code })
        return
      }
      const factorId = step === 'enroll' ? setup?.id : enrolled?.id
      if (!factorId || !(input instanceof HTMLInputElement)) {
        setMessage('No eligible authenticator. Contact your Super Admin for verified recovery.')
        return
      }
      const code = input.value.trim()
      input.value = ''
      if (!/^[0-9]{6}$/.test(code)) {
        setMessage('Enter the six digits from your authenticator.')
        return
      }
      const result = await mfa.challengeAndVerify({ factorId, code })
      if (result.error) throw result.error
      // The provider rechecks membership and server assurance with the new session.
      auth.refreshAccess()
    } catch {
      setMessage('Verification failed. Check your authenticator and try again with a fresh code.')
    } finally {
      setBusy(false)
      pending.current = false
    }
  }

  return <div className="admin">
    <main className="login-form-panel" style={{ minHeight: '100dvh' }}>
      <section className="login-card" aria-labelledby="mfa-title">
        <p className="eyebrow">K-POP HAVEN PH / Administrator</p>
        <h1 id="mfa-title">{step === 'enroll' ? 'Set up your authenticator' : 'Verify your sign-in'}</h1>
        <p className="login-intro">{step === 'challenge' ? 'Enter the current code from your enrolled authenticator.' :
          'Scan the private QR code with your authenticator app, then verify the first code. Never share this image.'}</p>
        <form onSubmit={submit}>
          {step === 'enroll' && setup && <img width="200" height="200" src={setup.qr} alt="Private authenticator setup QR code" />}
          {(step === 'challenge' || setup) && <label className="login-field">Authenticator code
            <input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required readOnly={disabled} />
          </label>}
          {message && <p role="alert">{message}</p>}
          <button type="submit" className="login-submit" disabled={disabled}>
            {step === 'enroll' && !setup ? 'Create QR code' : 'Verify code'}
          </button>
        </form>
        <p>Lost your device? Contact your Super Admin for identity verification and recovery.</p>
        <button type="button" className="row-action" disabled={busy} onClick={async () => {
          if (!await auth.signOut()) setMessage('Sign-out failed. Try again.')
        }}>Sign out</button>
      </section>
    </main>
  </div>
}
