import assert from 'node:assert/strict'
import test from 'node:test'
import { applyPreorder } from '../src/features/preorders/commands.ts'
import { claimed, emptyPreorders, ownReservations, paymentState, previewCustomers, scopeStatus, statusOf, verifiedTotal, versionOf } from '../src/features/preorders/model.ts'
import { batchView, lotsFor } from '../src/features/preorders/procurement.ts'
import { customerAlerts, shipmentAlerts, summary } from '../src/features/preorders/views.ts'

const clock = hour => `2026-12-18T${String(hour).padStart(2, '0')}:00:00.000Z`
const now = clock(3)
const admin = { role: 'admin', id: 'admin', name: 'Admin fixture', active: true, verified: true, branch: null }
const staff = { ...admin, role: 'staff', id: 'staff', branch: 'Bacolod' }
const manager = { ...admin, role: 'manager', id: 'manager', branch: 'Silay' }
const customer = { ...previewCustomers[0], role: 'customer', active: true, verified: true }
const other = { ...customer, ...previewCustomers[1] }
const product = { id: 'album', name: 'Fictional album', artist: 'Fictional group', image: '/fixture.jpg', variants: [{ id: 'blue', label: 'Blue' }, { id: 'disabled', label: 'Disabled', available: false }] }
const order = { id: 'order', reference: 'DEMO-PO', supplier: { name: 'Fictional supplier', id: 'supplier' }, destination: 'Bacolod', status: 'Approved',
  versions: [{ id: 'version', lines: [{ id: 'line', units: 4n, quote: { id: 'quote', reference: 'DEMO-QUOTE', productId: 'album', variantId: 'blue' } }] }],
  events: [{ action: 'approve', versionId: 'version' }] }
const allocation = { id: 'manifest', orderId: 'order', versionId: 'version', lineId: 'line', quoteId: 'quote', productId: 'album', variantId: 'blue', units: 3n }
const shipment = { id: 'shipment', reference: 'DEMO-SHIP', supplierId: 'supplier', branch: 'Bacolod', cancelled: false, manifest: [allocation], stage: 'Ready for Receiving',
  changes: [{ id: 'registered' }], tracking: [{ id: 'dispatch', status: 'Dispatched', occurredAt: clock(1) }, { id: 'delay', status: 'Delayed', occurredAt: clock(2) }],
  estimates: [{ id: 'registered', day: '2026-12-17' }, { id: 'revision', day: '2026-12-20' }], customs: [], exceptions: [] }
const receipt = { id: 'receipt', reference: 'DEMO-RECEIPT', shipmentId: 'shipment', supplierId: 'supplier', branch: 'Bacolod', cancelled: false, cases: [],
  versions: [{ counts: [{ allocation, physical: 2n, damaged: 1n, incorrect: 0n, missing: 1n }] }],
  inspections: [{ id: 'inspection', at: now, lineId: 'manifest', units: 1n, outcome: 'Accepted' }],
  postings: [{ id: 'posted-lot', units: 1n, lineId: 'manifest', events: [{ status: 'Approved' }, { status: 'Posted', movement: 'DEMO-POST' }] }] }
const base = { reference: 'BTS-LOCAL', name: 'Edition preview', productId: 'album', variantId: 'blue', description: 'Fictional campaign', notes: 'Internal fixture note',
  price: '120.01', cap: '3', perCustomer: '2', opens: clock(2), closes: clock(7), initialDeadline: clock(8), balanceDeadline: clock(12),
  supplierDay: '', fulfillFrom: '2026-12-20', fulfillThrough: '2026-12-24', arrangement: 'Down payment', down: '100.00', policy: 'Fictional terms reference',
  supplementary: true, branches: ['Bacolod', 'Silay'], modes: ['Pickup', 'Delivery'] }
