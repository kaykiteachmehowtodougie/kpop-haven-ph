import assert from 'node:assert/strict'
import test from 'node:test'
import { createDeliveryExceptions } from '../src/features/delivery-exceptions/service.ts'
import { createReservationPreview } from '../src/features/reservations/service.ts'
import { paymentAdmin as admin, paymentCustomer as owner, paymentStaff as talisay } from '../src/features/payment-preview/service.ts'
import { initialVersion } from '../src/features/delivery/fixtures.ts'

const other = { role: 'customer', id: 'different-fixture-owner' }
const staff = { role: 'staff', branch: 'Bacolod' }
const id = 'EX-DEMO-1'
const evidence = 'DEMO-EVIDENCE-1'
const note = 'Fictional evidence and decision reviewed.'
const line = 'born-pink/holographic'

function setup(options = {}) {
  let count = 0
  let time = Date.parse('2026-12-17T02:00:00Z')
  const service = createDeliveryExceptions({ now: () => new Date(time), ...options })
  const act = (viewer, action, order = id) => service.act(viewer, order, { key: `action-${++count}`, ...action })
  const row = (order = id) => service.operations(admin).find(item => item.source.order === order)
  const failed = (order = id, actor = staff) => act(actor, { kind: 'attempt', reference: 'DEMO-TRY-' + ++count,
    reason: 'unavailable', explanation: '', courierReference: 'DEMO-COURIER-1', evidence, communication: 'Neutral failed attempt notice', next: 'Review redelivery' }, order)
  const assessment = (order = id) => act(admin, { kind: 'assess', value: 'Business', note, evidence }, order)
  const returning = (order = id) => {
    failed(order)
    act(admin, { kind: 'return', provider: 'express', tracking: 'DEMO-RETURN-1', note }, order)
    act(staff, { kind: 'return-dispatch', note, evidence }, order)
  }
  return { service, act, row, failed, assessment, returning, advance(hours) { time += hours * 3_600_000 } }
}

test('chronological, immutable attempt history rejects duplicate references and requires an explanation for Other', () => {
  const { service, act, row } = setup()
  const first = { kind: 'attempt', key: 'attempt-1', reference: 'DEMO-TRY-001', reason: 'other', explanation: '',
    evidence, courierReference: 'DEMO-COURIER-1', communication: 'Notice reviewed', next: 'Investigate' }
  assert.throws(() => service.act(staff, id, first), /explain Other/)
  const corrected = { ...first, explanation: 'An unexpected fictional event.' }
  service.act(staff, id, corrected)
  service.act(staff, id, corrected)
  assert.throws(() => service.act(staff, id, { ...corrected, next: 'Different retry' }), /different information/)
  assert.throws(() => act(staff, { kind: 'return-dispatch', note, evidence }), /status/)
  assert.equal(row().attempts.length, 1)
  assert.equal(row().attempts[0].classification, 'other')
  assert.equal(row().state, 'failed')
  assert.equal(row().assessment, undefined)
  assert.equal(row().deliveryAt, undefined)
})

test('branch restricted Staff can recommend but only Administrator can finalize and revise responsibility', () => {
  const { service, act, row, failed, assessment } = setup()
  failed()
  assert.throws(() => act(talisay, { kind: 'investigate', note }), /unavailable/)
  assert.throws(() => act(staff, { kind: 'assess', value: 'Customer', note, evidence }), /Administrator/)
  act(staff, { kind: 'recommend', value: 'Courier', note, evidence })
  assert.equal(row().assessment, undefined)
  assessment()
  act(admin, { kind: 'assess', value: 'Unavoidable circumstances', note, evidence: 'DEMO-REASSESS-1' })
  assert.equal(row().assessment.value, 'Unavoidable circumstances')
  assert.ok(row().events.some(item => item.action === 'Responsibility decision · Business'))
  assert.ok(service.operations(talisay).every(item => item.source.branch === 'Talisay'))
})

