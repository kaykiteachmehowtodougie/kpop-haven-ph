import type { Session } from '@supabase/supabase-js'
import { createContext, useContext } from 'react'
import type { AccessRole } from './auth-rules'
import type { appMode } from './supabase'

export type AccountAccess = {
  role: AccessRole
  customerId: string | null
  branchCodes: string[]
}

export type AuthState = {
  mode: typeof appMode
  status: 'loading' | 'signed-out' | 'ready' | 'unavailable'
  session: Session | null
  access: AccountAccess | null
  previousAccess: AccountAccess | null
  adminStep?: 'challenge' | 'enroll'
  recovery: boolean
  signOut: () => Promise<boolean>
  refreshAccess: () => void
}

export const authContext = createContext<AuthState | null>(null)

export function useAuth() {
  const auth = useContext(authContext)
  if (!auth) throw new Error('Auth provider is required')
  return auth
}