const context = { at: now, catalog: [product], orders: [order], shipments: [shipment], receipts: [receipt] }
function fixture(changes = {}, publish = 'Open') {
  let state = emptyPreorders
  let seq = 0
  function attempt(command, actor = admin, override = {}) {
    return applyPreorder(state, command, { ...context, actor, key: 'fixture-' + ++seq, expected: state.events.length, ...override })
  }
  function save(command, actor, override) {
    const result = attempt(command, actor, override)
    assert.ok(result.state, result.error)
    state = result.state
    return result.id
  }
  const campaignId = save({ type: 'campaign', input: { ...base, ...changes }, reason: 'Fictional test configuration' })
  if (publish) save({ type: 'publish', id: campaignId, status: publish, reason: 'Fictional status' })
  const campaign = () => state.campaigns.find(item => item.id === campaignId)
  const reserveCommand = (extra = {}) => ({ type: 'reserve', id: campaignId, versionId: versionOf(campaign()).id, units: '1', branch: 'Bacolod', mode: 'Pickup',
    recipient: 'Fictional recipient', arrangementRef: 'DEMO-ARR', ...extra })
  const reserve = (who = customer, extra = {}) => save(reserveCommand(extra), who)
  const proof = (id, amount, ref, who = customer, override = {}) => {
    save({ type: 'proof', id, method: 'gcash', reference: ref, amount, document: 'DEMO-EVIDENCE' }, who, override)
    return row(id).evidence.at(-1).id
  }
  const review = (id, evidenceId, approve = true, override = {}) => save({ type: 'verify', id, evidenceId, approve, reason: 'Fictional decision' }, admin, override)
  const pay = (id, amount, ref, who = customer) => review(id, proof(id, amount, ref, who))
  const row = id => state.reservations.find(item => item.id === id)
  const linkCommand = { type: 'batch', id: campaignId, orderId: 'order', versionId: 'version', lineId: 'line', units: '3' }
  return { attempt, save, campaign, campaignId, reserve, reserveCommand, row, proof, pay, review, linkCommand, get state() { return state } }
}

test('versioned benefits and official release remain distinct from operational estimates', () => {
  const dates = { official: '2026-12-19', dispatch: '2026-12-21', international: '2026-12-22', customs: '2026-12-23', branch: '2026-12-24' }
  const benefit = { kind: 'Exclusive photocards', status: 'Available', name: 'Fictional card', description: 'One illustrated card', eligibility: 'Eligible early reservations', quantity: '2', order: 1, from: clock(2), through: clock(7) }
  const f = fixture({ dates, benefits: [benefit] })
  const id = f.reserve()
  const revision = { type: 'campaign', id: f.campaignId, input: { ...base, dates: { ...dates, official: '' }, benefits: [{ ...benefit, status: 'Unavailable', quantity: '' }] }, reason: 'Documented update' }
  assert.match(f.attempt(revision, staff).error, /Administrator/)
  f.save(revision)
  assert.equal(versionOf(f.campaign()).terms.dates.official, '')
  assert.equal(f.row(id).terms.dates.official, dates.official)
  assert.equal(f.row(id).terms.benefits[0].status, 'Available')
  assert.equal(versionOf(f.campaign()).terms.benefits[0].status, 'Unavailable')
  assert.equal(versionOf(f.campaign()).terms.fulfillFrom, base.fulfillFrom)
  for (const input of [
    { dates: { official: '2026-02-30' }, benefits: [benefit] },
    { benefits: [{ ...benefit, quantity: '' }] },
    { benefits: [{ ...benefit, quantity: '4' }] },
    { benefits: [{ ...benefit, from: clock(1) }] },
    { benefits: [benefit, benefit] },
  ]) assert.match(f.attempt({ ...revision, input: { ...base, ...input } }).error, /benefit/)
})

test('campaign scheduling observes Manila windows and closure is terminal', () => {
  const f = fixture({ opens: clock(4) }, 'Scheduled')
  assert.equal(scopeStatus(f.campaign(), now), 'Scheduled')
  assert.match(f.attempt(f.reserveCommand(), customer).error, /open/)
  assert.equal(scopeStatus(f.campaign(), clock(4)), 'Open')
  f.save(f.reserveCommand(), customer, { at: clock(4) })
  assert.equal(scopeStatus(f.campaign(), clock(7)), 'Closed')
  assert.match(f.attempt(f.reserveCommand(), customer, { at: clock(7) }).error, /open/)
  f.save({ type: 'publish', id: f.campaignId, status: 'Closed', reason: 'Manual closure' })
  assert.match(f.attempt({ type: 'publish', id: f.campaignId, status: 'Open', reason: 'Reopen' }).error, /cannot/)
})