test('redelivery requires confirmed address, eligible service and approval, preserving shipping and chronology', () => {
  const { act, row, failed, assessment, advance } = setup()
  failed()
  const accepted = row().source.quote
  act(staff, { kind: 'investigate', note })
  const proposal = { kind: 'redelivery', provider: 'haven', tracking: 'DEMO-RED-1', cost: 6_000, note }
  assert.throws(() => act(staff, proposal), /Confirm customer address/)
  act(owner, { kind: 'address', destination: 'bacolod', recipient: 'Demo recipient' })
  act(staff, proposal)
  assert.throws(() => failed(), /approved redelivery/)
  assert.throws(() => act(staff, { kind: 'approve-redelivery', note, evidence }), /Administrator/)
  act(admin, { kind: 'approve-redelivery', note, evidence })
  assert.throws(() => act(staff, { kind: 'attempt', at: '2026-12-17T01:00:00Z', reference: 'DEMO-TIME-1', reason: 'delay',
    courierReference: 'DEMO-COURIER-1', evidence, explanation: '', communication: 'Notice', next: 'Review' }), /chronological/)
  assert.throws(() => act(staff, { kind: 'attempt', reference: row().attempts[0].reference, reason: 'delay',
    courierReference: 'DEMO-COURIER-1', evidence, explanation: '', communication: 'Notice', next: 'Review' }), /already recorded/)
  assessment()
  advance(1)
  failed()
  assert.equal(row().assessment, undefined)
  assert.ok(row().events.some(item => item.action === 'Responsibility decision · Business'))
  assessment()
  assert.equal(row().attempts[1].tracking, 'DEMO-RED-1')
  assert.equal(row().attempts[1].number, 2)
  assert.ok(row().attempts[1].at > row().attempts[0].at)
  assert.deepEqual(row().source.quote, accepted)
  assert.equal(row().codReceipt, undefined)
})

test('return transit, partial receipts and missing merchandise conserve units without exposing branch inventory', () => {
  const { act, row, returning } = setup()
  returning()
  assert.equal(row().custody[0].transit, 2)
  assert.equal(row().custody[0].restored, 0)
  assert.throws(() => act(talisay, { kind: 'receive', line, received: 1, missing: 0, note, evidence }), /unavailable/)
  const partial = { kind: 'receive', key: 'receipt-001', line, received: 1, missing: 0, note, evidence }
  act(staff, partial)
  act(staff, partial)
  assert.deepEqual([row().custody[0].transit, row().custody[0].awaiting, row().custody[0].difference], [1, 1, 0])
  assert.throws(() => act(staff, { ...partial, key: 'receipt-002', received: 2 }), /outstanding/)
  act(staff, { kind: 'receive', line, received: 0, missing: 1, note, evidence })
  assert.equal(row().state, 'received')
  assert.equal(row().returnShipment.receipts.length, 2)
  assert.equal(row().custody[0].missing, 1)
  assert.equal(row().custody[0].difference, 0)
})

test('inspection cannot exceed receipt quantities; accepted and quarantine remain separate through one approved restock', () => {
  const { act, row, returning } = setup()
  returning()
  act(staff, { kind: 'receive', line, received: 2, missing: 0, note, evidence })
  const inspection = { kind: 'inspect', line, accepted: 1, damaged: 1, rejected: 0, condition: 'One unopened and one damaged', note, evidence }
  assert.throws(() => act(staff, { ...inspection, accepted: 2 }), /physically received/)
  act(staff, inspection)
  assert.equal(row().state, 'resolution')
  assert.deepEqual([row().custody[0].held, row().custody[0].quarantine, row().custody[0].restored], [1, 1, 0])
  assert.throws(() => act(staff, { kind: 'restock', note, evidence }), /Administrator/)
  act(admin, { kind: 'restock', key: 'restock-01', note, evidence })
  act(admin, { kind: 'restock', key: 'restock-01', note, evidence })
  assert.throws(() => act(admin, { kind: 'restock', note, evidence }), /no accepted units/)
  assert.deepEqual([row().custody[0].held, row().custody[0].quarantine, row().custody[0].restored, row().custody[0].difference], [0, 1, 1, 0])
})

const confirm = { kind: 'delivered', recipient: 'Demo authorized recipient', authorized: true, method: 'Recipient acknowledgment',
  evidence, courierReference: 'DEMO-COURIER-1', cod: 0, receipt: '' }

