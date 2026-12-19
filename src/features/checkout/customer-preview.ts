import { useSyncExternalStore } from 'react'
import { walletOwners } from '../wallet-preview/model.ts'

export const previewCustomers = [
  ...walletOwners.map(owner => ({ ...owner, verified: true })),
  { id: 'kai', name: 'Kai Demo Garcia', verified: false },
]
export const sampleOrderOwner = walletOwners[0].id
const storageKey = 'kph-preview-customer'
const duration = 8 * 60 * 60 * 1000
type Session = { id: string; signedInAt: number }
const listeners = new Set<() => void>()

export function previewCustomerFor(id: string) {
  return previewCustomers.find(customer => customer.id === id)
}

export function validPreviewCustomer(session: Session | null, now = Date.now()) {
  return session && Number.isFinite(session.signedInAt) && now >= session.signedInAt && now - session.signedInAt < duration
    ? previewCustomerFor(session.id) : undefined
}

function restore(): Session | null {
  try { return JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') }
  catch { return null }
}

let session = restore()
let timer: ReturnType<typeof setTimeout> | undefined

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function update(next: Session | null) {
  session = next
  clearTimeout(timer)
  if (next) timer = setTimeout(signOutCustomerPreview, duration)
  try {
    if (next) sessionStorage.setItem(storageKey, JSON.stringify(next))
    else sessionStorage.removeItem(storageKey)
  } catch { /* This tab can still use an in-memory fictional session. */ }
  listeners.forEach(listener => listener())
}

export function signInCustomerPreview(id: string, confirmed: boolean) {
  const fixture = confirmed ? previewCustomerFor(id) : undefined
  if (fixture) update({ id, signedInAt: Date.now() })
  return fixture
}

export function signOutCustomerPreview() { update(null) }

export function getCustomerPreview() { return validPreviewCustomer(session) }

export function useCustomerPreview() { return useSyncExternalStore(subscribe, getCustomerPreview) }

if (session && validPreviewCustomer(session)) {
  timer = setTimeout(signOutCustomerPreview, Math.max(0, session.signedInAt + duration - Date.now()))
}

export function previewCustomerReturn(value: string | null) {
  if (!value || /[\\\s#]/.test(value)) return '/account'
  const path = value.split('?')[0].replace(/\/$/, '')
  return /^\/(?:checkout(?:\/reservations)?|payment|order-confirmation|track-order|delivery-exceptions|account(?:\/(?:orders|wishlist|addresses|profile|payment-verification|wallet|support(?:\/[a-z0-9-]+)?|preorders(?:\/[a-z0-9-]+)?))?)$/i.test(path)
    ? value : '/account'
}
