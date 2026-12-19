import assert from 'node:assert/strict'
import test from 'node:test'
import { branchPolicies, planAllocation } from '../src/features/reservations/allocation.ts'
import { initialVersion } from '../src/features/delivery/fixtures.ts'
import { createReservationPreview } from '../src/features/reservations/service.ts'
import { paymentAdmin as admin, paymentCustomer as owner } from '../src/features/payment-preview/service.ts'

const other = { role: 'customer', id: 'different-fixture-owner' }
const staff = branch => ({ role: 'staff', branch })
const card = { productId: 'born-pink', variantId: 'holographic', quantity: 3 }
const album = { productId: 'daydream', variantId: 'white-midnight', quantity: 1 }
const pickup = { branch: 'Bacolod', lines: [card], voucher: '', credit: 0, method: 'cash_pickup', fulfillment: { kind: 'pickup' }, consolidate: true }
const delivery = { ...pickup, method: 'cod', fulfillment: { kind: 'delivery', city: 'Bacolod', province: 'Negros Occidental', postal: '6100', courierId: 'express' } }

function fixture(policies = branchPolicies) {
  let versions = [initialVersion]
  let number = 0
  const service = createReservationPreview({ now: () => new Date('2026-12-17T02:00:00Z'), versions: () => versions, policies })
  const place = (request = pickup, customer = owner, failure = false) =>
    service.place(customer, 'order-' + ++number, request, service.review(request).key, failure)
  const stock = (branch, viewer = admin) => service.stock(viewer, branch).find(row => row.productId === card.productId && row.variantId === card.variantId)
  const order = (id, viewer = admin) => service.list(viewer).find(row => row.id === id)
  const transferFor = id => service.transfers(admin).find(row => row.order === id && row.state !== 'superseded')
  const manifest = transfer => transfer.lines.map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity }))
  function dispatch(id) {
    const transfer = transferFor(id)
    service.decideTransfer(admin, transfer.id, true, 'Approved fixture coverage')
    service.dispatchTransfer(staff(transfer.source), transfer.id, manifest(transfer), 'DEMO-DISPATCH-01')
    return transfer.id
  }
  function intake(transfer, counts, key = 'receipt-' + ++number, branch = 'Bacolod') {
    const dispositions = { accepted: 0, damaged: 0, rejected: 0, missing: 0, ...counts }
    const quantity = Object.values(dispositions).reduce((sum, value) => sum + value, 0)
    service.receiveTransfer(staff(branch), transfer, key, [{ ...card, ...dispositions, quantity }], 'Fictional inspection', 'DEMO-INSPECT-01')
  }
  const totals = () => service.conservation(admin).find(row => row.product === card.productId && row.variant === card.variantId)
  return { service, place, stock, order, transferFor, manifest, dispatch, intake, totals, versions: value => { versions = value } }
}

test('allocation prefers a suitable single branch, with fixed final priority at an equal score', () => {
  const available = (branch, line) => line.productId === card.productId ? branch === 'Bacolod' ? 2 : 3 : 1
  assert.equal(planAllocation([card, album], available, { kind: 'delivery', postal: '6100' }).plan.destination, 'Talisay')
  assert.equal(planAllocation([card, album], () => 3, { kind: 'delivery', postal: '6115' }).plan.destination, 'Talisay')
  assert.equal(planAllocation([card, album], () => 3, { kind: 'delivery', postal: '1100' }).plan.destination, 'Bacolod')
  assert.equal(planAllocation([card], () => 3, { kind: 'delivery', postal: '6116' }).plan.destination, 'Talisay')
})

test('source branch count is minimized before units and proximity, and pickup retains the selected branch', () => {
  const available = (branch, line) => {
    if (line.productId === card.productId) return { Bacolod: 2, Talisay: 2, Silay: 1 }[branch]
    return { Bacolod: 0, Talisay: 2, Silay: 2 }[branch]
  }
  const lines = [card, { ...album, quantity: 3 }]
  const home = planAllocation(lines, available, { kind: 'delivery', postal: '6100' }).plan
  assert.deepEqual([home.destination, home.transferRequests, home.transferredUnits], ['Talisay', 1, 2])
  const selected = planAllocation(lines, available, { kind: 'pickup', destination: 'Bacolod' })
  assert.deepEqual([selected.plan.destination, selected.plan.transferRequests], ['Bacolod', 2])
  assert.ok(selected.alternatives.includes('Talisay'))
})

