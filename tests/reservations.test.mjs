import assert from 'node:assert/strict'
import test from 'node:test'
import { createReservationPreview } from '../src/features/reservations/service.ts'
import { initialVersion } from '../src/features/delivery/fixtures.ts'
import { paymentAdmin as admin, paymentCustomer as owner, paymentStaff as staff } from '../src/features/payment-preview/service.ts'

const other = { role: 'customer', id: 'different-fixture-owner' }
const bacolodStaff = { role: 'staff', branch: 'Bacolod' }
const card = { productId: 'born-pink', variantId: 'holographic', quantity: 1 }
const album = { productId: 'daydream', variantId: 'blue-noon', quantity: 1 }
const pickup = { branch: 'Bacolod', lines: [card], voucher: '', credit: 0, method: 'gcash', fulfillment: { kind: 'pickup' } }
const delivery = { ...pickup, method: 'cod', fulfillment: { kind: 'delivery', city: 'Bacolod', province: 'Negros Occidental', postal: '6100', courierId: 'haven' } }
const proofFile = new File(['%PDF-1.4\nDemo\n%%EOF'], 'demo.pdf', { type: 'application/pdf' })

function fixture() {
  let time = Date.parse('2026-12-16T02:00:00Z')
  let id = 0
  let versions = [initialVersion]
  const service = createReservationPreview({ now: () => new Date(time), versions: () => versions })
  const place = (request = pickup, viewer = owner, key = `request-${++id}`) => service.place(viewer, key, request, service.review(request).key)
  const order = (ref, viewer = admin) => service.list(viewer).find(row => row.id === ref)
  const stock = (branch = 'Bacolod', line = card) => service.stock(admin, branch).find(row => row.productId === line.productId && row.variantId === line.variantId)
  const advance = (hours) => { time += hours * 3_600_000 }
  const receipt = (ref, amount, reference = `DEMO-PROOF-${++id}`) => service.submit(owner, ref, {
    method: order(ref).request.method, reference, sender: 'Demo sender', amount, file: proofFile, remarks: '',
    transferredAt: new Date(time + 8 * 3_600_000).toISOString().slice(0, 16),
  })
  const verify = (ref) => {
    const proof = order(ref).pendingProof
    return service.decide(admin, ref, proof.id, { kind: 'receipt', confirmed: true, confirmedAmount: (proof.amount / 100).toFixed(2), reviewedRisk: false })
  }
  return { service, place, order, stock, advance, receipt, verify, setVersions(next) { versions = next } }
}

test('review and cart quantity edits create no holds; placement creates one temporary hold per distinct line', () => {
  const { service, place, order, stock } = fixture()
  service.review({ ...pickup, lines: [{ ...card, quantity: 2 }] })
  assert.equal(stock().reserved, 0)
  assert.equal(service.history(admin).length, 0)
  const ref = place({ ...pickup, lines: [card, album] })
  assert.equal(order(ref).state, 'temporary')
  assert.equal(order(ref).deadline, '2026-12-17T02:00:00.000Z')
  assert.deepEqual([stock().onHand, stock().temporary, stock().confirmed, stock().available], [1, 1, 0, 0])
  assert.equal(service.history(admin).length, 2)
  assert.equal(stock('Silay').onHand, 0)
  assert.equal(stock('Talisay').available, 2)
  assert.equal(stock('Bacolod', { ...album, variantId: 'white-midnight' }).available, 2)
})

test('invalid and duplicate quantities, stale review, and insufficient multi-line placement cannot create orphan holds', () => {
  const { service, place, stock } = fixture()
  for (const quantity of [0, -1, 1.5, NaN, Infinity]) assert.throws(() => place({ ...pickup, lines: [{ ...card, quantity }] }), /whole quantities/)
  assert.throws(() => place({ ...pickup, lines: [card, card] }), /distinct/)
  assert.throws(() => place({ ...pickup, lines: [album, { ...card, quantity: 2 }] }), /shortage.*0 units|shortage.*1 units/)
  assert.equal(stock('Bacolod', album).reserved, 0)
  const reviewed = service.review(pickup).key
  assert.throws(() => service.place(owner, 'cart-change', { ...pickup, lines: [album] }, reviewed), /changed/)
  assert.equal(service.history(admin).length, 0)
})

