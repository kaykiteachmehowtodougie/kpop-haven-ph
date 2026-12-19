import { useSyncExternalStore } from 'react'
import { applyReceivingCommand, type ReceivingCommand, type ReceivingContext } from './commands'
import type { Receipt } from './model'

let receipts: readonly Receipt[] = []
const listeners = new Set<() => void>()
const snapshot = () => receipts
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const useReceipts = () => useSyncExternalStore(subscribe, snapshot)

export function dispatchReceiving(command: ReceivingCommand, context: Omit<ReceivingContext, 'at' | 'key'>) {
  const result = applyReceivingCommand(receipts, command, { ...context, at: new Date().toISOString(), key: crypto.randomUUID() })
  if ('receipts' in result) {
    receipts = result.receipts
    listeners.forEach(listener => listener())
  }
  return result
}