test('inactive sources and inbound restrictions exclude stock and suggest explicit pickup alternatives', () => {
  const policies = structuredClone(branchPolicies)
  policies.Bacolod.inbound = false
  policies.Silay.active = false
  const available = branch => ({ Bacolod: 1, Talisay: 3, Silay: 10 }[branch])
  const result = planAllocation([card], available, { kind: 'pickup', destination: 'Bacolod', policies })
  assert.equal(result.plan, undefined)
  assert.deepEqual(result.alternatives, ['Talisay'])
  assert.equal(planAllocation([{ ...card, quantity: 5 }], available, { kind: 'delivery', policies }).plan, undefined)
})

test('multi-branch placement protects existing source holdings, rejects shortages and replays one intent', () => {
  const { service, place, stock, order } = fixture()
  const first = service.review(pickup)
  const second = service.review(pickup)
  const id = service.place(owner, 'replay-0001', pickup, first.key)
  assert.equal(service.place(owner, 'replay-0001', pickup, first.key), id)
  assert.throws(() => service.place(other, 'competing-0001', pickup, second.key), /Insufficient eligible stock/)
  assert.throws(() => place({ ...pickup, lines: [album, { ...card, quantity: 4 }] }), /Insufficient eligible stock/)
  assert.deepEqual(order(id).consolidation.plan.allocations.map(row => [row.branch, row.quantity]), [['Bacolod', 1], ['Talisay', 2]])
  assert.deepEqual([stock('Bacolod').temporary, stock('Talisay').temporary, stock('Silay').temporary], [1, 2, 0])
  assert.equal(service.history(admin).length, 2)
  assert.equal(service.transfers(admin).length, 0)
  assert.equal(service.list(other).length, 0)
  assert.equal(order(id, owner).consolidation.plan, undefined)
})

test('wallet and stock are rolled back together if multi-branch checkout fails', () => {
  const { service, place, stock } = fixture()
  const request = { ...pickup, method: 'gcash', credit: 500 }
  assert.throws(() => place(request, owner, true), /checkout failed/)
  assert.equal(service.walletBalance(owner).reserved, 0)
  assert.deepEqual([stock('Bacolod').available, stock('Talisay').available], [1, 2])
  assert.throws(() => place({ ...request, lines: [album, { ...card, quantity: 4 }] }), /Insufficient/)
  assert.equal(service.history(admin).length, 0)
  const id = place(request)
  assert.equal(service.walletBalance(owner).reserved, 500)
  service.requestCancellation(owner, id)
  assert.equal(service.walletBalance(owner).reserved, 0)
  assert.equal(service.transfers(admin).length, 0)
})

test('pending proof and verified partial funds do not confirm or generate transfers', async () => {
  const { service, place, order } = fixture()
  const id = place({ ...pickup, method: 'maya' })
  await service.submit(owner, id, { method: 'maya', reference: 'DEMO-PARTIAL-01', sender: 'Fictional tester', amount: '100',
    transferredAt: '2026-12-17T10:00', remarks: '', file: new File(['%PDF-1.4\nFictional'], 'proof.pdf', { type: 'application/pdf' }) })
  assert.throws(() => service.confirm(admin, id), /settlement/)
  await service.decide(admin, id, order(id).pendingProof.id, { kind: 'receipt', confirmedAmount: '100', confirmed: true, reviewedRisk: false })
  assert.throws(() => service.confirm(admin, id), /settlement/)
  assert.throws(() => service.prepare(admin, id, false), /payment or cancellation hold/)
  assert.equal(service.transfers(admin).length, 0)
})

