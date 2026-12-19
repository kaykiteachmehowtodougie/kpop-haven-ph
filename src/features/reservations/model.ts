import { branches, type Branch } from '../../admin/model.ts'
import { products } from '../catalog/products.ts'
import { checkVoucher, voucherDiscount } from '../checkout/preview.ts'
import type { DeliveryQuote, DeliveryVersion } from '../delivery/model.ts'
import { parcelForBag, quoteDelivery } from '../delivery/pricing.ts'
import { electronicMethods, type ElectronicMethod } from '../payment-preview/model.ts'

export const reservationStates = ['temporary', 'confirmed', 'released', 'consumed', 'expired'] as const
export type ReservationState = typeof reservationStates[number]
export type Method = ElectronicMethod | 'cod' | 'cash_pickup' | 'wallet'
export type Line = { productId: string; variantId: string; quantity: number }
export type Request = {
  branch: Branch; lines: readonly Line[]; voucher: string; credit: number; method: Method
  consolidate?: boolean
  fulfillment: { kind: 'pickup' } | { kind: 'delivery'; city: string; province: string; postal: string; courierId: string }
}
export type Quote = { subtotal: number; discount: number; shipping: number; total: number; externalDue: number; delivery?: DeliveryQuote }
export type Movement = {
  order: string; branch: Branch; variant: string; product: string; quantity: number; state: ReservationState | 'reallocated' | 'transfer dispatched' | 'transfer received' | 'return restocked'
  transfer?: string
  onHandDelta: number; reservedDelta: number; at: string; actor: string; reason: string
}

export const stockKey = (branch: Branch, line: Pick<Line, 'productId' | 'variantId'>) => `${branch}/${line.productId}/${line.variantId}`

export const stockFixtures = branches.flatMap(branch => products.flatMap(product => product.variants.map((variant, index) => ({
  branch, productId: product.id, variantId: variant.id, name: product.name, variant: variant.label,
  onHand: branch === 'Bacolod' ? index + 1 : branch === 'Talisay' ? index + 2 : index,
}))))

export function priceReservation(request: Request, version: DeliveryVersion | undefined): Quote {
  if (!branches.includes(request.branch) || !request.lines.length) throw new Error('Choose a branch and at least one item.')
  const keys = new Set<string>()
  let subtotal = 0
  for (const line of request.lines) {
    const product = products.find(row => row.id === line.productId)
    const variant = product?.variants.find(row => row.id === line.variantId)
    const key = stockKey(request.branch, line)
    if (!product || !variant || keys.has(key) || !Number.isSafeInteger(line.quantity) || line.quantity < 1) {
      throw new Error('Choose distinct product variants and positive whole quantities.')
    }
    keys.add(key)
    subtotal += Math.round((variant.price ?? product.price) * 100) * line.quantity
  }
  if (!Number.isSafeInteger(subtotal)) throw new Error('The merchandise total is outside the preview range.')
  const voucher = request.voucher.trim()
  const status = voucher ? checkVoucher(voucher) : 'idle'
  if (status !== 'idle' && status !== 'valid') throw new Error('Use an eligible fictional voucher.')
  const discount = voucherDiscount(subtotal / 100, status) * 100
  const delivery = request.fulfillment.kind === 'delivery' ? quoteDelivery(version, {
    address: request.fulfillment, courierId: request.fulfillment.courierId, subtotal, discount, parcel: parcelForBag(request.lines),
  }) : undefined
  if (request.fulfillment.kind === 'delivery' && !delivery) throw new Error('Choose a covered location and eligible delivery service.')
  const shipping = delivery?.shipping ?? 0
  const total = subtotal - discount + shipping
  const { credit, method } = request
  const externalDue = total - credit
  if (!Number.isSafeInteger(credit) || credit < 0 || credit > total) throw new Error('Wallet tender cannot exceed the order total.')
  const electronic = electronicMethods.some(value => value === method)
  if (!(electronic && externalDue > 0 || method === 'wallet' && externalDue === 0 ||
    !credit && (method === 'cod' && delivery?.codEligible || method === 'cash_pickup' && request.fulfillment.kind === 'pickup'))) {
    throw new Error('Choose an eligible cash, electronic or full wallet payment method. Mixed wallet tender uses an electronic remainder.')
  }
  return { subtotal, discount, shipping, total, externalDue, delivery }
}
