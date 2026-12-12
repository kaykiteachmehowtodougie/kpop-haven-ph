import { ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import Button from '../components/Button'
import Field from '../components/Field'
import Logo from '../components/Logo'
import ConnectedAuthPage from './ConnectedAuthPage'
import { appMode } from '../../services/supabase'

function DemoAuthPage({ register = false }: { register?: boolean }) {
  usePageTitle(register ? 'Create account' : 'Customer login')
  const navigate = useNavigate()
  const [notice, setNotice] = useState('')
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const password = event.currentTarget.elements.namedItem('password')
    if (password instanceof HTMLInputElement && password.value.length < 8) {
      setNotice('Use at least eight characters in the fictional preview password.')
      password.focus()
      return
    }
    event.currentTarget.reset()
    setNotice('Form preview complete. You can explore the sample account or checkout below.')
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
          <ShieldCheck /> Preview only. Use fictional information. Authentication is pending.
        </aside>
      </div>
      <form className="auth-form" onSubmit={submit}>
        <button type="button" className="back-link" onClick={() => navigate('/cart')}>
          <ArrowLeft size={15} /> Back to bag
        </button>
        <span className="kicker">{register ? 'Create account' : 'Customer login'}</span>
        <h2>{register ? 'Join Kpop Haven' : 'Welcome back'}</h2>
        <p>
          Use fictional information to preview {register ? 'registration' : 'login'}.
        </p>
        {register && <Field label="Full name" name="name" placeholder="Juan Dela Cruz" />}
        <Field label="Email address" name="email" type="email" placeholder="you@example.com" />
        {register && <Field label="Mobile number" name="phone" placeholder="+63 9XX XXX XXXX" />}
        <Field
          autoComplete="off"
          label="Password"
          name="password"
          type="password"
          placeholder="At least 8 characters"
        />
        {notice && <p role="status">{notice}</p>}
        <Button type="submit" className="full">
          {register ? 'Preview registration' : 'Preview login'} <ArrowRight size={16} />
        </Button>
        <button type="button" className="google-button" onClick={() => setNotice('Google sign-in is not connected in this preview.')}>
          G <span>Continue with Google (demo)</span>
        </button>
        <p className="auth-switch">
          {register ? 'Already have an account?' : 'New to Kpop Haven?'}{' '}
          <Link to={register ? "/login" : "/register"}>{register ? "Login" : "Create account"}</Link>
        </p>
        {!register && (
          <button type="button" className="forgot" onClick={() => setNotice('Password reset email is unavailable in this preview.')}>
            Forgot password? Send email reset link
          </button>
        )}
        <p className="auth-preview-links"><Link to="/account">Explore account preview</Link> · <Link to="/checkout">Preview checkout</Link></p>
      </form>
    </div>
  )
}

export default function AuthPage({ register = false }: { register?: boolean }) {
  return appMode === 'demo' ? <DemoAuthPage register={register} /> : <ConnectedAuthPage register={register} />
}
