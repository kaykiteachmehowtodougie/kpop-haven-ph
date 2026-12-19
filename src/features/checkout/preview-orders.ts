import { createDemoOrders, demoStock } from '../../admin/demo.ts'
import { branches, type Branch, type Order, type StockRow } from '../../admin/model.ts'
import type { BagLine } from '../bag/bag.ts'

type Update<T> = T | ((current: T) => T)
export type PlacedPreviewOrder = { owner: string; order: Order; shipmentReference?: string }
export const pickupBranches = ['Bacolod', 'Talisay', 'Silay'] as const satisfies readonly Branch[]
let stock = demoStock
let orders = createDemoOrders()
let placed: PlacedPreviewOrder[] = []
const listeners = new Set<() => void>()

function emit() { listeners.forEach(listener => listener()) }
export function subscribePreviewOrders(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const readPreviewStock = () => stock
export const readPreviewOrders = () => orders
export const readPlacedOrders = () => placed
export function changePreviewStock(update: Update<StockRow[]>) {
  stock = typeof update === 'function' ? update(stock) : update
  emit()
}
export function changePreviewOrders(update: Update<Order[]>) {
  orders = typeof update === 'function' ? update(orders) : update
  emit()
}

export function pickupBranch(value: string): Branch | undefined {
  return branches.find(branch => branch === value)
}

export function pickupStockIssue(branch: Branch, items: BagLine[], rows = stock) {
  return items.some(item => {
    const row = rows.find(candidate => candidate.branch === branch && candidate.productId === item.productId && candidate.variantId === item.variantId)
    return !row || item.quantity > row.quantity
  })
}

export function pickupReviewKey(branch: Branch, items: BagLine[]) {
  return JSON.stringify([branch, items.map(({ productId, variantId, quantity }) => [productId, variantId, quantity])])
}

export function recordPreviewOrder(entry: PlacedPreviewOrder) {
  if (placed.some(row => row.order.id === entry.order.id)) return
  placed = [...placed, entry]
  orders = [entry.order, ...orders]
  emit()
}

export function ownedPreviewOrder(owner: string | undefined, reference: string, rows = placed) {
  return rows.find(row => row.order.id === reference && row.owner === owner)
}
