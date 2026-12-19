import { useSyncExternalStore } from 'react'
import { demoProducts } from '../demo'
import { supplierFixtures } from './fixtures'
import type { Supplier } from './model'
import { applySupplierCommand } from './operations'

let records: readonly Supplier[] = supplierFixtures(demoProducts)
const listeners = new Set<() => void>()
const snapshot = () => records
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const useSuppliers = () => useSyncExternalStore(subscribe, snapshot)

export function saveSupplier(command: Parameters<typeof applySupplierCommand>[1], context: Parameters<typeof applySupplierCommand>[2]) {
  const result = applySupplierCommand(records, command, context)
  if (result.ok) {
    records = result.records
    listeners.forEach(listener => listener())
  }
  return result
}
