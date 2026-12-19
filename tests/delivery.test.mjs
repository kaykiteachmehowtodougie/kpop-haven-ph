import assert from 'node:assert/strict'
import test from 'node:test'
import { destinations, initialVersion } from '../src/features/delivery/fixtures.ts'
import { deliveryOptions, manilaDeliveryDay, parcelForBag, quoteDelivery, resolveDestination } from '../src/features/delivery/pricing.ts'
import { activeDeliveryVersion, createDeliveryPreview, deliveryReviewKey } from '../src/features/delivery/service.ts'

const day = '2026-12-16'
const destination = (id) => destinations.find(row => row.id === id)
const bacolod = destination('bacolod')
const request = {
  address: bacolod, courierId: 'express', subtotal: 200_000, discount: 0,
  parcel: { grams: 1_000, longestCm: 30 },
}
const quote = (overrides = {}) => quoteDelivery(initialVersion, { ...request, ...overrides })
const setup = () => createDeliveryPreview({ today: () => day, newId: () => 'test-reference' })
const review = (input = request, version = initialVersion) => ({
  id: 'checkout-attempt', key: deliveryReviewKey(quoteDelivery(version, input), 'bag'),
})

test('location matching handles whitespace, City suffixes and same-name cities without falling back across zones', () => {
  assert.equal(resolveDestination({ city: '  Talisay  CITY ', province: 'negros  occidental', postal: '6115' }).destination.id, 'talisay-negros')
  assert.equal(resolveDestination(destination('talisay-cebu')).destination.zone, 'visayas')
  assert.equal(resolveDestination({ ...bacolod, postal: '6115' }).status, 'conflict')
  assert.equal(resolveDestination({ ...bacolod, province: 'Cebu' }).status, 'conflict')
  assert.equal(resolveDestination({ ...bacolod, postal: '610X' }).status, 'conflict')
  assert.equal(resolveDestination({ ...bacolod, postal: '' }).status, 'incomplete')
  assert.equal(resolveDestination({ city: 'Other city', province: 'Other province', postal: '0000' }).status, 'unsupported')
})

test('the five provisional zone rate tiers resolve to exact centavos', () => {
  const rates = [['bacolod', 8_000], ['silay', 8_000], ['victorias', 12_000], ['iloilo', 18_000], ['quezon-city', 22_000], ['davao', 25_000]]
  assert.deepEqual(rates.map(([id]) => quote({ address: destination(id) }).standard), rates.map(([, fee]) => fee))
})

test('zone closures, disabled couriers, uncovered routes and empty courier coverage block delivery', () => {
  const version = structuredClone(initialVersion)
  assert.deepEqual(deliveryOptions(version, bacolod).couriers.map(row => row.id), ['express', 'haven'])
  assert.equal(quote({ address: destination('iloilo'), courierId: 'haven' }), undefined)
  version.couriers[0].enabled = false
  assert.equal(quoteDelivery(version, request), undefined)
  version.couriers[2].enabled = false
  assert.equal(deliveryOptions(version, bacolod).status, 'no-service')
  version.zones.local.enabled = false
  assert.equal(deliveryOptions(version, bacolod).status, 'closed')
})

test('COD requires the zone, courier and unrounded pre-discount ₱3,000 cap', () => {
  assert.equal(quote({ subtotal: 300_000, discount: 100_000, courierId: 'haven' }).codEligible, true)
  assert.equal(quote({ subtotal: 300_001, discount: 100_000 }).codEligible, false)
  assert.equal(quote({ address: destination('iloilo') }).codEligible, false)
  assert.equal(quote({ address: destination('quezon-city'), courierId: 'lbc' }).codEligible, false)
})

test('exact post-discount waiver boundary leaves independently applied surcharges payable', () => {
  const parcel = { grams: 2_001, longestCm: 61 }
  const below = quote({ subtotal: 280_000, discount: 30_001, parcel })
  const at = quote({ subtotal: 280_000, discount: 30_000, parcel })
  assert.deepEqual([below.waiver, below.shipping, below.total], [0, 20_500, 270_499])
  assert.deepEqual([at.standard, at.waiver, at.heavy, at.oversized, at.shipping, at.total], [8_000, 8_000, 5_000, 7_500, 12_500, 262_500])
  assert.equal(quote({ parcel: { grams: 2_000, longestCm: 60 } }).shipping, 8_000)
  assert.equal(quote({ parcel: { grams: 2_001, longestCm: 60 } }).shipping, 13_000)
  assert.equal(quote({ parcel: { grams: 2_000, longestCm: 61 } }).shipping, 15_500)
})

