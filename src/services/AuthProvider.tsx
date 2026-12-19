import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { authContext, type AccountAccess, type AuthState } from './auth-context'
import { accountRole } from './auth-rules'
import { appMode, configuredEnvironment, internalDemoBuild, supabase } from './supabase'

const recoveryKey = configuredEnvironment === 'development' ? 'kph-dev-password-recovery-user'
  : `kph-${configuredEnvironment ?? 'local'}-password-recovery-user`

type AccessResult = { adminStep?: AuthState['adminStep']; access: AccountAccess | null; retryable?: boolean }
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
  const [resolved, setResolved] = useState<{ token: string; revision: number } & AccessResult>()
  const [verified, setVerified] = useState<VerifiedAccess>()
  const [signingOut, setSigningOut] = useState(false)
  const refreshAccess = useCallback(() => setRevision((value) => value + 1), [])
  const token = session?.access_token
  const sessionKey = sessionIdentity(session)

  useEffect(() => {
    const client = supabase
    if (!client) return
    function receive(event: AuthChangeEvent, nextSession: Session | null) {
      setSession(nextSession)
      if (event === 'PASSWORD_RECOVERY') {
        const userId = nextSession?.user.id ?? null
        saveRecoveryUser(userId)
        setRecoveryUser(userId)
      } else if (event === 'SIGNED_OUT' || !nextSession) {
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
      if (internalDemoBuild) {
        const { data, error, status } = await client!.rpc('read_internal_demo_access')
        const role = data && typeof data === 'object' && !Array.isArray(data) ? data.role : null
        return !error && (role === 'admin' || role === 'customer')
          ? { access: { role, customerId: null, branchCodes: [] } }
          : { access: null, retryable: status === 0 || status === 429 || status >= 500 }
      }
      const { data, error, status } = await client!.rpc('read_account_access').single()
      if (error || !data) {
        return { access: null, retryable: status === 0 || status === 429 || status >= 500 }
      }
      const role = accountRole(data.access_role, data.branch_codes)
      if (!role) return { access: null }
      if (role === 'admin') {
        const assurance = await client!.rpc('read_admin_assurance')
        if (assurance.error) return { access: null }
        if (assurance.data === 'challenge' || assurance.data === 'enroll') {
          return { access: null, adminStep: assurance.data }
        }
        if (assurance.data !== 'verified') return { access: null }
        const level = await client!.auth.mfa.getAuthenticatorAssuranceLevel(token)
        if (level.error || level.data?.currentLevel !== 'aal2') return { access: null }
      }
      if (role !== 'customer') {
        const branchCodes = role === 'admin' || role === 'staff' ? data.branch_codes ?? [] : []
        return { access: { role, customerId: null, branchCodes } }
      }
      let customerId = data.customer_id
      if (customerId === null) {
        if (cancelled) return { access: null }
        const initialized = await client!.rpc('initialize_customer_account')
        if (initialized.error) return { access: null }
        customerId = initialized.data
      }
      if (typeof customerId !== 'string' || !customerId.trim()) return { access: null }
      return { access: { role, customerId, branchCodes: [] } }
    }

    function finish({ access, retryable, adminStep }: AccessResult) {
      if (cancelled || !sessionKey || !token) return
      setResolved({ token, revision, access, adminStep })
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
  let status: AuthState['status']
  if (appMode === 'unavailable') status = 'unavailable'
  else if (appMode === 'demo' || session === null) status = 'signed-out'
  else if (!session || !current || signingOut) status = 'loading'
  else status = current.access ? 'ready' : 'unavailable'

  return <authContext.Provider value={{
    mode: appMode, session: session ?? null, status, access: status === 'ready' ? current?.access ?? null : null,
    adminStep: !signingOut && resolved && resolved.token === token ? resolved.adminStep : undefined,
    previousAccess: sessionKey && verified?.sessionKey === sessionKey ? verified.access : null,
    recovery: Boolean(recoveryUser && recoveryUser === session?.user.id), signOut, refreshAccess,
  }}>{children}</authContext.Provider>
}
