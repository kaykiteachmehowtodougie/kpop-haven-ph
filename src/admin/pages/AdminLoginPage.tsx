import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { Eye, EyeOff, ShieldCheck, Store, Users } from 'lucide-react'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useAuth } from '../../services/auth-context'
import { requestAuthEmail, signInWithPassword } from '../../services/auth-actions'
import { safeReturn } from '../../services/auth-rules'
import { configuredEnvironment } from '../../services/supabase'
import { useAdmin } from '../context'
import AdminAuthenticator from './AdminAuthenticator'
import Icon from '../components/Icon'
import { previewAdminId, previewStaffId } from '../branch-preview/preview'
import '../../styles/admin.css'
import './workspace-login.css'

type Fixture = { id: string; name: string; branch: string | null; role: 'admin' | 'staff' | 'manager' }

function PreviewLogin() {
  const { preview } = useAdmin()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const administrator: Fixture = { id: previewAdminId, name: 'Organization Administrator', branch: null, role: 'admin' }
  const defaultStaff = preview?.staff.find(item => item.id === previewStaffId) ?? preview?.staff[0]
  const staff = [...(defaultStaff ? [{ ...defaultStaff, id: 'staff', name: 'Staff' }] : []), ...(preview?.staff ?? [])]
  const managers = preview?.managers ?? []
  const fixture = [administrator, ...staff, ...managers].find(item => item.id === params.get('fixture'))
  const next = params.get('next')
  const safeNext = next && /^\/admin(?:\/|\?|$)/.test(next) && !/[\\\s#]/.test(next) && !next.startsWith('/admin/login') ? next : '/admin'
  const fixtureLink = (id: string) => '/admin/login?' + new URLSearchParams({ fixture: id, ...(next ? { next } : {}) })
  const groups = [
    { title: 'Organization Administrator', icon: ShieldCheck, description: 'Manage store operations, approvals and reporting.', entries: [administrator] },
    { title: 'Staff workspace', icon: Users, description: 'Handle orders and stock for the assigned branch.', entries: staff },
    { title: 'Branch Manager workspace', icon: Store, description: 'Review branch operations and team activity.', entries: managers },
  ]
  const selectedId = fixture?.id
  useEffect(() => {
    if (selectedId) heading.current?.focus()
  }, [selectedId])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!fixture || !confirmed || !preview) {
      setError('Choose an available fictional account and confirm before signing in.')
      return
    }
    preview.signIn(fixture.id === 'staff' && defaultStaff ? defaultStaff.id : fixture.id)
    const target = fixture.role === 'manager' && !/^\/admin\/branch(?:\/|\?|$)/.test(safeNext) ? '/admin/branch' : safeNext
    navigate(target, { replace: true })
  }

  return <div className="admin workspace-login">
    <main className="workspace-login-main">
      <header className="workspace-login-header">
        <Link className="login-brand" to="/"><span className="brand-mark" aria-hidden="true">K</span><span>K-POP HAVEN <small>PH</small></span></Link>
      </header>
      <div className="workspace-login-grid">
        <section className="workspace-login-options" aria-labelledby="workspace-login-title">
          <h1 id="workspace-login-title">Workspace sign-in</h1>
          <p>Choose the role and branch you want to demonstrate.</p>
          <nav className="admin-login-links workspace-role-groups" aria-label="Workspace previews">
            {groups.map(({ title, icon: RoleIcon, description, entries }) => <section key={title}>
              <h2>{title}</h2><div className="workspace-role-grid">
                {entries.map(entry => <Link key={entry.id} to={fixtureLink(entry.id)} replace
                  aria-current={entry.id === fixture?.id ? 'true' : undefined}
                  onClick={() => { setConfirmed(false); setError('') }} className="workspace-role-card">
                  <RoleIcon aria-hidden="true" size={21} />
                  <strong>{entry.name.replace(/ fixture$/, '')}</strong>
                  <span>{entry.branch ? entry.branch + ' Branch' : 'Organization-wide'}</span>
                  <span>{description}</span>
                  <span className="workspace-role-action">Choose account <Icon name="chevron" size={15} /></span>
                </Link>)}
              </div>
            </section>)}
          </nav>
        </section>
        <section className="workspace-login-card" aria-labelledby="fixture-title">
          <ShieldCheck aria-hidden="true" size={28} />
          <h2 id="fixture-title" tabIndex={-1} ref={heading}>{fixture ? fixture.name.replace(/ fixture$/, '') : 'Sign in to a preview'}</h2>
          <p>{fixture ? fixture.branch ? fixture.branch + ' Branch' : 'Organization-wide workspace' : 'Select a fictional account to continue.'}</p>
          {params.has('fixture') && !fixture && <p role="alert">This fictional account is unavailable. Choose an account from the list.</p>}
          {fixture && <form onSubmit={submit}>
            <p>{fixture.role === 'staff' ? 'This preview uses an explicit fixture confirmation.' : 'Simulated two-step verification follows sign-in.'} No password is needed.</p>
            <label className="workspace-confirm"><input type="checkbox" required checked={confirmed}
              onChange={event => { setConfirmed(event.target.checked); setError('') }} />Confirm fictional account sign-in</label>
            {error && <p role="alert">{error}</p>}
            <button className="login-submit" type="submit">Sign in to preview <Icon name="chevron" size={16} /></button>
          </form>}
          <div className="workspace-login-help">
            <Link to="/admin/password-preview">Forgot password? Try fictional recovery</Link>
            <Link to="/">Return to storefront</Link>
          </div>
        </section>
      </div>
    </main>
  </div>
}

