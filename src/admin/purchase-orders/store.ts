import { useSyncExternalStore } from 'react'
import { procurementDay } from '../suppliers/quotation'
import { orderHasActiveAllocations } from '../shipments/store'
import { applyPoCommand, type PoCommand, type PoContext, type PurchaseOrder } from './model'

let orders: readonly PurchaseOrder[] = []
const listeners = new Set<() => void>()
const snapshot = () => orders
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const usePurchaseOrders = () => useSyncExternalStore(subscribe, snapshot)

export function dispatchPo(command: PoCommand, context: Omit<PoContext, 'at' | 'key'>) {
  const now = new Date()
  const result = applyPoCommand(orders, command, {
    ...context, key: crypto.randomUUID(), at: now.toISOString(), today: procurementDay(now),
  })
  if ('orders' in result) {
    if ((command.type === 'request-revision' || command.type === 'cancel') && orderHasActiveAllocations(command.id)) {
      return { error: 'This PO has shipment allocations. Review its shipment history before changing its approval.' }
    }
    orders = result.orders
    listeners.forEach(listener => listener())
  }
  return result
}