test('competing same-branch last-unit attempts serialize in memory and equivalent placement retries are stable', () => {
  const { service, stock } = fixture()
  const first = service.review(pickup).key
  const second = service.review(pickup).key
  const ref = service.place(owner, 'first-attempt', pickup, first)
  assert.equal(service.place(owner, 'first-attempt', pickup, first), ref)
  assert.throws(() => service.place(owner, 'first-attempt', { ...pickup, lines: [album] }, first), /different details/)
  assert.throws(() => service.place(other, 'second-attempt', pickup, second), /0 units available/)
  assert.equal(stock().available, 0)
  assert.equal(stock().reserved, 1)
  assert.equal(service.history(admin).length, 1)
})

test('availability changes force a fresh review even if units remain, and an unaffordable wallet leaves stock untouched', () => {
  const { service, place, stock } = fixture()
  const request = { ...pickup, branch: 'Talisay' }
  const before = service.review(request)
  place(request, other)
  assert.equal(stock('Talisay').available, 1)
  assert.throws(() => service.place(owner, 'stale-review', request, before.key), /Availability.*changed/)
  assert.throws(() => place({ ...pickup, credit: 100 }, other), /available wallet credit/)
  assert.equal(stock().available, 1)
  assert.equal(service.history(admin).length, 1)
})

for (const [method, electronic] of [['gcash', 'GCash'], ['maya', 'Maya'], ['bank_transfer', 'Bank transfer']]) {
  test(`${electronic} evidence protects stock, verified settlement confirms once, and authorized pickup consumes once`, async () => {
    const { service, place, order, stock, receipt, verify } = fixture()
    const ref = place({ ...pickup, method })
    await receipt(ref, '690.00')
    assert.equal(order(ref).pending, true)
    assert.throws(() => service.confirm(admin, ref), /settlement/)
    assert.throws(() => service.consume(admin, ref, 'Bacolod'), /confirmed reservation/)
    await verify(ref)
    service.confirm(admin, ref)
    service.confirm(admin, ref)
    assert.equal(order(ref).state, 'confirmed')
    assert.deepEqual([stock().onHand, stock().reserved, stock().available], [1, 1, 0])
    assert.throws(() => service.consume(admin, ref, 'Silay'), /allocation branch/)
    assert.throws(() => service.consume(staff, ref, 'Bacolod'), /unavailable/)
    service.consume(bacolodStaff, ref, 'Bacolod')
    service.consume(bacolodStaff, ref, 'Bacolod')
    assert.throws(() => service.requestCancellation(owner, ref), /active/)
    assert.deepEqual([stock().onHand, stock().reserved, stock().available, stock().consumed], [0, 0, 0, 1])
    assert.deepEqual(service.history(admin).map(row => [row.state, row.onHandDelta, row.reservedDelta]),
      [['temporary', 0, 1], ['confirmed', 0, 0], ['consumed', -1, -1]])
  })
}

test('original electronic deadline is strict and protected proof remains reviewable after it', async () => {
  const { service, place, order, stock, receipt, verify, advance } = fixture()
  const protectedId = place()
  const unpaid = place({ ...pickup, lines: [album] })
  advance(23)
  assert.equal(order(unpaid).status, 'Approaching expiry')
  assert.equal(service.expire(admin), 0)
  await receipt(protectedId, '690')
  advance(1)
  await assert.rejects(receipt(unpaid, '1450'), /current preview time/)
  assert.equal(service.expire(admin), 1)
  assert.equal(service.expire(admin), 0)
  assert.equal(order(unpaid).state, 'expired')
  assert.equal(order(protectedId).state, 'temporary')
  assert.equal(stock().available, 0)
  await verify(protectedId)
  service.confirm(admin, protectedId)
  assert.equal(order(protectedId).state, 'confirmed')
})