test('caps demand, verifies owner, rejects stale submissions and preserves accepted terms', () => {
  const f = fixture()
  const first = f.save(f.reserveCommand({ units: '2' }), customer, { key: 'reservation-replay' })
  assert.match(f.attempt(f.reserveCommand(), customer, { key: 'reservation-replay' }).error, /already recorded/)
  assert.match(f.attempt(f.reserveCommand(), customer).error, /quantity/)
  assert.match(f.attempt(f.reserveCommand({ units: '2' }), other).error, /quantity/)
  assert.match(f.attempt(f.reserveCommand(), { ...other, verified: false }).error, /verified/)
  assert.match(f.attempt(f.reserveCommand(), other, { catalog: [{ ...product, archived: true }] }).error, /eligible/)
  f.save({ type: 'campaign', id: f.campaignId, input: { ...base, price: '130.00' }, reason: 'New fictional price' })
  const second = f.reserve(other)
  assert.equal(f.row(first).total, 24002n)
  assert.equal(f.row(second).total, 13000n)
  assert.deepEqual(ownReservations(f.state, other).map(item => item.id), [second])
  assert.deepEqual(ownReservations(f.state, undefined), [])
  assert.equal(f.state.reservations.reduce((sum, row) => sum + row.units, 0n), 3n)
})

test('rejects inactive variants, missing policy, invalid configured installments and unauthorized campaigns', () => {
  const f = fixture()
  for (const [patch, error] of [[{ variantId: 'disabled' }, /eligible/], [{ policy: '' }, /policy/], [{ down: base.price }, /down payment/]]) {
    assert.match(f.attempt({ type: 'campaign', input: { ...base, reference: 'UNIQUE-02', ...patch }, reason: 'Check' }).error, error)
  }
  assert.match(f.attempt({ type: 'campaign', input: base, reason: 'Check' }, manager).error, /Administrator/)
})

test('orders configured down payment, supplementary rejection, exact remainder and full arrangements', () => {
  const f = fixture()
  const id = f.reserve()
  const rejected = f.proof(id, '40', 'DEMO-REJECT')
  assert.equal(verifiedTotal(f.row(id)), 0n)
  f.review(id, rejected, false)
  assert.deepEqual([verifiedTotal(f.row(id)), f.row(id).evidence[0].state], [0n, 'Rejected'])
  f.pay(id, '40.00', 'DEMO-SUB1')
  f.pay(id, '60.00', 'DEMO-SUB2')
  assert.equal(paymentState(f.row(id), now), 'Down payment verified')
  assert.equal(f.row(id).total - verifiedTotal(f.row(id)), 2001n)
  f.pay(id, '20.01', 'DEMO-FINAL')
  assert.equal(verifiedTotal(f.row(id)), 12001n)
  assert.equal(paymentState(f.row(id), now), 'Fully verified')
  const full = fixture({ arrangement: 'Full payment', supplementary: false })
  const fullId = full.reserve()
  assert.match(full.attempt({ type: 'proof', id: fullId, method: 'gcash', reference: 'DEMO-LOW', amount: '1', document: 'Fictional' }, customer).error, /required installment/)
  full.pay(fullId, '120.01', 'DEMO-FULL')
  assert.equal(full.row(fullId).total, verifiedTotal(full.row(fullId)))
})

test('payment evidence is owner-scoped and globally unique within the preorder ledger with Admin-only verification', () => {
  const f = fixture()
  const a = f.reserve()
  const b = f.reserve(other)
  const command = { type: 'proof', id: a, method: 'gcash', reference: 'DUPL-777', amount: '100.00', document: 'Fictional' }
  assert.match(f.attempt(command, other).error, /eligible/)
  const evidence = f.proof(a, '100.00', 'DUPL-777')
  assert.match(f.attempt({ ...command, id: b, reference: 'dupl 777' }, other).error, /duplicate/)
  assert.match(f.attempt({ type: 'verify', id: a, evidenceId: evidence, approve: true, reason: 'Denied' }, staff).error, /Administrator/)
  f.review(a, evidence)
  assert.match(f.attempt({ type: 'verify', id: a, evidenceId: evidence, approve: true, reason: 'Duplicate' }).error, /pending/)
})

