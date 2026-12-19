import { useSyncExternalStore } from 'react'
import { procurementDay } from '../suppliers/quotation'
import { applyPayablesCommand, type PayablesAction } from './commands'
import { emptyPayables, type Payables } from './model'
import type { PayablesContext } from './reconciliation'

let state: Payables = emptyPayables
const listeners = new Set<() => void>()
const snapshot = () => state
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const usePayables = () => useSyncExternalStore(subscribe, snapshot)
export function dispatchPayables(action: PayablesAction, expected: number, context: Omit<PayablesContext, 'key' | 'at' | 'today'>) {
  const now = new Date()
  const result = applyPayablesCommand(state, { ...action, expected },
    { ...context, key: crypto.randomUUID(), at: now.toISOString(), today: procurementDay(now) })
  if ('state' in result) {
    state = result.state
    listeners.forEach(listener => listener())
  }
  return result
}
