import { auditedPreview } from '../../admin/security-audit/events.ts'
import { initialVersion } from './fixtures.ts'
import { zoneIds, type DeliveryQuote, type DeliverySettings, type DeliveryVersion, type Shipment } from './model.ts'
import { manilaDeliveryDay, quoteDelivery, resolveDestination, type QuoteInput } from './pricing.ts'

type Role = 'admin' | 'staff'
type ReviewedDelivery = { id: string; key: string }
export type { ReviewedDelivery }

export function activeDeliveryVersion(versions: readonly DeliveryVersion[], day: string) {
  for (let index = versions.length - 1; index >= 0; index--) {
    if (versions[index].effectiveOn <= day) return versions[index]
  }
  return undefined
}

export function deliveryReviewKey(quote: DeliveryQuote, bagKey: string) {
  return JSON.stringify([quote.version, quote.destination.id, quote.courier.id, quote.subtotal, quote.discount,
    quote.parcel.grams, quote.parcel.longestCm, bagKey])
}

function validDay(day: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(day + 'T00:00:00Z').toJSON()?.slice(0, 10) === day
}

const validFee = (fee: number) => Number.isSafeInteger(fee) && fee >= 0 && fee <= 1_000_000
const validThreshold = (value: number) => Number.isSafeInteger(value) && value > 0 && value <= 100_000

export function createDeliveryPreview({ today = manilaDeliveryDay, newId = () => crypto.randomUUID() } = {}) {
  let versions: readonly DeliveryVersion[] = [structuredClone(initialVersion)]
  let shipments: readonly Shipment[] = []
  const placed = new Map<string, { requestKey: string; reference: string }>()
  const listeners = new Set<() => void>()
  const notify = () => { for (const listener of listeners) listener() }

  function publish(role: Role, expected: number, effectiveOn: string, settings: DeliverySettings) {
    if (role !== 'admin') throw new Error('Administrator access required.')
    const latest = versions[versions.length - 1]
    if (expected !== latest.id) throw new Error('A newer version was saved. Reload the settings before publishing.')
    if (!validDay(effectiveOn) || effectiveOn < today() || effectiveOn < latest.effectiveOn) {
      throw new Error('Use today or a later Manila date, on or after the latest version.')
    }

    if (zoneIds.some(id => !settings.zones[id] || !validFee(settings.zones[id].fee))) {
      throw new Error('Enter a valid standard fee for every zone, up to ₱10,000.')
    }
    if ([settings.heavy, settings.oversized].some(rule => !validFee(rule.fee) || !validThreshold(rule.threshold))) {
      throw new Error('Enter whole-number parcel thresholds and valid surcharge amounts.')
    }
    const couriers = settings.couriers.map(row => ({ ...row, name: row.name.trim(), zones: [...new Set(row.zones)] }))
    if (couriers.some(row => !row.id || !row.name || row.name.length > 60 ||
      !['courier', 'in-house'].includes(row.mode) || row.zones.some(zone => !zoneIds.includes(zone)) ||
      (row.enabled && row.zones.length === 0)) ||
      new Set(couriers.map(row => row.id)).size !== couriers.length ||
      new Set(couriers.map(row => row.name.toLowerCase())).size !== couriers.length) {
      throw new Error('Use unique courier names and assign at least one zone to each enabled delivery service.')
    }
    const version = structuredClone({ ...settings, couriers, id: latest.id + 1, effectiveOn })
    versions = [...versions, version]
    notify()
    return version
  }

  function place(review: ReviewedDelivery, input: QuoteInput, bagKey: string, cod: boolean) {
    const location = resolveDestination(input.address)
    const requestKey = JSON.stringify([review.key, bagKey, input.courierId, input.subtotal, input.discount,
      input.parcel?.grams, input.parcel?.longestCm, location.status === 'matched' ? location.destination.id : null, cod])
    const existing = placed.get(review.id)
    if (existing) {
      if (existing.requestKey !== requestKey) throw new Error('This delivery preview was already recorded with different details.')
      return shipments.find(shipment => shipment.reference === existing.reference)!
    }
    const placedOn = today()
    const quote = quoteDelivery(activeDeliveryVersion(versions, placedOn), input)
    if (!quote || deliveryReviewKey(quote, bagKey) !== review.key) {
      throw new Error('Delivery details or pricing changed. Return to checkout to review the current quote.')
    }
    if (cod && !quote.codEligible) throw new Error('Cash on Delivery is unavailable for this quote.')
    const shipment: Shipment = { reference: 'DEMO-' + newId().toUpperCase(), quote, placedOn, status: 'Preparing' }
    shipments = [shipment, ...shipments]
    placed.set(review.id, { requestKey, reference: shipment.reference })
    notify()
    return shipment
  }

  function advance(role: Role, reference: string, expected: Shipment['status'], tracking: string) {
    if (role !== 'admin') throw new Error('Administrator access required.')
    const shipment = shipments.find(row => row.reference === reference)
    if (!shipment || shipment.status !== expected || (expected !== 'Preparing' && expected !== 'Dispatched')) {
      throw new Error('The shipment status changed. Refresh the shipment before trying again.')
    }
    const code = tracking.trim()
    if (expected === 'Preparing' && !/^[A-Za-z0-9-]{3,40}$/.test(code)) {
      throw new Error('Enter a fictional tracking or delivery reference with 3–40 letters, numbers or hyphens.')
    }
    const next: Shipment = expected === 'Preparing'
      ? { ...shipment, status: 'Dispatched', tracking: code }
      : { ...shipment, status: 'Delivered' }
    shipments = shipments.map(row => row.reference === reference ? next : row)
    notify()
  }

  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    getVersions: () => versions,
    getShipments: () => shipments,
    publish, place, advance,
    cancel(reference: string) {
      const shipment = shipments.find(row => row.reference === reference)
      if (shipment?.status !== 'Preparing') return
      shipments = shipments.map(row => row.reference === reference ? { ...row, status: 'Cancelled' } : row)
      notify()
    },
  }
}

export const deliveryPreview = auditedPreview(createDeliveryPreview(), { publish: 'Shipping configuration' })
