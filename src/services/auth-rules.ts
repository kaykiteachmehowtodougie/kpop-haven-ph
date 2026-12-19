export type AppEnvironment = 'development' | 'staging' | 'production'
export const authCallbackPath = '/auth/callback'
type PublicConfiguration = { url?: string; approvedUrl?: string; key?: string; environment?: string; callback?: string; internalDemo?: boolean }
export type BackendConfiguration = { mode: 'demo' | 'unavailable' } | {
  mode: 'connected'; url: string; key: string; environment: AppEnvironment; callback: string
}

const publishableKey = /^sb_publishable_[A-Za-z0-9_-]+$/

export function assertPublicBuildEnvironment(values: Record<string, string>) {
  for (const [name, value] of Object.entries(values)) {
    if (!name.startsWith('VITE_') || !value.trim()) continue
    if (/(?:PASSWORD|SERVICE_ROLE|SECRET|PRIVATE_KEY|TOKEN)(?:_|$)/i.test(name)
      || /\bsb_secret_|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bpostgres(?:ql)?:\/\/|\beyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|https?:\/\/[^\s/]+@/i.test(value)
      || (name === 'VITE_SUPABASE_PUBLISHABLE_KEY' && !publishableKey.test(value.trim()))) {
      throw new Error('Unsafe public build setting: ' + name)
    }
  }
}

function parseUrl(value: string) {
  try { return new URL(value) } catch { return null }
}

function isLoopback(url: URL) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
}

export function resolveBackendConfiguration(input: PublicConfiguration, browserOrigin: string): BackendConfiguration {
  const { url = '', approvedUrl = '', key = '', environment = '', callback = '' } = input
  const browser = parseUrl(browserOrigin)
  const local = Boolean(browser && isLoopback(browser))
  if (input.internalDemo && environment !== 'development') return { mode: 'unavailable' }
  if (!url && !approvedUrl && !key && !environment && !callback) return { mode: local ? 'demo' : 'unavailable' }
  if (environment !== 'development' && environment !== 'staging' && environment !== 'production') return { mode: 'unavailable' }
  const endpoint = parseUrl(url)
  const hosted = endpoint?.protocol === 'https:' && /^[a-z0-9]+\.supabase\.co$/.test(endpoint.hostname) && !endpoint.port
  const localEndpoint = Boolean(endpoint && isLoopback(endpoint) && local && environment !== 'production' && endpoint.protocol === 'http:')
  const approvedBrowser = browser && browser.origin === browserOrigin && (browser.protocol === 'https:' || (local && browser.protocol === 'http:'))
    && (environment !== 'production' || !local)
  if (!endpoint || url !== endpoint.origin || url !== approvedUrl || (!hosted && !localEndpoint)
    || !approvedBrowser || callback !== browserOrigin + authCallbackPath || !publishableKey.test(key)) {
    return { mode: 'unavailable' }
  }
  return { mode: 'connected', url, key, environment, callback }
}

export function validEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

export function passwordIssue(password: string, confirmation: string) {
  if (Array.from(password).length < 10) return 'Use at least 10 characters.'
  if (new TextEncoder().encode(password).length > 72) return 'Use a password that fits within 72 bytes.'
  if (password !== confirmation) return 'The passwords do not match.'
  return ''
}

const customerReturns = new Set([
  '/account', '/account/orders', '/account/wishlist', '/account/addresses', '/account/profile',
  '/checkout', '/payment', '/order-confirmation', '/track-order',
])
const workspaceReturns = new Set([
  '/admin', '/admin/orders', '/admin/products', '/admin/inventory', '/admin/customers', '/admin/vouchers',
  '/admin/reports/sales', '/admin/reports/best-sellers', '/admin/reports/inventory', '/admin/reports/customers',
])

export function safeReturn(value: string | null, workspace = false) {
  const allowed = workspace ? workspaceReturns : customerReturns
  const fallback = workspace ? '/admin' : '/account'
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\s#]/.test(value)) return fallback

  const [path, query] = value.split('?')
  return allowed.has(path) ? path + (query && !query.includes('#') ? '?' + query : '') : fallback
}

export type AccessRole = 'customer' | 'staff' | 'admin' | 'restricted' | 'unverified'
const branchCodes = new Set(['bacolod', 'talisay', 'silay'])

// The standard RPC is authoritative. Only an explicit customer with a null
// linkage may trigger initialization. Never infer a role from Auth metadata.
export function accountRole(role: unknown, branches: unknown): AccessRole | null {
  if (role === 'restricted' || role === 'unverified' || role === 'customer') return role
  if (role !== 'staff' && role !== 'admin') return null
  if (!Array.isArray(branches) || !branches.every(code => branchCodes.has(code))) return null
  return role === 'staff' && !branches.length ? 'restricted' : role
}

export function canEnter(role: AccessRole, workspace: boolean) {
  return workspace ? role === 'admin' || role === 'staff' : role === 'customer'
}
