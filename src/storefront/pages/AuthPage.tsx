import { ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import Button from '../components/Button'
import Field from '../components/Field'
import Logo from '../components/Logo'
import ConnectedAuthPage from './ConnectedAuthPage'
import { appMode } from '../../services/supabase'
import { previewCustomerReturn, previewCustomers, signInCustomerPreview, useCustomerPreview } from '../../features/checkout/customer-preview'

function DemoAuthPage({ register = false }: { register?: boolean }) {
  usePageTitle(register ? 'Create account' : 'Customer login')
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const next = previewCustomerReturn(params.get('next'))
  const session = useCustomerPreview()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const returnQuery = params.has('next') ? '?' + new URLSearchParams({ next }) : ''
  const loginPath = '/login' + returnQuery
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!register) {
      const data = new FormData(event.currentTarget)
      const fixture = signInCustomerPreview(String(data.get('fixture') ?? ''), data.get('confirmed') === 'on')
      if (!fixture) setError('Choose an available fictional account and confirm sign-in.')
      else if (!fixture.verified) setError('Verify your email address before continuing. Choose a verified fictional customer to continue the preview.')
      else navigate(next, { replace: true })
      return
    }
    const password = event.currentTarget.elements.namedItem('password')
    if (password instanceof HTMLInputElement && password.value.length < 8) {
      setError('Use at least eight characters in the fictional preview password.')
      password.focus()
      return
    }
    event.currentTarget.reset()
    setShowPassword(false)
    setError('')
    setNotice('Form preview complete. No account was created or email sent. Sign in with a verified fictional customer to continue.')
  }
  return (
    <div className="auth-page">
      <div className="auth-art">
        <Logo />
        <div>
          <span className="kicker">Welcome to the fandom</span>
          <h1>
            More perks.
            <br />
            Less waiting.
          </h1>
          <p>Save your cart, use vouchers, track orders, and keep your wishlist close.</p>
        </div>
        <aside>
          <ShieldCheck /> Presentation Preview — Fictional Accounts and Data Only.
        </aside>
      </div>
      <form className="auth-form" onSubmit={submit} onChange={() => { setError(''); setNotice('') }}>
        <button type="button" className="back-link" onClick={() => navigate('/cart')}>
          <ArrowLeft size={15} /> Back to bag
        </button>
        <span className="kicker">{register ? 'Create account' : 'Customer login'}</span>
        <h2>{register ? 'Join Kpop Haven' : 'Welcome back'}</h2>
        <p>
          {register ? 'Use fictional information to preview registration.' : 'Choose and confirm a fictional customer account. No password is needed.'}
        </p>
        {!register && params.get('reason') === 'required' && <p role="status">Sign in as a verified fictional customer to continue. Your bag will be kept.</p>}
        {!register && !error && (params.get('reason') === 'unverified' || session && !session.verified) &&
          <p role="alert">Verify your email address before continuing. Choose a verified fictional customer for this preview.</p>}
        {!register && <><label className="field"><span>Fictional customer account</span>
          <select name="fixture" defaultValue={params.get('fixture') ?? ''} required onChange={() => setConfirmed(false)}>
            <option value="">Choose an account</option>
            {previewCustomers.map(item => <option value={item.id} key={item.id}>{item.name} · {item.verified ? 'Verified' : 'Email unverified'}</option>)}
          </select></label>
          <label className="auth-fixture-confirm"><input type="checkbox" name="confirmed" required checked={confirmed}
            onChange={event => setConfirmed(event.target.checked)} /> Confirm fictional account sign-in</label></>}
        {register && <>
        <Field label="Full name" name="name" placeholder="Juan Dela Cruz" />
        <Field label="Email address" name="email" type="email" placeholder="you@example.com" />
        <Field label="Mobile number" name="phone" type="tel" placeholder="+63 9XX XXX XXXX" />
        <Field
          autoComplete="off"
          label="Password"
          name="password"
          type={showPassword ? 'text' : 'password'}
          placeholder="At least 8 characters"
        />
        <button className="auth-password-toggle" type="button" onClick={() => setShowPassword(value => !value)}>
          {showPassword ? 'Hide password' : 'Show password'}
        </button>
        </>}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        <Button type="submit" className="full">
          {register ? 'Preview registration' : 'Sign in to customer preview'} <ArrowRight size={16} />
        </Button>
        <p className="auth-switch">
          {register ? 'Already have an account?' : 'New to Kpop Haven?'}{' '}
          <Link to={register ? loginPath : '/register' + returnQuery}>{register ? 'Login' : 'Create account'}</Link>
        </p>
        {!register && <details className="auth-recovery">
          <summary>Forgot your password?</summary>
          <p>Preview accounts have no password. Choose a verified fictional customer above and confirm sign-in. Registration details are not saved and no recovery email is sent.</p>
        </details>}
        <p className="auth-preview-links"><Link to={register ? loginPath : '/admin/login'}>{register ? 'Open customer sign-in' : 'Workspace sign-in'}</Link></p>
      </form>
    </div>
  )
}

export default function AuthPage({ register = false }: { register?: boolean }) {
  return appMode === 'demo' ? <DemoAuthPage register={register} /> : <ConnectedAuthPage register={register} />
}