test('successful delivery records authorized proof once and only exact recorded COD enters cash facts', () => {
  const { service, act, row } = setup()
  assert.throws(() => act(staff, { ...confirm, authorized: false }), /authorized/)
  assert.throws(() => act(staff, { ...confirm, cod: 1, receipt: 'DEMO-COD-1' }), /payable amount/)
  act(staff, confirm)
  assert.equal(row().attempts[0].recipient, confirm.recipient)
  assert.deepEqual(service.cashFacts(admin), [])
  assert.throws(() => act(staff, confirm), /open original shipment/)
  const collected = 'EX-DEMO-5'
  const command = { ...confirm, key: 'confirm-paid-cod', cod: row(collected).source.quote.total, receipt: 'DEMO-COD-5' }
  act(talisay, command, collected)
  act(talisay, command, collected)
  assert.equal(service.cashFacts(admin).length, 1)
  assert.equal(service.cashFacts(admin)[0].amount, 146_000)
  assert.throws(() => service.cashFacts(talisay), /Administrator/)
})

test('assessed shipping costs remain proposals; pending courier claims never enter the collection ledger', () => {
  const { service, act, row, failed } = setup()
  failed()
  act(admin, { kind: 'investigate', note })
  const values = { originalCourier: 8501, redelivery: 10023, returns: 6901, absorbed: 80, customer: 99, recovery: 320 }
  assert.throws(() => act(admin, { kind: 'costs', values, note, evidence }), /Record responsibility/)
  act(admin, { kind: 'assess', value: 'Customer', note, evidence })
  act(admin, { kind: 'costs', values, note, evidence })
  act(admin, { kind: 'costs', values: { ...values, absorbed: 81 }, note, evidence })
  act(staff, { kind: 'claim', amount: 6032, note, evidence })
  assert.throws(() => act(admin, { kind: 'claim-transition', status: 'Approved', note, evidence }), /invalid/)
  for (const status of ['Submitted', 'Under Review', 'Approved', 'Resolved']) act(admin, { kind: 'claim-transition', status, note, evidence })
  assert.equal(row().claim.amount, 6032)
  assert.equal(row().costHistory.length, 2)
  assert.equal(row().source.quote.shipping, 8000)
  assert.equal(row().source.wallet, 0)
  assert.deepEqual(service.cashFacts(admin), [])
})

test('refund and store credit need owner consent and Administrator review, with duplicate and mixed-tender protection', () => {
  const { service, act, row, failed, assessment } = setup()
  const review = (order, operator) => {
    failed(order, operator)
    act(operator, { kind: 'investigate', note }, order)
    assessment(order)
    act(admin, { kind: 'send-resolution', note }, order)
  }
  const request = { kind: 'financial-request', resolution: 'refund', amount: 10_001, consent: true }
  review(id, staff)
  assert.throws(() => act(owner, request), /recorded verified funds/)
  const paid = 'EX-DEMO-2'
  review(paid, staff)
  assert.throws(() => act(owner, { ...request, consent: false }, paid), /consent/)
  assert.throws(() => act(staff, request, paid), /owner/)
  act(owner, request, paid)
  assert.throws(() => act(owner, { ...request, resolution: 'store credit' }, paid), /consent/)
  assert.throws(() => act(staff, { kind: 'approve-financial', note, evidence }, paid), /Administrator/)
  act(admin, { kind: 'approve-financial', key: 'refund-review-1', note, evidence }, paid)
  act(admin, { kind: 'approve-financial', key: 'refund-review-1', note, evidence }, paid)
  assert.throws(() => act(admin, { kind: 'approve-financial', note, evidence }, paid), /unapproved/)
  assert.equal(row(paid).source.electronic, 146_000)
  assert.deepEqual(service.cashFacts(admin), [])
  for (const [order, operator, customer] of [['EX-DEMO-3', talisay, owner], ['EX-DEMO-4', { role: 'staff', branch: 'Silay' }, other]]) {
    review(order, operator)
    act(customer, { ...request, resolution: 'store credit' }, order)
    assert.throws(() => act(admin, { kind: 'approve-financial', note, evidence }, order), /Finance/)
  }
})

