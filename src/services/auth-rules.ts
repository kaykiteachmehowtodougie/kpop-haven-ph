export const developmentOrigin = 'http://localhost:5173'

export function backendMode(url = '', key = '', approvedUrl = '') {
  if (!url && !key) return 'demo'
  if (approvedUrl !== '' && url === approvedUrl && /^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return 'connected'
  return 'unavailable'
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
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\s]/.test(value)) return fallback

  const [path, query] = value.split('?')
  return allowed.has(path) ? path + (query && !query.includes('#') ? '?' + query : '') : fallback
}

export type AccessRole = 'customer' | 'staff' | 'admin' | 'restricted' | 'unverified'
export function canEnter(role: AccessRole, workspace: boolean) {
  return workspace ? role === 'admin' || role === 'staff' : role === 'customer'
}
