import { useSyncExternalStore } from 'react'
import { procurementDay } from '../suppliers/quotation'
import { applyShipmentCommand, type ShipmentCommand, type ShipmentContext } from './commands'
import { hasShipmentAllocation } from './manifest'
import type { Shipment } from './model'

let shipments: readonly Shipment[] = []
const listeners = new Set<() => void>()
const snapshot = () => shipments
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const useShipments = () => useSyncExternalStore(subscribe, snapshot)
export const orderHasActiveAllocations = (orderId: string) => hasShipmentAllocation(shipments, orderId)

export function dispatchShipment(command: ShipmentCommand, context: Omit<ShipmentContext, 'key' | 'at'>) {
  const now = new Date()
  const result = applyShipmentCommand(shipments, command, {
    ...context, today: procurementDay(now), at: now.toISOString(), key: crypto.randomUUID(),
  })
  if ('shipments' in result) {
    shipments = result.shipments
    listeners.forEach(listener => listener())
  }
  return result
}
