import { findCheckoutOrder } from '../../services/checkout'

type Attempt = { key: string; review: string }
const storageKey = (identity: string) => 'kph-checkout-request:' + identity

export function readAttempt(identity: string): Attempt | undefined {
  try {
    const raw = sessionStorage.getItem(storageKey(identity))
    const parsed: unknown = raw && JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && 'key' in parsed && 'review' in parsed &&
      typeof parsed.key === 'string' && /^[a-f0-9-]{36}$/.test(parsed.key) &&
      typeof parsed.review === 'string' && /^[a-f0-9]{32}$/.test(parsed.review)) {
      return { key: parsed.key, review: parsed.review }
    }
  } catch { /* Storage may be restricted. In-page retries still reuse the request. */ }
}

export function saveAttempt(identity: string, attempt?: Attempt) {
  try {
    if (attempt) sessionStorage.setItem(storageKey(identity), JSON.stringify(attempt))
    else sessionStorage.removeItem(storageKey(identity))
  } catch { /* Checkout remains usable when session storage is unavailable. */ }
}

export async function recoverOrder(identity: string) {
  const pending = readAttempt(identity)
  if (pending) return await findCheckoutOrder(pending.key)
}
