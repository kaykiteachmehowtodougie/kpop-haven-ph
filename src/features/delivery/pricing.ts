import { previewRules } from '../checkout/preview.ts'
import { destinations, packageFixtures } from './fixtures.ts'
import type { AddressLocation, DeliveryQuote, DeliveryVersion, Parcel } from './model.ts'

export function manilaDeliveryDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', dateStyle: 'short' }).format(now)
}

const normalized = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ')

export function resolveDestination(input: AddressLocation) {
  const city = normalized(input.city).replace(/ city$/, '')
  const province = normalized(input.province)
  const postal = input.postal.trim()
  if (!city || !province || !postal) return { status: 'incomplete' } as const
  const localMatches = destinations.filter(row => normalized(row.city).replace(/ city$/, '') === city && normalized(row.province) === province)
  const destination = localMatches.find(row => row.postal === postal)
  if (destination) return { status: 'matched', destination } as const
  const conflicting = !/^\d{4}$/.test(postal) || localMatches.length > 0 || destinations.some(row => row.postal === postal)
  return { status: conflicting ? 'conflict' : 'unsupported' } as const
}

export function deliveryOptions(version: DeliveryVersion | undefined, input: AddressLocation) {
  const location = resolveDestination(input)
  if (location.status !== 'matched') return { status: location.status } as const
  const zone = version?.zones[location.destination.zone]
  if (!version || !zone?.enabled) return { status: 'closed' } as const
  const couriers = version.couriers.filter(courier => courier.enabled && courier.zones.includes(location.destination.zone))
  if (couriers.length === 0) return { status: 'no-service' } as const
  return { status: 'available', destination: location.destination, zone, couriers } as const
}

export function parcelForBag(lines: readonly { productId: string; variantId: string; quantity: number }[]): Parcel | undefined {
  if (!lines.length) return undefined
  let grams = 0
  let longestCm = 0
  for (const { productId, variantId, quantity } of lines) {
    const key = productId + ':' + variantId
    const fixture = Object.hasOwn(packageFixtures, key) ? packageFixtures[key]
      : Object.hasOwn(packageFixtures, productId) ? packageFixtures[productId] : undefined
    if (!fixture || !Number.isSafeInteger(quantity) || quantity < 1) return undefined
    grams += fixture.grams * quantity
    longestCm = Math.max(longestCm, fixture.longestCm)
  }
  return Number.isSafeInteger(grams) ? { grams, longestCm } : undefined
}

export type QuoteInput = { address: AddressLocation; courierId: string; subtotal: number; discount: number; parcel?: Parcel }

export function quoteDelivery(version: DeliveryVersion | undefined, { address, courierId, subtotal, discount, parcel }: QuoteInput): DeliveryQuote | undefined {
  if (!version || !parcel || ![subtotal, discount, parcel.grams, parcel.longestCm].every(Number.isSafeInteger) ||
    subtotal <= 0 || discount < 0 || discount > subtotal || parcel.grams <= 0 || parcel.longestCm <= 0) return undefined
  const options = deliveryOptions(version, address)
  if (options.status !== 'available') return undefined
  const courier = options.couriers.find(row => row.id === courierId)
  if (!courier) return undefined

  const { zone, destination } = options
  const standard = zone.fee
  const merchandise = subtotal - discount
  const waiver = merchandise >= previewRules.freeShippingFrom * 100 ? standard : 0
  const heavy = parcel.grams > version.heavy.threshold ? version.heavy.fee : 0
  const oversized = parcel.longestCm > version.oversized.threshold ? version.oversized.fee : 0
  const shipping = standard - waiver + heavy + oversized
  const total = merchandise + shipping
  if (!Number.isSafeInteger(total)) return undefined
  return {
    version: version.id, effectiveOn: version.effectiveOn, destination: { ...destination },
    courier: { ...courier, zones: [...courier.zones] }, parcel: { ...parcel },
    subtotal, discount, standard, waiver, heavy, oversized, shipping, total,
    codEligible: zone.cod && courier.cod && subtotal <= previewRules.codLimit * 100,
  }
}
