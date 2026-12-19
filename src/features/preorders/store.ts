import { useEffect, useState, useSyncExternalStore } from 'react'
import type { AdminProduct } from '../../admin/model'
import { applyPreorder, type Command } from './commands'
import { emptyPreorders, previewCustomers, type Context, type CustomerActor } from './model'

let state = emptyPreorders
let catalog: readonly AdminProduct[] = []
let customer: CustomerActor | undefined
const listeners = new Set<() => void>()
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } }
function publish() { listeners.forEach(listener => listener()) }
export const usePreorders = () => useSyncExternalStore(subscribe, () => state)
export const usePreorderCatalog = () => useSyncExternalStore(subscribe, () => catalog)
export const usePreorderCustomer = () => useSyncExternalStore(subscribe, () => customer)
export function usePreorderClock() {
  const [now, setNow] = useState(() => new Date().toISOString())
  useEffect(() => {
    const refresh = () => setNow(new Date().toISOString())
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener('focus', refresh)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [])
  return now
}
export function syncPreorderCatalog(next: readonly AdminProduct[]) {
  if (catalog === next) return
  catalog = next
  publish()
}
export function choosePreorderCustomer(id: string) {
  const fixture = previewCustomers.find(item => item.id === id)
  customer = fixture ? { ...fixture, role: 'customer', verified: true, active: true } : undefined
  publish()
}
export function dispatchPreorder(command: Command, context: Omit<Context, 'at' | 'key' | 'catalog'>, key: string = crypto.randomUUID()) {
  const outcome = applyPreorder(state, command, { ...context, catalog, key, at: new Date().toISOString() })
  if ('state' in outcome) { state = outcome.state; publish() }
  return outcome
}