test('the parcel basis uses variant fixtures and quantity and rejects missing inputs', () => {
  assert.deepEqual(parcelForBag([
    { productId: 'daydream', variantId: 'set-of-2', quantity: 2 },
    { productId: 'ate-tote', variantId: 'cream', quantity: 1 },
  ]), { grams: 2_700, longestCm: 35 })
  assert.equal(parcelForBag([{ productId: 'unknown', variantId: '', quantity: 1 }]), undefined)
  assert.equal(parcelForBag([{ productId: 'daydream', variantId: 'set-of-2', quantity: 0.5 }]), undefined)
  assert.equal(quote({ discount: -1 }), undefined)
  assert.equal(quote({ parcel: undefined }), undefined)
})

test('version scheduling uses Manila midnight, same-day sequence and captured settings', () => {
  let now = new Date('2026-12-16T15:59:59Z')
  const service = createDeliveryPreview({ today: () => manilaDeliveryDay(now) })
  assert.equal(manilaDeliveryDay(now), day)
  const draft = structuredClone(initialVersion)
  draft.zones.local.fee = 9_123
  const scheduled = service.publish('admin', 1, '2026-12-17', draft)
  draft.zones.local.fee = 1
  assert.equal(activeDeliveryVersion(service.getVersions(), manilaDeliveryDay(now)).id, 1)
  now = new Date('2026-12-16T16:00:00Z')
  assert.equal(activeDeliveryVersion(service.getVersions(), manilaDeliveryDay(now)).zones.local.fee, 9_123)
  const replacement = service.publish('admin', scheduled.id, '2026-12-17', draft)
  assert.equal(activeDeliveryVersion(service.getVersions(), manilaDeliveryDay(now)).id, replacement.id)
  assert.equal(service.getVersions()[0].zones.local.fee, 8_000)
})

test('publication is Admin-only, validates configuration and rejects stale, retroactive and impossible versions', () => {
  const service = setup()
  assert.throws(() => service.publish('staff', 1, day, initialVersion), /Administrator/)
  assert.throws(() => service.publish('admin', 1, '2026-12-15', initialVersion), /Manila date/)
  assert.throws(() => service.publish('admin', 1, '2027-02-30', initialVersion), /Manila date/)
  assert.throws(() => service.publish('admin', 1, day, { ...initialVersion, heavy: { threshold: 0, fee: 1 } }), /thresholds/)
  const draft = structuredClone(initialVersion)
  draft.couriers[0].zones = []
  assert.throws(() => service.publish('admin', 1, day, draft), /assign at least one zone/)
  draft.couriers[0].enabled = false
  draft.couriers[0].name = ' lbc '
  assert.throws(() => service.publish('admin', 1, day, draft), /unique courier/)
  service.publish('admin', 1, day, initialVersion)
  assert.throws(() => service.publish('admin', 1, day, initialVersion), /newer version/)
})

test('placement rechecks coverage, version, discount, bag and COD against what was reviewed', () => {
  const service = setup()
  const reviewed = review()
  assert.throws(() => service.place(reviewed, request, 'other bag', false), /pricing changed/)
  assert.throws(() => service.place(reviewed, { ...request, discount: 500 }, 'bag', false), /pricing changed/)
  const noCod = { ...request, address: destination('iloilo') }
  assert.throws(() => service.place(review(noCod), noCod, 'bag', true), /Cash on Delivery/)
  service.publish('admin', 1, day, initialVersion)
  assert.throws(() => service.place(reviewed, request, 'bag', false), /pricing changed/)
  assert.equal(service.getShipments().length, 0)
})

test('accepted rate and service snapshots survive publication, equivalent replay and shipment lifecycle updates', () => {
  const service = setup()
  const input = { ...request, courierId: 'haven' }
  const reviewed = review(input)
  const shipment = service.place(reviewed, input, 'bag', true)
  const draft = structuredClone(initialVersion)
  draft.zones.local.fee = 100
  draft.couriers[2].name = 'Updated name'
  draft.couriers[2].enabled = false
  service.publish('admin', 1, day, draft)
  assert.equal(service.place(reviewed, input, 'bag', true).reference, shipment.reference)
  assert.throws(() => service.place(reviewed, { ...input, subtotal: 1 }, 'bag', true), /different details/)
  assert.equal(service.getShipments().length, 1)
  assert.equal(shipment.quote.courier.name, 'Haven local delivery')
  assert.equal(shipment.quote.standard, 8_000)
  assert.throws(() => service.advance('staff', shipment.reference, 'Preparing', 'DEMO-1'), /Administrator/)
  assert.throws(() => service.advance('admin', shipment.reference, 'Preparing', 'https://example.test'), /fictional tracking/)
  service.advance('admin', shipment.reference, 'Preparing', 'DEMO-1')
  service.cancel(shipment.reference)
  assert.equal(service.getShipments()[0].status, 'Dispatched')
  assert.throws(() => service.advance('admin', shipment.reference, 'Preparing', 'DEMO-2'), /status changed/)
  service.advance('admin', shipment.reference, 'Dispatched', '')
  assert.equal(service.getShipments()[0].status, 'Delivered')
  assert.equal(service.getShipments()[0].tracking, 'DEMO-1')
})