test('confirmed cash creates one unapproved request per source; only scoped Staff can dispatch and receive', () => {
  const { service, place, transferFor, manifest } = fixture()
  const id = place()
  service.confirm(admin, id)
  service.confirm(admin, id)
  const transfer = transferFor(id)
  assert.equal(transfer.state, 'requested')
  assert.equal(service.transfers(admin).length, 1)
  assert.equal(service.transfers(other).length, 0)
  assert.equal(service.transfers(staff('Silay')).length, 0)
  assert.equal(service.transfers(staff('Bacolod')).length, 1)
  assert.throws(() => service.decideTransfer(staff('Talisay'), transfer.id, true, 'Self approval'), /Administrator/)
  assert.throws(() => service.dispatchTransfer(staff('Talisay'), transfer.id, manifest(transfer)), /approved transfer/)
  service.decideTransfer(admin, transfer.id, true, 'Approved')
  assert.throws(() => service.dispatchTransfer(staff('Bacolod'), transfer.id, manifest(transfer)), /branch or role/)
  assert.throws(() => service.dispatchTransfer(admin, transfer.id, manifest(transfer)), /source-branch Staff/)
  assert.throws(() => service.dispatchTransfer(staff('Talisay'), transfer.id, [{ ...card, variantId: 'bad' }]), /Verify/)
  service.dispatchTransfer(staff('Talisay'), transfer.id, manifest(transfer))
  assert.throws(() => service.receiveTransfer(staff('Talisay'), transfer.id, 'invalid-branch', [], 'Test'), /branch or role/)
  assert.equal(service.history(staff('Talisay')).filter(row => row.state === 'transfer dispatched').length, 1)
})

test('dispatch and partial receipt balance transit and preserve destination holds; final pickup consumes exactly once', () => {
  const { service, place, stock, order, dispatch, intake, totals, transferFor, manifest } = fixture()
  const id = place()
  service.confirm(admin, id)
  const transfer = dispatch(id)
  service.dispatchTransfer(staff('Talisay'), transfer, manifest(transferFor(id)))
  assert.deepEqual([stock('Talisay').onHand, stock('Talisay').confirmed, totals().transit, totals().difference], [0, 0, 2, 0])
  assert.throws(() => place(), /Insufficient/)
  assert.throws(() => service.prepare(admin, id, false), /all confirmed/)
  intake(transfer, { accepted: 1 }, 'receipt-part-1')
  intake(transfer, { accepted: 1 }, 'receipt-part-1')
  assert.throws(() => intake(transfer, { damaged: 1 }, 'receipt-part-1'), /different information/)
  assert.throws(() => intake(transfer, { accepted: 2 }), /outstanding/)
  assert.deepEqual([stock('Bacolod').onHand, stock('Bacolod').confirmed, stock('Bacolod').available, totals().transit], [2, 2, 0, 1])
  intake(transfer, { accepted: 1 })
  assert.equal(transferFor(id).state, 'received')
  assert.equal(order(id).consolidation.ready, true)
  assert.throws(() => service.consume(admin, id, 'Bacolod', true, true), /Complete consolidation/)
  service.prepare(staff('Bacolod'), id, false)
  service.prepare(staff('Bacolod'), id, true)
  assert.throws(() => service.consume(admin, id, 'Bacolod', true), /identity check/)
  service.consume(staff('Bacolod'), id, 'Bacolod', true, true)
  service.consume(staff('Bacolod'), id, 'Bacolod', true, true)
  assert.deepEqual([totals().fulfilled, totals().onHand, totals().reserved, totals().difference], [3, 0, 0, 0])
  assert.equal(order(id).handoff.kind, 'pickup')
  assert.equal(service.history(admin).filter(row => row.state === 'consumed').reduce((sum, row) => sum + row.quantity, 0), 3)
})

test('a selected Silay pickup reserves two donors across variants and waits for both accepted manifests', () => {
  const { service, place, order, manifest } = fixture()
  const id = place({ ...pickup, branch: 'Silay', lines: [card, { ...album, quantity: 4 }] })
  service.confirm(admin, id)
  const requests = service.transfers(admin)
  assert.deepEqual(requests.map(row => row.source).sort(), ['Bacolod', 'Talisay'])
  assert.ok(requests.every(row => row.destination === 'Silay'))
  for (const [index, transfer] of requests.entries()) {
    service.decideTransfer(admin, transfer.id, true, 'Approved to selected pickup')
    service.dispatchTransfer(staff(transfer.source), transfer.id, manifest(transfer))
    service.receiveTransfer(staff('Silay'), transfer.id, `receipt-${index}`, manifest(transfer).map(line => ({
      ...line, accepted: line.quantity, damaged: 0, rejected: 0, missing: 0,
    })), 'All delivered quantities accepted')
    assert.ok(service.conservation(admin).every(row => row.difference === 0))
    assert.equal(order(id).consolidation.ready, index === 1)
  }
  assert.equal(order(id).request.branch, 'Silay')
  assert.equal(order(id).consolidation.here, 7)
})

