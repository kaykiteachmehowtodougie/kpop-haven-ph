export type AppEnvironment = 'development' | 'staging' | 'production'
export const authCallbackPath = '/auth/callback'
type PublicConfiguration = { url?: string; key?: string }
export type BackendConfiguration = { mode: 'unavailable' } | {
  mode: 'connected'; url: string; key: string; callback: string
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
  const { url = '', key = '' } = input
  const browser = parseUrl(browserOrigin)
  const local = Boolean(browser && isLoopback(browser))
  const endpoint = parseUrl(url.replace(/\/$/, ''))
  const hosted = endpoint?.protocol === 'https:' && /^[a-z0-9]+\.supabase\.co$/.test(endpoint.hostname) && !endpoint.port
  const localEndpoint = Boolean(endpoint && isLoopback(endpoint) && local && endpoint.protocol === 'http:')
  const approvedBrowser = browser && browser.origin === browserOrigin && (browser.protocol === 'https:' || (local && browser.protocol === 'http:'))
  if (!endpoint || url.replace(/\/$/, '') !== endpoint.origin || (!hosted && !localEndpoint) || !approvedBrowser || !publishableKey.test(key)) {
    return { mode: 'unavailable' }
  }
  return { mode: 'connected', url: endpoint.origin, key, callback: browserOrigin + authCallbackPath }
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
  // A shopper asked to sign in from the shop or a product page goes back there.
  const browsing = !workspace && (path === '/' || path === '/shop' || /^\/products\/[\w-]+$/.test(path))
  return allowed.has(path) || browsing ? path + (query && !query.includes('#') ? '?' + query : '') : fallback
}

export type AccessRole = 'customer' | 'staff' | 'admin' | 'restricted' | 'unverified'
export function canEnter(role: AccessRole, workspace: boolean) {
  return workspace ? role === 'admin' || role === 'staff' : role === 'customer'
}