test('partial receipts, supplementary evidence, extensions and late verification retain the temporary hold', async () => {
  const { service, place, order, receipt, verify, advance } = fixture()
  const ref = place()
  await receipt(ref, '100')
  await verify(ref)
  assert.equal(order(ref).status, 'Verified partial payment protection')
  assert.throws(() => service.confirm(admin, ref), /clearance/)
  await assert.rejects(service.discrepancy(staff, ref, { kind: 'extend', deadline: '2026-12-18T10:00', reason: 'Preview extension' }), /unavailable/)
  await service.discrepancy(admin, ref, { kind: 'extend', deadline: '2026-12-18T10:00', reason: 'Preview extension' })
  assert.equal(order(ref).deadline, '2026-12-18T02:00:00.000Z')
  advance(25)
  assert.equal(service.expire(admin), 0)
  await receipt(ref, '590')
  advance(24)
  assert.equal(order(ref).status, 'Pending verification protection')
  assert.equal(service.expire(admin), 0)
  await verify(ref)
  service.confirm(admin, ref)
  assert.equal(order(ref).state, 'confirmed')
})

test('expired verified funds remain intact until referral and authorized cancellation release the hold', async () => {
  const { service, place, order, stock, receipt, verify, advance } = fixture()
  const ref = place({ ...pickup, credit: 1_000 })
  await receipt(ref, '100')
  await verify(ref)
  advance(24)
  assert.equal(service.expire(admin), 0)
  assert.match(order(ref).status, /Administrator review/)
  service.requestCancellation(owner, ref)
  assert.throws(() => service.approveCancellation(admin, ref, 'Authorized'), /referred/)
  await service.discrepancy(admin, ref, { kind: 'refer', reason: 'Review verified funds' })
  assert.equal(stock().available, 0)
  service.approveCancellation(admin, ref, 'Authorized cancellation; Finance review remains open')
  service.approveCancellation(admin, ref, 'Repeated')
  assert.equal(stock().released, 1)
  assert.equal(stock().onHand, 1)
  assert.equal(order(ref).payment.verified, 10_000)
  assert.equal(service.walletBalance(owner).reserved, 0)
})

test('unresolved excess blocks fulfillment until the existing simulated disposition is complete', async () => {
  const { service, place, receipt, verify, order } = fixture()
  const ref = place()
  await receipt(ref, '700')
  await verify(ref)
  assert.match(order(ref).status, /Unresolved overpayment/)
  assert.throws(() => service.confirm(admin, ref), /discrepancy/)
  await service.discrepancy(owner, ref, { kind: 'request', preference: 'refund' })
  await service.discrepancy(admin, ref, { kind: 'approve' })
  assert.throws(() => service.consume(admin, ref, 'Bacolod'), /confirmed/)
  await service.discrepancy(admin, ref, { kind: 'complete', refundReference: 'DEMO-REFUND-ABC', originalMethodConfirmed: true })
  service.confirm(admin, ref)
  assert.equal(order(ref).state, 'confirmed')
})

test('cash acceptance checks delivery and pickup eligibility, with COD dispatch and COP collection handoffs', () => {
  const { service, place, stock, order } = fixture()
  assert.throws(() => place({ ...delivery, fulfillment: { ...delivery.fulfillment, city: 'Iloilo City', province: 'Iloilo', postal: '5000', courierId: 'express' } }), /eligible cash/)
  assert.throws(() => place({ ...delivery, lines: [{ ...album, quantity: 3 }] }), /eligible cash/)
  assert.throws(() => place({ ...delivery, method: 'cash_pickup' }), /eligible cash/)
  const cod = place(delivery)
  assert.equal(order(cod).quote.shipping, 8_000)
  assert.equal(order(cod).deadline, undefined)
  assert.throws(() => service.confirm(bacolodStaff, cod), /Administrator/)
  service.confirm(admin, cod)
  service.consume(bacolodStaff, cod, 'Bacolod')
  assert.equal(stock().onHand, 0)
  const cop = place({ ...pickup, method: 'cash_pickup', branch: 'Talisay' })
  service.confirm(admin, cop)
  assert.throws(() => service.consume(staff, cop, 'Talisay'), /cash collection/)
  assert.deepEqual(service.ledgerFacts(admin).pickups, [])
  service.consume(staff, cop, 'Talisay', true)
  service.consume(staff, cop, 'Talisay', true)
  assert.equal(stock('Talisay').consumed, 1)
  assert.deepEqual(service.ledgerFacts(admin).pickups.map(({ order, amount }) => ({ order, amount })), [{ order: cop, amount: order(cop).quote.externalDue }])
  assert.throws(() => service.ledgerFacts(staff), /Administrator/)
})