test('damaged and missing units are quarantined or under investigation with no automatic release', () => {
  const { service, place, dispatch, intake, totals, stock, transferFor } = fixture()
  const id = place()
  service.confirm(admin, id)
  const transfer = dispatch(id)
  service.requestCancellation(owner, id)
  assert.throws(() => service.approveCancellation(admin, id, 'Review while in transit'), /custody/)
  intake(transfer, { missing: 1 })
  assert.throws(() => service.approveCancellation(admin, id, 'Review after partial receipt'), /custody/)
  intake(transfer, { damaged: 1 })
  assert.equal(transferFor(id).state, 'exception')
  assert.deepEqual([totals().onHand, totals().reserved, totals().damaged, totals().missing, totals().difference], [1, 1, 1, 1, 0])
  assert.equal(stock('Bacolod').available, 0)
  assert.throws(() => service.proposePlan(admin, id, 'Talisay', 'Reroute'), /before preparation/)
  service.reviewException(admin, id, 'Inspect liability and replacement with Finance')
  assert.equal(service.list(admin)[0].state, 'confirmed')
})

test('pre-dispatch cancellation releases source and local holds before or after approval', () => {
  for (const approved of [false, true]) {
    const { service, place, transferFor, stock, totals } = fixture()
    const id = place()
    service.confirm(admin, id)
    if (approved) service.decideTransfer(admin, transferFor(id).id, true, 'Review')
    service.requestCancellation(owner, id)
    service.approveCancellation(admin, id, 'Cancelled before dispatch')
    assert.equal(transferFor(id).state, 'cancelled')
    assert.deepEqual([stock('Bacolod').available, stock('Talisay').available, totals().difference], [1, 2, 0])
  }
})

test('rejected transfers preserve allocations and require renewed planning and owner consent for pickup changes', () => {
  const { service, place, transferFor, order, stock } = fixture()
  const id = place()
  service.confirm(admin, id)
  service.decideTransfer(admin, transferFor(id).id, false, 'Fictional closure')
  assert.equal(stock('Talisay').confirmed, 2)
  assert.throws(() => service.proposePlan(admin, id, 'Bacolod', 'Replace rejected donor'), /Insufficient eligible replacement/)
  service.proposePlan(admin, id, 'Talisay', 'Change pickup after explicit authorization')
  assert.throws(() => service.applyPlan(admin, id), /Customer authorization/)
  assert.throws(() => service.consentToPickup(other, id, 'Talisay'), /unavailable/)
  assert.equal(order(id, owner).request.branch, 'Bacolod')
  service.consentToPickup(owner, id, 'Talisay')
  service.applyPlan(admin, id)
  assert.equal(order(id, owner).request.branch, 'Talisay')
  assert.equal(order(id).consolidation.planHistory.length, 2)
  assert.equal(transferFor(id).source, 'Bacolod')
  assert.equal(service.transfers(admin).find(row => row.source === 'Talisay').state, 'superseded')
  service.decideTransfer(admin, transferFor(id).id, true, 'Replacement approved')
  assert.throws(() => service.proposePlan(admin, id, 'Bacolod', 'Too late'), /before any approval/)
})

test('internal transfers leave the accepted customer quote unchanged and only customer dispatch records the handoff', () => {
  const { service, place, dispatch, intake, order, totals, versions, transferFor } = fixture()
  const id = place(delivery)
  const updated = structuredClone(initialVersion)
  updated.id = 2
  updated.zones.local.fee = 20_000
  versions([initialVersion, updated])
  assert.equal(service.review(delivery).quote.shipping, 20_000)
  assert.equal(order(id, owner).quote.shipping, 8_000)
  assert.equal(order(id, owner).quote.delivery.version, 1)
  assert.equal(order(id, owner).quote.total, 215_000)
  service.confirm(admin, id)
  const transfer = dispatch(id)
  intake(transfer, { accepted: transferFor(id).lines[0].quantity }, 'received-delivery', order(id).request.branch)
  assert.equal(totals().fulfilled, 0)
  service.prepare(admin, id, false)
  service.prepare(admin, id, true)
  service.consume(admin, id, order(id).request.branch)
  assert.equal(order(id).handoff.kind, 'delivery')
  assert.equal(totals().fulfilled, 3)
  assert.equal(order(id, owner).quote.total, 215_000)
  assert.ok(order(id, owner).notifications.some(row => row.message === 'Ready for delivery.'))
})
