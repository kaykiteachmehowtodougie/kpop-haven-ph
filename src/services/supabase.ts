import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveBackendConfiguration, type BackendConfiguration } from './auth-rules'
import type { Database } from './database.types'

// The PostgreSQL catalog does not expose RPC argument nullability. Preserve the
// documented nulls for new records and unlimited voucher caps at the client boundary.
type AddressRpc = Database['public']['Functions']['save_customer_address']
type VoucherRpc = Database['public']['Functions']['save_voucher']
export type VoucherSaveArgs = Omit<VoucherRpc['Args'], 'p_voucher' | 'p_max' | 'p_per_customer'> & {
  p_voucher: string | null
  p_max: number | null
  p_per_customer: number | null
}
type ClientDatabase = {
  public: Omit<Database['public'], 'Functions'> & {
    Functions: Omit<Database['public']['Functions'], 'save_customer_address' | 'save_voucher'> & {
      save_customer_address: Omit<AddressRpc, 'Args'> & {
        Args: Omit<AddressRpc['Args'], 'p_address'> & { p_address: string | null }
      }
      save_voucher: Omit<VoucherRpc, 'Args'> & { Args: VoucherSaveArgs }
    }
  }
}

const configuration = resolveBackendConfiguration({
  url: import.meta.env.VITE_SUPABASE_URL?.trim(), key: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim(),
}, window.location.origin)

// The staff portal and the storefront keep separate sign-ins, so one never replaces the other in the same browser.
export const isWorkspacePath = (path: string) => /^\/admin(\/|$)/i.test(path)
export const workspaceClient = isWorkspacePath(window.location.pathname)

export let appMode: BackendConfiguration['mode'] = configuration.mode
export let supabase: SupabaseClient<ClientDatabase> | null = null

export async function initializeBackend() {
  if (configuration.mode !== 'connected') return
  try {
    const { createClient } = await import('@supabase/supabase-js')
    supabase = createClient<ClientDatabase>(configuration.url, configuration.key, {
      auth: {
        flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false,
        ...(workspaceClient ? { storageKey: 'kph-staff-auth-token' } : {}),
      },
    })
  } catch { appMode = 'unavailable' }
}

export function authCallbackUrl() {
  return supabase && configuration.mode === 'connected' ? configuration.callback : null
}

export async function registrationRequiresConfirmation() {
  if (!supabase || configuration.mode !== 'connected') return false
  const response = await fetch(configuration.url + '/auth/v1/settings', {
    headers: { apikey: configuration.key }, redirect: 'error', signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) return false
  const settings: { mailer_autoconfirm?: boolean; disable_signup?: boolean; external?: { email?: boolean } } = await response.json()
  return settings.mailer_autoconfirm === false && settings.disable_signup === false && settings.external?.email === true
}