test('deadlines never auto-cancel pending review, and only explicit Administrator extensions reopen submission', () => {
  const f = fixture()
  const id = f.reserve()
  const proof = f.proof(id, '100.00', 'ON-TIME-1', customer, { at: clock(7) })
  assert.equal(paymentState(f.row(id), clock(9)), 'Under review')
  assert.equal(statusOf(f.row(id)), 'Reserved')
  f.review(id, proof, true, { at: clock(9) })
  assert.equal(paymentState(f.row(id), clock(12)), 'Deadline passed · review')
  const extension = { type: 'extend', id, until: clock(17), reason: 'Fictional approved delay' }
  assert.match(f.attempt(extension, manager, { at: clock(13) }).error, /Administrator/)
  f.save(extension, admin, { at: clock(13) })
  f.review(id, f.proof(id, '20.01', 'MORE-777', customer, { at: clock(14) }), true, { at: clock(18) })
  assert.equal(verifiedTotal(f.row(id)), 12001n)
})

test('links multiple approved versions safely and projects pending receipt balances without double counting manifests', () => {
  const f = fixture()
  assert.match(f.attempt({ ...f.linkCommand, versionId: 'wrong' }).error, /approved/)
  const batchId = f.save(f.linkCommand)
  const projected = batchView(f.state.batches[0], f.campaign(), context)
  assert.equal(projected.batch.id, batchId)
  assert.deepEqual(projected.movements.map(item => [item.dispatched, item.physical, item.accepted, item.damaged, item.missing, item.posted]),
    [[3n, 2n, 1n, 1n, 1n, 1n]])
  assert.deepEqual([projected.movements[0].arrival.original, projected.movements[0].arrival.latest, projected.movements[0].arrival.arrived], ['2026-12-17', '2026-12-20', ''])
  const second = f.save({ type: 'campaign', input: { ...base, reference: 'SECOND-CAMP' }, reason: 'Different campaign' })
  assert.match(f.attempt({ ...f.linkCommand, id: second, units: '2' }).error, /capacity/)
  f.save({ ...f.linkCommand, id: second, units: '1' })
  const totals = summary([], f.state.campaigns, f.state, context)
  assert.deepEqual([totals.coverage, totals.incoming, totals.physical, totals.posted], [4n, 1n, 2n, 1n])
})

test('only posted accepted stock can be claimed once and handed off by assigned operators', () => {
  const f = fixture({ arrangement: 'Full payment' })
  const id = f.reserve()
  const second = f.reserve(other)
  const batchId = f.save(f.linkCommand)
  const claim = { type: 'claim', id, batchId, lotId: 'posted-lot', units: '1' }
  assert.match(f.attempt(claim, staff).error, /paid demand/)
  f.pay(id, base.price, 'PAY-TEST-1')
  f.pay(second, base.price, 'PAY-TEST-2', other)
  const unposted = { ...receipt, postings: [{ ...receipt.postings[0], events: [{ status: 'Approved' }] }] }
  assert.match(f.attempt(claim, staff, { receipts: [unposted] }).error, /posted/)
  assert.match(f.attempt(claim, manager).error, /assigned branch/)
  f.save(claim, staff)
  assert.equal(claimed(f.row(id)), 1n)
  assert.deepEqual(lotsFor(f.state, f.campaign(), context, 'Bacolod'), [])
  assert.match(f.attempt({ ...claim, id: second }, staff).error, /unused/)
  const ready = { type: 'fulfill', id, status: 'Ready', reference: 'READY-DEMO', verifiedRecipient: false }
  f.save(ready, staff)
  const done = { ...ready, status: 'Completed', reference: 'PICKUP-DEMO' }
  assert.match(f.attempt(done, staff).error, /recipient/)
  f.save({ ...done, verifiedRecipient: true }, staff)
  assert.equal(statusOf(f.row(id)), 'Completed')
  assert.match(f.attempt({ ...done, verifiedRecipient: true }, staff).error, /finalized/)
  assert.equal(claimed(f.row(id)), 1n)
})

