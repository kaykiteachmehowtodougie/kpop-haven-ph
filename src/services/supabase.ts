import { createClient } from '@supabase/supabase-js'
import { backendMode } from './auth-rules'
import type { Database } from './database.types'

// PostgreSQL uses null p_address to create a new address. Its catalog
// does not expose argument nullability to the generated SDK type.
type AddressRpc = Database['public']['Functions']['save_customer_address']
type ClientDatabase = {
  public: Omit<Database['public'], 'Functions'> & {
    Functions: Omit<Database['public']['Functions'], 'save_customer_address'> & {
      save_customer_address: Omit<AddressRpc, 'Args'> & {
        Args: Omit<AddressRpc['Args'], 'p_address'> & { p_address: string | null }
      }
    }
  }
}

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

const approvedUrl = import.meta.env.VITE_APPROVED_SUPABASE_URL?.trim()

export const appMode = backendMode(url, key, approvedUrl)
export const supabase = appMode === 'connected' && url && key
  ? createClient<ClientDatabase>(url, key, {
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  })
  : null

export async function registrationRequiresConfirmation() {
  if (appMode !== 'connected' || !url || !key) return false
  const response = await fetch(url + '/auth/v1/settings', {
    headers: { apikey: key }, signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) return false
  const settings: { mailer_autoconfirm?: boolean; disable_signup?: boolean; external?: { email?: boolean } } = await response.json()
  return settings.mailer_autoconfirm === false && settings.disable_signup === false && settings.external?.email === true
}