test('post-delivery merchandise concern preserves the request window and unboxing evidence gate', () => {
  const { act, row, advance } = setup()
  act(staff, confirm)
  act(owner, { kind: 'defect', reason: 'damage', evidence: 'DEMO-VIDEO-123', note })
  assert.throws(() => act(admin, { kind: 'return', provider: 'express', tracking: 'DEMO-RTS-1', note }), /review the eligible/i)
  act(admin, { kind: 'review-defect', note, evidence })
  act(admin, { kind: 'return', provider: 'express', tracking: 'DEMO-RTS-1', note })
  assert.equal(row().state, 'requested')
  assert.equal(row().returnShipment.branch, 'Bacolod')
  act(staff, confirm, 'EX-DEMO-2')
  advance(72)
  assert.throws(() => act(owner, { kind: 'defect', reason: 'incorrect', evidence: 'DEMO-VIDEO-456', note }, 'EX-DEMO-2'), /window has passed/)
})

test('customer projections omit internal assessments and deduplicate linked support tickets and replayed notifications', async () => {
  const calls = []
  const { service, failed, assessment } = setup({ submitTicket: async (viewer, draft) => { calls.push({ viewer, draft }); return { id: 'DEMO-100' } } })
  failed()
  assessment()
  assert.equal(service.tracking(other).some(item => item.order === id), false)
  const own = service.tracking(owner).find(item => item.order === id)
  assert.equal(own.updates.length, 1)
  assert.doesNotMatch(JSON.stringify(own), /DEMO-EVIDENCE|Responsibility|courierReference/)
  await assert.rejects(service.openSupport(other, id, 'Failed delivery', 'A fictional duplicate support concern.'), /unavailable/)
  const ids = await Promise.all([service.openSupport(owner, id, 'Failed delivery', 'A fictional parcel has not arrived yet.'),
    service.openSupport(owner, id, 'Failed delivery', 'A fictional parcel has not arrived yet.')])
  assert.deepEqual(ids, ['DEMO-100', 'DEMO-100'])
  assert.equal(calls.length, 1)
  assert.equal(calls[0].draft.queue, 'Bacolod')
  assert.match(calls[0].draft.subject, /EX-DEMO-1/)
})

test('an actual C10 fictional handoff links accepted restock to its original branch without erasing fulfillment', () => {
  const reservations = createReservationPreview({ now: () => new Date('2026-12-17T01:00:00Z'), versions: () => [initialVersion] })
  const request = { branch: 'Bacolod', lines: [{ productId: 'born-pink', variantId: 'holographic', quantity: 1 }],
    voucher: '', credit: 0, method: 'cod', fulfillment: { kind: 'delivery', city: 'Bacolod', province: 'Negros Occidental', postal: '6100', courierId: 'haven' } }
  const order = reservations.place(owner, 'reserve-0001', request, reservations.review(request).key)
  reservations.confirm(admin, order)
  reservations.consume(admin, order, 'Bacolod')
  const { act, failed, row } = setup({ seeds: [], sources: () => reservations.deliveryHandoffs(admin),
    versions: () => [initialVersion], restock: (viewer, source, reference, lines) => reservations.restoreDelivery(viewer, source.order, reference, lines) })
  failed(order)
  act(admin, { kind: 'return', provider: 'haven', tracking: 'DEMO-RET-RES', note }, order)
  act(staff, { kind: 'return-dispatch', note, evidence }, order)
  act(staff, { kind: 'receive', line, received: 1, missing: 0, note, evidence }, order)
  assert.equal(reservations.stock(admin, 'Bacolod').find(item => item.variantId === 'holographic').available, 0)
  act(staff, { kind: 'inspect', line, accepted: 1, damaged: 0, rejected: 0, condition: 'Sealed', note, evidence }, order)
  act(admin, { kind: 'restock', note, evidence }, order)
  assert.equal(reservations.stock(admin, 'Bacolod').find(item => item.variantId === 'holographic').available, 1)
  assert.equal(reservations.list(admin)[0].state, 'consumed')
  assert.deepEqual(reservations.history(admin).filter(item => item.order === order).map(item => item.state), ['temporary', 'confirmed', 'consumed', 'return restocked'])
  assert.equal(row(order).custody[0].difference, 0)
  assert.ok(reservations.conservation(admin).every(item => item.difference === 0))
})
