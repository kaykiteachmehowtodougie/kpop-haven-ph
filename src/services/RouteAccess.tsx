import { Activity, type ReactNode } from 'react'
import { Link, Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from './auth-context'
import { canEnter, safeReturn } from './auth-rules'
import Skeleton from '../admin/components/Skeleton'

export function AccessMessage({ title, message, workspace = false, retry = false }: { title: string; message: string; workspace?: boolean; retry?: boolean }) {
  const { refreshAccess, signOut, session } = useAuth()
  const Container = workspace ? 'main' : 'section'
  return <Container className={workspace ? 'admin login-page auth-access-message' : 'account-section content-section'} aria-live="polite">
    <div className={workspace ? 'login-card' : ''}>
      <h1>{title}</h1><p>{message}</p>
      {retry && session && <button type="button" className="btn btn-secondary" onClick={refreshAccess}>Retry access check</button>}{' '}
      {session && <button type="button" className="btn btn-secondary" onClick={async () => {
        if (!await signOut()) refreshAccess()
      }}>Sign out</button>}{' '}
      <Link to="/">Return to storefront</Link>
    </div>
  </Container>
}

export function RouteAccess({ workspace = false }: { workspace?: boolean }) {
  const auth = useAuth()
  const { pathname, search } = useLocation()
  if (auth.recovery) return <Navigate to="/auth/callback" replace />
  if (auth.status === 'signed-out') {
    const next = encodeURIComponent(safeReturn(pathname + search, workspace))
    return <Navigate to={(workspace ? '/admin/login' : '/login') + '?next=' + next} replace />
  }
  const permitted = auth.status === 'ready' && auth.access && canEnter(auth.access.role, workspace)
  const rechecking = auth.status === 'loading' || auth.status === 'unavailable'
  const preserve = rechecking && auth.previousAccess && canEnter(auth.previousAccess.role, workspace)
  let feedback: ReactNode
  if (auth.status === 'loading') feedback = <div className="content-section"><Skeleton label="Checking your session…" /></div>
  else if (auth.status === 'unavailable') feedback = <AccessMessage workspace={workspace} retry title="Sign-in unavailable"
    message="Connection or account access could not be verified. Check the site configuration or try again." />
  else if (!permitted) feedback = <AccessMessage workspace={workspace} title="Access unavailable"
    message={auth.access?.role === 'unverified' ? 'Verify your email address before continuing.' : 'This account does not have access to this area.'} />

  return <>
    {(permitted || preserve) && <Activity mode={permitted ? 'visible' : 'hidden'}><Outlet /></Activity>}
    {feedback}
  </>
}
