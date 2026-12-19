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
      // Required staging contract. Absence or denial must block the workspace.
      read_admin_assurance: { Args: Record<never, never>; Returns: string }
      save_customer_address: Omit<AddressRpc, 'Args'> & {
        Args: Omit<AddressRpc['Args'], 'p_address'> & { p_address: string | null }
      }
      save_voucher: Omit<VoucherRpc, 'Args'> & { Args: VoucherSaveArgs }
    }
  }
}

export const internalDemoBuild = import.meta.env.VITE_INTERNAL_DEMO === 'true'
const configuration = resolveBackendConfiguration({
  internalDemo: internalDemoBuild,
  url: import.meta.env.VITE_SUPABASE_URL?.trim(), approvedUrl: import.meta.env.VITE_APPROVED_SUPABASE_URL?.trim(),
  key: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim(), environment: import.meta.env.VITE_APP_ENV?.trim(),
  callback: import.meta.env.VITE_AUTH_CALLBACK_URL?.trim(),
}, window.location.origin)

export const configuredEnvironment = configuration.mode === 'connected' ? configuration.environment : undefined
export let appMode: BackendConfiguration['mode'] = configuration.mode
export let supabase: SupabaseClient<ClientDatabase> | null = null

export async function initializeBackend() {
  if (configuration.mode !== 'connected') return
  try {
    // Check the project's own environment before creating a client or sending any session credentials.
    const verification = fetch(configuration.url + '/rest/v1/rpc/read_application_environment', {
      method: 'POST', headers: { apikey: configuration.key, 'Content-Type': 'application/json' },
      body: '{}', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10_000),
    })
    const clientFactory = import('@supabase/supabase-js').then(({ createClient }) => createClient)
    const [response, createClient] = await Promise.all([verification, clientFactory])
    if (!response.ok || await response.json() !== configuration.environment) throw new Error('Application environment mismatch')
    supabase = createClient<ClientDatabase>(configuration.url, configuration.key, {
      auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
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