test('delivery must dispatch before verified handoff and inventory references cannot be rewritten', () => {
  const f = fixture({ arrangement: 'Full payment' })
  const id = f.reserve(customer, { mode: 'Delivery' })
  f.pay(id, base.price, 'DELIVERY-PAY')
  const batchId = f.save(f.linkCommand)
  f.save({ type: 'claim', id, batchId, lotId: 'posted-lot', units: '1' }, staff)
  f.save({ type: 'fulfill', id, status: 'Ready', reference: 'DEMO-READY', verifiedRecipient: false }, staff)
  const complete = { type: 'fulfill', id, status: 'Completed', reference: 'DEMO-DELIVERY', verifiedRecipient: true }
  assert.match(f.attempt(complete, staff).error, /Fulfillment/)
  f.save({ ...complete, status: 'Dispatched', reference: 'DEMO-DISPATCH', verifiedRecipient: false }, staff)
  f.save(complete, staff)
  assert.deepEqual(f.row(id).progress.map(item => item.status), ['Ready', 'Dispatched', 'Completed'])
  assert.equal(f.row(id).claims[0].movement, 'DEMO-POST')
})

test('cancellation needs explicit review and retains verified money without posting a refund or credit', () => {
  const f = fixture()
  const canceled = f.reserve()
  const paid = f.reserve(other)
  const request = { type: 'review', id: canceled, category: 'Supplier non-fulfillment', detail: 'Fictional supporting reference' }
  f.save(request, customer)
  const resolve = (id, outcome) => ({ type: 'resolve', id, reviewId: f.row(id).reviews[0].id, outcome, reason: 'Explicit fictional review' })
  assert.match(f.attempt(resolve(canceled, 'Cancelled without disbursement'), staff).error, /Administrator/)
  f.save(resolve(canceled, 'Cancelled without disbursement'))
  assert.equal(statusOf(f.row(canceled)), 'Cancelled')
  f.pay(paid, '100', 'DEMO-MONEY', other)
  f.save({ ...request, id: paid }, other)
  assert.match(f.attempt(resolve(paid, 'Cancelled without disbursement')).error, /Finance/)
  f.save(resolve(paid, 'Referred to Finance'))
  assert.equal(verifiedTotal(f.row(paid)), 10000n)
  assert.equal(statusOf(f.row(paid)), 'Reserved')
})

test('a manually cancelled campaign preserves and permits Administrator review of pending timely evidence', () => {
  const f = fixture()
  const id = f.reserve()
  const proof = f.proof(id, '100', 'BEFORE-CANCEL')
  f.save({ type: 'publish', id: f.campaignId, status: 'Cancelled', reason: 'Supplier unavailable in fictional case' })
  assert.equal(paymentState(f.row(id), now), 'Under review')
  assert.equal(verifiedTotal(f.row(id)), 0n)
  f.review(id, proof)
  assert.equal(verifiedTotal(f.row(id)), 10000n)
  assert.equal(statusOf(f.row(id)), 'Reserved')
  assert.match(f.attempt(f.reserveCommand(), other).error, /open/)
})

test('deduplicates customer notifications and scopes payment totals, backlog and shipment alerts', () => {
  const f = fixture()
  const id = f.reserve()
  f.save(f.linkCommand)
  f.pay(id, '100', 'FIRST-PAY-1')
  const alerts = customerAlerts(f.state, customer, context)
  assert.equal(alerts.length, new Set(alerts.map(item => item.id)).size)
  assert.ok(alerts.some(item => item.kind.includes('Remaining balance reminder')))
  assert.ok(alerts.some(item => item.kind === 'Payment verified'))
  assert.ok(shipmentAlerts(f.state, f.campaign(), context).some(item => item.kind === 'Supplier shipment delay reported'))
  assert.deepEqual(customerAlerts(f.state, other, context), [])
  const values = summary(f.state.reservations, f.state.campaigns, f.state, context)
  assert.deepEqual([values.reserved, values.verified, values.outstanding, values.pending, values.coverage, values.ready], [1n, 10000n, 2001n, 0, 3n, 0n])
})
