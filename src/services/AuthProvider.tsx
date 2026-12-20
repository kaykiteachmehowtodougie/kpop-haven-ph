import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { authContext, type AccountAccess, type AuthState } from './auth-context'
import type { AccessRole } from './auth-rules'
import { pageCache } from './page-cache'
import { appMode, supabase } from './supabase'

const accessRoles: AccessRole[] = ['customer', 'staff', 'admin', 'restricted', 'unverified']
const recoveryKey = 'kph-password-recovery-user'

type AccessResult = { access: AccountAccess | null; retryable?: boolean }
type VerifiedAccess = { sessionKey: string; access: AccountAccess }

function sessionIdentity(session: Session | null | undefined) {
  if (!session) return undefined
  // The session identifier only scopes retained UI state. The database verifies access.
  try {
    const payload = session.access_token.split('.')[1]
    const claims: { session_id?: unknown } = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/')))
    if (typeof claims.session_id === 'string') return session.user.id + ':' + claims.session_id
  } catch { /* Tokens without a readable session ID are scoped to the exact token. */ }
  return session.access_token
}

function readRecoveryUser() {
  try { return sessionStorage.getItem(recoveryKey) }
  catch { return null }
}

function saveRecoveryUser(userId: string | null) {
  try {
    if (userId) sessionStorage.setItem(recoveryKey, userId)
    else sessionStorage.removeItem(recoveryKey)
  } catch { /* Recovery remains available for this page when storage is restricted. */ }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [recoveryUser, setRecoveryUser] = useState(readRecoveryUser)
  const [revision, setRevision] = useState(0)
  const [resolved, setResolved] = useState<{ token: string; revision: number; access: AccountAccess | null }>()
  const [verified, setVerified] = useState<VerifiedAccess>()
  const [signingOut, setSigningOut] = useState(false)
  const refreshAccess = useCallback(() => setRevision((value) => value + 1), [])
  const token = session?.access_token
  const sessionKey = sessionIdentity(session)

  useEffect(() => {
    const client = supabase
    if (!client) return
    let cacheOwner: string | undefined
    function receive(event: AuthChangeEvent, nextSession: Session | null) {
      // Saved page data belongs to one account.
      if (cacheOwner && nextSession && nextSession.user.id !== cacheOwner) pageCache.clear()
      cacheOwner = nextSession?.user.id ?? cacheOwner
      setSession(nextSession)
      if (event === 'PASSWORD_RECOVERY') {
        const userId = nextSession?.user.id ?? null
        saveRecoveryUser(userId)
        setRecoveryUser(userId)
      } else if (event === 'SIGNED_OUT' || !nextSession) {
        pageCache.clear()
        saveRecoveryUser(null)
        setRecoveryUser(null)
        setVerified(undefined)
      } else if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
        const stored = readRecoveryUser()
        if (stored !== nextSession.user.id) saveRecoveryUser(null)
        setRecoveryUser((current) => current === nextSession.user.id ? current : null)
      }
    }
    const { data } = client.auth.onAuthStateChange(receive)
    window.addEventListener('focus', refreshAccess)
    return () => {
      data.subscription.unsubscribe()
      window.removeEventListener('focus', refreshAccess)
    }
  }, [refreshAccess])

  useEffect(() => {
    const client = supabase
    if (!client || !token || !sessionKey || signingOut) return
    let cancelled = false

    async function loadAccess(): Promise<AccessResult> {
      const { data, error, status } = await client!.rpc('read_account_access').single()
      if (error || !data || !accessRoles.includes(data.access_role as AccessRole)) {
        return { access: null, retryable: status === 0 || status === 429 || status >= 500 }
      }

      let customerId = data.customer_id
      if (data.access_role === 'customer' && !customerId) {
        const initialized = await client!.rpc('initialize_customer_account')
        if (initialized.error || !initialized.data) return { access: null }
        customerId = initialized.data
      }
      return {
        access: { role: data.access_role as AccessRole, customerId, branchCodes: data.branch_codes ?? [] },
      }
    }

    function finish({ access, retryable }: AccessResult) {
      if (cancelled || !sessionKey || !token) return
      setResolved({ token, revision, access })
      if (access) setVerified({ sessionKey, access })
      else if (!retryable) setVerified(undefined)
    }
    void loadAccess().then(finish, () => finish({ access: null, retryable: true }))
    return () => { cancelled = true }
  }, [revision, sessionKey, signingOut, token])

  async function signOut() {
    if (!supabase) return false
    setSigningOut(true)
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) return false
      pageCache.clear()
      setSession(null)
      saveRecoveryUser(null)
      setRecoveryUser(null)
      setResolved(undefined)
      setVerified(undefined)
      return true
    } catch {
      return false
    } finally {
      setSigningOut(false)
    }
  }

  const current = resolved && resolved.token === token && resolved.revision === revision ? resolved : undefined
  // A recheck of the same sign-in keeps the last verified access on screen; the database still enforces every request.
  const known = sessionKey && verified?.sessionKey === sessionKey ? verified.access : null
  const access = current ? current.access : known
  let status: AuthState['status']
  if (appMode === 'unavailable') status = 'unavailable'
  else if (session === null) status = 'signed-out'
  else if (!session || signingOut || (!current && !known)) status = 'loading'
  else status = access ? 'ready' : 'unavailable'

  return <authContext.Provider value={{
    mode: appMode, session: session ?? null, status, access: status === 'ready' ? access ?? null : null,
    previousAccess: known,
    recovery: Boolean(recoveryUser && recoveryUser === session?.user.id), signOut, refreshAccess,
  }}>{children}</authContext.Provider>
}