test('cash and wallet holds do not expire on the electronic clock; confirmed cancellations require review', () => {
  const { service, place, order, stock, advance } = fixture()
  const ref = place({ ...pickup, method: 'cash_pickup' })
  advance(48)
  assert.equal(service.expire(admin), 0)
  service.confirm(admin, ref)
  service.requestCancellation(owner, ref)
  assert.equal(order(ref).state, 'confirmed')
  assert.throws(() => service.consume(admin, ref, 'Bacolod', true), /cancellation hold/)
  assert.throws(() => service.approveCancellation(bacolodStaff, ref, 'Test'), /Administrator/)
  service.approveCancellation(admin, ref, 'Authorized before pickup')
  assert.equal(stock().available, 1)
})

test('full and partial wallet tender settle once and stock remains reserved until fulfillment', async () => {
  const { service, place, receipt, verify, stock, advance } = fixture()
  const full = place({ ...pickup, method: 'wallet', credit: 69_000 })
  advance(25)
  assert.equal(service.expire(admin), 0)
  assert.equal(service.walletBalance(owner).reserved, 69_000)
  service.confirm(admin, full)
  service.confirm(admin, full)
  assert.deepEqual(service.walletBalance(owner), { total: 81_000, reserved: 0, available: 81_000 })
  const partial = place({ ...pickup, branch: 'Talisay', credit: 10_000 })
  assert.throws(() => service.confirm(admin, partial), /settlement/)
  await receipt(partial, '590')
  await verify(partial)
  service.confirm(admin, partial)
  assert.equal(service.walletBalance(owner).total, 71_000)
  assert.deepEqual([stock().onHand, stock().available], [1, 0])
})

test('checkout failure, shortage, unpaid cancellation and unpaid expiry do not orphan inventory or wallet holds', () => {
  const { service, stock, place, advance } = fixture()
  const request = { ...pickup, credit: 100 }
  const reviewed = service.review(request).key
  assert.throws(() => service.place(owner, 'checkout-failure', request, reviewed, true), /checkout failed/)
  assert.equal(stock().available, 1)
  assert.equal(service.walletBalance(owner).reserved, 0)
  assert.equal(service.list(owner).length, 0)
  const ref = place(request)
  assert.throws(() => place(request), /shortage/)
  assert.equal(service.walletBalance(owner).reserved, 100)
  service.requestCancellation(owner, ref)
  service.requestCancellation(owner, ref)
  assert.equal(stock().released, 1)
  assert.equal(service.walletBalance(owner).reserved, 0)
  place(request)
  advance(24)
  assert.equal(service.expire(admin), 1)
  assert.equal(service.walletBalance(owner).reserved, 0)
  assert.equal(stock().available, 1)
})

test('customer ownership and branch staff restrictions scope records, stock and movement history', () => {
  const { service, place } = fixture()
  const a = place()
  const b = place({ ...pickup, branch: 'Talisay' }, other)
  assert.deepEqual(service.list(owner).map(row => row.id), [a])
  assert.deepEqual(service.list(staff).map(row => row.id), [b])
  assert.deepEqual(service.list(admin).map(row => row.id), [a, b])
  assert.deepEqual(service.stock(owner), [])
  assert.ok(service.stock(staff).every(row => row.branch === 'Talisay'))
  assert.deepEqual(service.stock(staff, 'Bacolod'), [])
  assert.deepEqual(service.history(owner).map(row => [row.order, row.reason, row.actor]), [[a, '', '']])
  assert.throws(() => service.requestCancellation(other, a), /unavailable/)
})

test('delivery quote versions revalidate at placement while existing reservations preserve shipping and allocation', () => {
  const { service, place, order, setVersions } = fixture()
  const ref = place(delivery)
  const otherRequest = { ...delivery, branch: 'Talisay' }
  const reviewed = service.review(otherRequest).key
  const revised = structuredClone(initialVersion)
  revised.id = 2
  revised.zones.local.fee = 10_050
  setVersions([initialVersion, revised])
  assert.throws(() => service.place(owner, 'rate-changed', otherRequest, reviewed), /pricing changed/)
  assert.deepEqual([order(ref).quote.shipping, order(ref).quote.delivery.version, order(ref).request.branch], [8_000, 1, 'Bacolod'])
})
