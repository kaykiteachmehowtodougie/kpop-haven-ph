import { approvalFor, currentVersion, type PurchaseOrder } from '../purchase-orders/model.ts'
import type { Branch } from '../model.ts'
import type { SupplierCurrency } from '../suppliers/model.ts'
import { postDispatch, type Allocation, type Shipment } from './model.ts'

export type AllocationInput = { orderId: string; lineId: string; versionId: string; units: string; packageReference: string }
export function lineBalance(shipments: readonly Shipment[], orderId: string, lineId: string, ordered: bigint, excludeId?: string) {
  let allocated = 0n
  let shipped = 0n
  for (const shipment of shipments) {
    if (shipment.cancelled || shipment.id === excludeId) continue
    for (const line of shipment.manifest) {
      if (line.orderId !== orderId || line.lineId !== lineId) continue
      allocated += line.units
      if (postDispatch(shipment)) shipped += line.units
    }
  }
  return { allocated, shipped, unshipped: ordered - shipped, available: ordered - allocated }
}

export const hasShipmentAllocation = (shipments: readonly Shipment[], orderId: string) =>
  shipments.some(shipment => !shipment.cancelled && shipment.manifest.some(line => line.orderId === orderId))

export const shipmentEligible = (order: PurchaseOrder, supplierId: string, branch: Branch) =>
  order.status === 'Approved' && order.supplier.id === supplierId && order.destination === branch &&
  Boolean(approvalFor(order, currentVersion(order)))

export function buildManifest(shipments: readonly Shipment[], orders: readonly PurchaseOrder[], supplierId: string,
  branch: Branch, inputs: readonly AllocationInput[], shipmentId: string, commercialReference: string):
  { lines: Allocation[]; currency: SupplierCurrency } | { error: string } {
  if (!inputs.length) return { error: 'Add at least one approved purchase order line.' }
  const result: Allocation[] = []
  const orderIds = new Set<string>()
  const lineIds = new Set<string>()
  let currency: SupplierCurrency | undefined
  for (const input of inputs) {
    const order = orders.find(item => item.id === input.orderId)
    if (!order || !shipmentEligible(order, supplierId, branch)) return { error: 'Use approved orders from one supplier and the selected branch.' }
    const version = currentVersion(order)
    if (version.id !== input.versionId) return { error: 'A purchase order version changed. Select its approved lines again.' }
    if (currency && currency !== version.currency) return { error: 'Consolidated orders must have one approved currency.' }
    const line = version.lines.find(item => item.id === input.lineId)
    if (!line || lineIds.has(JSON.stringify([order.id, line.id]))) return { error: 'Select each approved PO line only once.' }
    const count = input.units.trim()
    if (!/^\d{1,8}$/.test(count) || BigInt(count) === 0n) return { error: 'Use a positive whole quantity of at most eight digits.' }
    const units = BigInt(count)
    const balance = lineBalance(shipments, order.id, line.id, line.units, shipmentId)
    if (units > balance.available) return { error: order.reference + ' · Quantity exceeds the unallocated balance.' }
    currency = version.currency
    orderIds.add(order.id)
    const lineKey = JSON.stringify([order.id, line.id])
    lineIds.add(lineKey)
    const { quote } = line
    result.push({ id: shipmentId + ':' + lineKey, orderId: order.id, orderReference: order.reference, versionId: version.id,
      lineId: line.id, quoteId: quote.id, quoteReference: quote.reference, productId: quote.productId, variantId: quote.variantId,
      product: quote.productName, variant: quote.variantName, supplierCode: quote.supplierCode,
      description: [line.productDescription, line.supplierDescription].filter(Boolean).join(' · '),
      ordered: line.units, units, packageReference: input.packageReference.trim() })
  }
  if (orderIds.size > 1 && !commercialReference.trim()) {
    return { error: 'Enter a common commercial documentation reference for consolidated purchase orders.' }
  }
  return currency ? { lines: result, currency } : { error: 'Select a purchase order currency.' }
}