export default function AdminLoginPage() {
  usePageTitle('Workspace sign-in')
  const { mode } = useAuth()
  const [params] = useSearchParams()
  return mode === 'demo' ? <PreviewLogin key={params.get('fixture')} /> : <ConnectedWorkspaceLogin />
}

function ConnectedWorkspaceLogin() {
  const auth = useAuth()
  const [params] = useSearchParams()
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const enabled = auth.mode === 'connected'
  const testLabel = configuredEnvironment === 'development' ? 'Development workspace' : configuredEnvironment === 'staging' ? 'Staging workspace' : ''

  if (auth.recovery) return <Navigate to="/auth/callback" replace />
  if (auth.adminStep && auth.session) {
    return <AdminAuthenticator key={auth.session.user.id} step={auth.adminStep} />
  }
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
          <strong>{enabled ? testLabel || 'Staff workspace' : 'Workspace unavailable'}</strong>
          <small>Authorized staff sign-in</small>
        </span></div>
      </section>
      <section className="login-form-panel" aria-labelledby="login-title">
        <div className="login-card">
          <p className="eyebrow">K-POP HAVEN PH</p><h2 id="login-title">Welcome back</h2>
          <p className="login-intro">Use your assigned staff or administrator account. Administrators also need an authenticator code.</p>
          <form onSubmit={submit}>
            <div className="preview-credentials">
              <label className="login-field"><span>Email address</span>
                <input type="email" autoComplete="email" placeholder="name@example.com" value={email}
                  onChange={(event) => setEmail(event.target.value)} required disabled={!enabled} />
              </label>
              <label className="login-field"><span>Password</span>
                <input name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password"
                  required disabled={!enabled} />
              </label>
              <button type="button" className="row-action" onClick={() => setShowPassword(value => !value)} disabled={!enabled}>
                {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                {showPassword ? 'Hide password' : 'Show password'}
              </button>
            </div>
            {auth.status === 'loading' && <p role="status">Checking your session…</p>}
            {auth.status === 'unavailable' && <p role="alert">The workspace connection or access could not be verified.</p>}
            {auth.session && auth.status === 'ready' && <p role="alert">This account does not have workspace access.</p>}
            {feedback && <p role="status">{feedback}</p>}
            <button className="login-submit" type="submit"
              disabled={!enabled || busy || auth.status === 'loading' || Boolean(auth.session)}>
              {busy ? 'Signing in…' : 'Sign in'} <Icon name="chevron" size={16} />
            </button>
          </form>
          <nav className="admin-login-links" aria-label="Sign-in options">
            {auth.session ? <button type="button" className="row-action" onClick={async () => {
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
