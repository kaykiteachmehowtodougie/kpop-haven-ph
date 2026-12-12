import { shiftDay, type Period } from '../metrics.ts'
import type { InventoryReport, Trend } from './report-api'

export function averageCollection(collections: number, settledOrders: number) {
  return settledOrders ? Math.round(collections / settledOrders) : 0
}

export function netCollectionBuckets(trend: Trend[], period: Period, today: string) {
  const daily = period === 'Last 7 days' || period === 'Last 30 days'
  const days = period === 'Last 7 days' ? 7 : 30
  const year = today.slice(0, 4)
  const keyLength = daily ? 10 : 7
  const totals = new Map(trend.map((row) => [row.bucket.slice(0, keyLength), row.net_collections]))
  const keys = daily ? Array.from({ length: days }, (_, index) => shiftDay(today, index + 1 - days))
    : period === 'This year' ? Array.from({ length: Number(today.slice(5, 7)) }, (_, index) => year + '-' + String(index + 1).padStart(2, '0'))
      : [...totals.keys()].sort()
  return keys.map((date) => ({ date, label: daily ? date.slice(5) : date, total: (totals.get(date) ?? 0) / 100 }))
}

export function inventorySummary(rows: InventoryReport['rows'], threshold: number) {
  const products = new Map<string, {
    name: string; artist: string; category: string; onHand: number; reserved: number; available: number
    retailCentavos: number; branches: Map<string, number>
  }>()
  const stockAlerts = new Map<string, { product: string; branch: string; supplier: string; units: number }>()
  let retailCentavos = 0
  for (const row of rows) {
    const value = row.on_hand * row.price_centavos
    retailCentavos += value
    const product = products.get(row.product_id) ?? {
      name: row.product, artist: row.artist, category: row.category,
      onHand: 0, reserved: 0, available: 0, retailCentavos: 0, branches: new Map<string, number>(),
    }
    product.onHand += row.on_hand
    product.reserved += row.reserved
    product.available += row.available
    product.retailCentavos += value
    product.branches.set(row.branch, (product.branches.get(row.branch) ?? 0) + row.available)
    products.set(row.product_id, product)
    if (row.counts_for_low_stock) {
      const key = row.product_id + ':' + row.branch_id
      const summary = stockAlerts.get(key) ?? { product: row.product, branch: row.branch, supplier: row.supplier, units: 0 }
      summary.units += row.available
      stockAlerts.set(key, summary)
    }
  }
  const health = new Map<string, { low: number; products: number }>()
  const low = [...stockAlerts.values()].filter((row) => {
    const branch = health.get(row.branch) ?? { low: 0, products: 0 }
    branch.products++
    const lowStock = row.units <= threshold
    if (lowStock) branch.low++
    health.set(row.branch, branch)
    return lowStock
  })
  return { products: [...products.values()], health, low, retailCentavos }
}
