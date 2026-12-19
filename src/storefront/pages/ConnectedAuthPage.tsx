import { ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { useAuth } from '../../services/auth-context'
import { registerCustomer, requestAuthEmail, signInWithPassword } from '../../services/auth-actions'
import { safeReturn } from '../../services/auth-rules'
import { configuredEnvironment } from '../../services/supabase'
import { usePageTitle } from '../../hooks/usePageTitle'
import Button from '../components/Button'
import Field from '../components/Field'
import Logo from '../components/Logo'

export default function ConnectedAuthPage({ register = false }: { register?: boolean }) {
  usePageTitle(register ? 'Create account' : 'Customer login')
  const auth = useAuth()
  const [params] = useSearchParams()
  const next = safeReturn(params.get('next'))
  const [email, setEmail] = useState('')
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const enabled = auth.mode === 'connected'
  const testLabel = configuredEnvironment === 'development' ? 'Development' : configuredEnvironment === 'staging' ? 'Staging' : ''

  if (auth.recovery) return <Navigate to="/auth/callback" replace />
  if (auth.access?.role === 'customer') return <Navigate to={next} replace />

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !enabled) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const password = String(fields.get('password') ?? '')
    const confirmation = String(fields.get('confirmation') ?? '')
    for (const name of ['password', 'confirmation']) {
      const input = form.elements.namedItem(name)
      if (input instanceof HTMLInputElement) input.value = ''
    }
    setBusy(true)
    setFeedback('')
    const result = register
      ? await registerCustomer({ email: email.trim(), password, confirmation,
        name: String(fields.get('name') ?? '').trim(), phone: String(fields.get('phone') ?? '').trim() })
      : await signInWithPassword(email.trim(), password)
    setFeedback(result)
    setBusy(false)
  }

  async function emailLink(resend: boolean) {
    if (busy || !enabled) return
    setBusy(true)
    setFeedback(await requestAuthEmail(email.trim(), resend))
    setBusy(false)
  }

  return <div className="auth-page">
    <div className="auth-art">
      <Logo />
      <div><span className="kicker">Welcome to the fandom</span>
        <h1>More perks.<br />Less waiting.</h1>
        <p>Manage your profile and save delivery addresses.</p>
      </div>
      <aside><ShieldCheck /> {enabled ? `${testLabel ? testLabel + ' · ' : ''}Verified accounts` : 'Sign-in unavailable'}</aside>
    </div>
    <form className="auth-form" onSubmit={submit}>
      <Link className="back-link" to="/cart"><ArrowLeft size={15} /> Back to bag</Link>
      <span className="kicker">{register ? 'Create account' : 'Customer login'}</span>
      <h2>{register ? 'Join Kpop Haven' : 'Welcome back'}</h2>
      {!enabled || auth.status === 'unavailable' ? <p role="alert">The sign-in connection could not be verified.</p>
        : auth.status === 'loading' ? <p role="status">Checking your session…</p>
        : <p>{register ? 'Verify your email address to activate your account.' : 'Sign in with your verified email address.'}</p>}
      {auth.session && auth.status !== 'loading' && <>
        <p>{auth.access?.role === 'staff' || auth.access?.role === 'admin'
          ? <Link to="/admin">Open the staff workspace</Link> : 'This session cannot open a customer account.'}</p>
        <Button variant="secondary" onClick={async () => {
          if (!await auth.signOut()) setFeedback('Sign-out failed. Try again.')
        }}>Sign out</Button>
      </>}
      {register && <Field label="Full name" name="name" autoComplete="name" maxLength={100} />}
      <Field label="Email address" name="email" type="email" autoComplete="email" value={email}
        onChange={setEmail} />
      {register && <Field label="Mobile number" name="phone" type="tel" autoComplete="tel" maxLength={30} />}
      <Field label="Password" name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'}
        placeholder={register ? 'At least 10 characters' : undefined} />
      {register && <Field label="Confirm password" name="confirmation" type="password" autoComplete="new-password" />}
      {feedback && <p role="status">{feedback}</p>}
      <Button type="submit" className="full" disabled={!enabled || busy || auth.status === 'loading' || Boolean(auth.session)}>
        {busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'} <ArrowRight size={16} />
      </Button>
      <p className="auth-switch">
        {register ? 'Already have an account?' : 'New to Kpop Haven?'}{' '}
        <Link to={(register ? '/login' : '/register') + '?next=' + encodeURIComponent(next)}>
          {register ? 'Login' : 'Create account'}
        </Link>
      </p>
      {!register && <button type="button" className="forgot" disabled={!enabled || busy}
        onClick={() => void emailLink(false)}>Forgot password? Send email reset link</button>}
      <button type="button" className="forgot" disabled={!enabled || busy}
        onClick={() => void emailLink(true)}>Resend verification email</button>
    </form>
  </div>
}
