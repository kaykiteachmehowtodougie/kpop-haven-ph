import { useState, type FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useAuth } from '../../services/auth-context'
import { requestAuthEmail, signInWithPassword } from '../../services/auth-actions'
import { safeReturn } from '../../services/auth-rules'
import { useAdmin } from '../context'
import Icon from '../components/Icon'
import '../../styles/admin.css'

export default function AdminLoginPage() {
  usePageTitle('Admin login')
  const { setRole } = useAdmin()
  const auth = useAuth()
  const [params] = useSearchParams()
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const demo = auth.mode === 'demo'
  const enabled = auth.mode === 'connected'

  if (auth.recovery) return <Navigate to="/auth/callback" replace />
  if (auth.access?.role === 'staff' || auth.access?.role === 'admin') {
    return <Navigate to={safeReturn(params.get('next'), true)} replace />
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !enabled) return
    const password = event.currentTarget.elements.namedItem('password')
    if (!(password instanceof HTMLInputElement)) return
    const value = password.value
    password.value = ''
    setBusy(true)
    setFeedback(await signInWithPassword(email.trim(), value))
    setBusy(false)
  }

  return <div className="admin">
    <main className="login-page">
      <section className="login-brand-panel">
        <div className="login-brand"><span className="brand-mark">K</span><span>K-POP HAVEN <small>PH</small></span></div>
        <div className="login-message"><p>STORE OPERATIONS</p><h1>Keep every order<br />moving in harmony.</h1>
          <span>Manage products, customers, inventory, and fulfillment from one focused workspace.</span>
        </div>
        <div className="login-status"><i aria-hidden="true" /><span>
          <strong>{demo ? 'Local demonstration' : 'Connected development'}</strong>
          <small>{demo ? 'Credentials are disabled' : 'Authorized staff sign-in'}</small>
        </span></div>
      </section>
      <section className="login-form-panel" aria-labelledby="login-title">
        <div className="login-card">
          <p className="eyebrow">K-POP HAVEN PH</p><h2 id="login-title">Welcome back</h2>
          <p className="login-intro">{demo ? 'Admin login preview. Choose a role to inspect its workspace.'
            : 'Use your assigned staff or administrator account.'}</p>
          <form onSubmit={submit}>
            <div className="preview-credentials">
              <label className="login-field"><span>Email address</span>
                <input type="email" autoComplete="email" placeholder="name@example.com" value={email}
                  onChange={(event) => setEmail(event.target.value)} required disabled={!enabled} />
              </label>
              <label className="login-field"><span>Password</span>
                <input name="password" type="password" autoComplete="current-password"
                  placeholder={demo ? 'Unavailable in preview' : 'Password'} required disabled={!enabled} />
              </label>
            </div>
            {auth.status === 'loading' && !demo && <p role="status">Checking your session…</p>}
            {auth.status === 'unavailable' && <p role="alert">The development connection or access could not be verified.</p>}
            {auth.session && auth.status === 'ready' && <p role="alert">This account does not have workspace access.</p>}
            {feedback && <p role="status">{feedback}</p>}
            <button className="login-submit" type="submit"
              disabled={!enabled || busy || auth.status === 'loading' || Boolean(auth.session)}>
              {busy ? 'Signing in…' : 'Sign in'} <Icon name="chevron" size={16} />
            </button>
          </form>
          <nav className="admin-login-links" aria-label={demo ? 'Workspace previews' : 'Sign-in options'}>
            {demo ? <>
              <Link to="/admin" onClick={() => setRole('admin')}>Open administrator preview</Link>
              <Link to="/admin" onClick={() => setRole('staff')}>Open staff preview</Link>
            </> : auth.session ? <button type="button" className="row-action" onClick={async () => {
              if (!await auth.signOut()) setFeedback('Sign-out failed. Try again.')
            }}>Sign out</button> : enabled && <button type="button" className="row-action" disabled={busy} onClick={async () => {
              setBusy(true)
              setFeedback(await requestAuthEmail(email.trim(), false))
              setBusy(false)
            }}>Forgot password?</button>}
            <Link to="/">Return to storefront</Link>
          </nav>
        </div>
      </section>
    </main>
  </div>
}
