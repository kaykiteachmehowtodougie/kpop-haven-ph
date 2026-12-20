import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useAuth } from '../../services/auth-context'
import { authCallbackPath, passwordIssue } from '../../services/auth-rules'
import { authCallbackUrl, supabase } from '../../services/supabase'
import Button from '../components/Button'
import Field from '../components/Field'
import Logo from '../components/Logo'

type CallbackResult = { status: 'verified' | 'recovery' | 'invalid'; userId?: string }
let queryInProgress: Promise<CallbackResult> | undefined

function callbackResult(): Promise<CallbackResult> {
  if (queryInProgress) return queryInProgress
  const client = supabase
  const params = new URLSearchParams(window.location.search)
  const code = params.get('code')
  if (window.location.search || window.location.hash) {
    window.history.replaceState(window.history.state, '', authCallbackPath)
  }
  if (!client || window.location.origin + window.location.pathname !== authCallbackUrl()
    || params.getAll('code').length !== 1 || params.getAll('sb_flow_id').length > 1
    || !code || params.has('error')) return Promise.resolve({ status: 'invalid' })

  queryInProgress = client.auth.exchangeCodeForSession(code, {
    flowId: params.get('sb_flow_id') ?? undefined,
  }).then(({ data, error }) => {
    if (error || !data.session || !data.user?.email_confirmed_at) return { status: 'invalid' }
    return { status: 'redirectType' in data && data.redirectType === 'recovery' ? 'recovery' : 'verified', userId: data.user.id }
  }, () => ({ status: 'invalid' }))
  const pending = queryInProgress
  // Reuse the exchange across Strict Mode's paired effects, then discard the result.
  void pending.finally(() => { if (queryInProgress === pending) queryInProgress = undefined })
  return pending
}

export default function AuthCallbackPage() {
  usePageTitle('Account verification')
  const auth = useAuth()
  const [result, setResult] = useState<CallbackResult>()
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const [updated, setUpdated] = useState(false)
  useEffect(() => {
    let active = true
    void callbackResult().then((value) => { if (active) setResult(value) })
    return () => { active = false }
  }, [])

  const mayReset = auth.recovery && Boolean(auth.session) && (
    result?.status !== 'recovery' || result.userId === auth.session?.user.id
  )
  // Employees cannot choose their own password this way; an administrator resets it.
  const employee = mayReset && auth.access?.role === 'staff'
  if (result?.status === 'verified' && !auth.recovery && auth.access?.role === 'customer' && auth.session?.user.id === result.userId) {
    return <Navigate to="/account" replace />
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !mayReset || employee || auth.status === 'loading' || busy) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const password = String(fields.get('password') ?? '')
    const issue = passwordIssue(password, String(fields.get('confirmation') ?? ''))
    if (issue) { setFeedback(issue); return }
    form.reset()
    setBusy(true)
    setFeedback('')
    try {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) setFeedback('The password could not be updated. Request a new reset link if it expired.')
      else {
        setUpdated(true)
        if (!await auth.signOut()) setFeedback('Password updated. Sign out to finish this recovery session.')
      }
    } catch {
      setFeedback('Password recovery is temporarily unavailable.')
    } finally { setBusy(false) }
  }

  const pending = !result || (result.status === 'recovery' && auth.status === 'loading') ||
    (result.status === 'verified' && auth.status === 'loading')

  return <div className="auth-page">
    <div className="auth-art"><Logo /><div><h1>Your K-pop Haven account.</h1></div></div>
    <form className="auth-form" onSubmit={submit}>
      <h2>{updated ? 'Password updated' : mayReset ? 'Set a new password' : 'Verify your account'}</h2>
      {feedback && <p role="status">{feedback}</p>}
      {updated ? (auth.session ? <Button onClick={async () => {
        if (await auth.signOut()) setFeedback('')
      }}>Sign out</Button> : <Link to="/login">Sign in with your new password</Link>)
        : employee ? <>
          <p role="status">Ask your administrator to reset your password.</p>
          <Button onClick={() => void auth.signOut()}>Sign out</Button>
        </> : mayReset ? <>
          <Field label="New password" name="password" type="password" autoComplete="new-password" />
          <Field label="Confirm password" name="confirmation" type="password" autoComplete="new-password" />
          <Button type="submit" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</Button>
        </> : pending ? <p role="status">Checking your link…</p> : <>
          <p role="status">This link could not be used. Open the latest link in the browser that requested it, or request a new one.</p>
          <Link to="/login">Return to sign-in</Link>
        </>}
    </form>
  </div>
}
