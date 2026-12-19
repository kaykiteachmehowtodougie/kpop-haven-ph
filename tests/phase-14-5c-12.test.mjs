import assert from 'node:assert/strict'
import test from 'node:test'
import { createReservationPreview } from '../src/features/reservations/service.ts'
import { createDeliveryExceptions } from '../src/features/delivery-exceptions/service.ts'
import { createSupportPreview, previewAdmin, previewCustomer } from '../src/features/support/preview-service.ts'
import { defaultAnalyticsFilters } from '../src/features/support/analytics.ts'
import { reportCells, supportPdf, supportXlsx } from '../src/features/support/report-exports.ts'
import { createPaymentPreview, paymentAdmin as admin, paymentCustomer as owner } from '../src/features/payment-preview/service.ts'
import { createWalletPreview } from '../src/features/wallet-preview/service.ts'
import { createReconciliation } from '../src/features/reconciliation/service.ts'
import { emptyFilters, filteredSlices, totals } from '../src/features/reconciliation/model.ts'
import { reconciliationExport, reconciliationReport } from '../src/features/reconciliation/reports.ts'
import { createDeliveryPreview, deliveryReviewKey } from '../src/features/delivery/service.ts'
import { quoteDelivery } from '../src/features/delivery/pricing.ts'
import { initialVersion } from '../src/features/delivery/fixtures.ts'

const staff = branch => ({ role: 'staff', branch })
const other = { role: 'customer', id: 'different-fixture-owner' }
const card = { productId: 'born-pink', variantId: 'holographic', quantity: 1 }
const bacolod = { kind: 'delivery', city: 'Bacolod', province: 'Negros Occidental', postal: '6100', courierId: 'express' }
const pickup = { branch: 'Bacolod', lines: [card], voucher: '', credit: 0, method: 'gcash', fulfillment: { kind: 'pickup' } }
const home = { ...pickup, fulfillment: bacolod }
const note = 'Fictional verification decision'
const evidence = 'DEMO-INTEGRATED-EVIDENCE'
const file = () => new File(['%PDF-1.4\nFictional local evidence\n%%EOF'], 'fixture.pdf', { type: 'application/pdf' })

function fixture() {
  let time = Date.parse('2026-12-17T02:00:00Z')
  let serial = 0
  const now = () => new Date(time)
  const versions = () => [initialVersion]
  const reservations = createReservationPreview({ now, versions })
  const support = createSupportPreview([], now, async () => {})
  const exceptions = createDeliveryExceptions({ now, seeds: [], sources: () => reservations.deliveryHandoffs(admin),
    restock: (viewer, source, reference, lines) => reservations.restoreDelivery(viewer, source.order, reference, lines),
    submitTicket: support.submit, versions })
  const order = id => reservations.list(admin).find(row => row.id === id)
  const delivery = id => exceptions.operations(admin).find(row => row.source.order === id)
  const stock = () => reservations.stock(admin).filter(row => row.productId === card.productId && row.variantId === card.variantId)
    .sort((a, b) => a.branch.localeCompare(b.branch)).map(row => [row.branch, row.onHand, row.temporary, row.confirmed, row.available])
  const countStates = () => reservations.history(admin).map(row => `${row.branch}:${row.state}`)
  const place = (request, key = `case-place-${++serial}`) => reservations.place(owner, key, request, reservations.review(request).key)

  async function submit(id, amount, unique = `DEMO-RECEIPT-${++serial}`) {
    await reservations.submit(owner, id, {
      method: order(id).request.method, reference: unique, sender: 'Fictional owner', amount: (amount / 100).toFixed(2),
      transferredAt: new Date(time + 8 * 3_600_000).toISOString().slice(0, 16), remarks: '', file: file(),
    })
  }
  function verify(id, viewer = admin) {
    const pending = order(id).pendingProof
    return reservations.decide(viewer, id, pending.id, { kind: 'receipt', confirmed: true, confirmedAmount: (pending.amount / 100).toFixed(2), reviewedRisk: false })
  }
  function deliver(viewer, id, command) {
    exceptions.act(viewer, id, { key: `delivery-action-${++serial}`, ...command })
  }
  function failed(id) {
    deliver(staff(order(id).request.branch), id, { kind: 'attempt', reference: `DEMO-ATTEMPT-${++serial}`, reason: 'unavailable', explanation: '',
      courierReference: 'DEMO-COURIER-SAMPLE', evidence, communication: 'Fictional delivery notice', next: 'Review available actions' })
  }
  function dispatched(request = { ...home, method: 'cod' }) {
    const id = place(request)
    reservations.confirm(admin, id)
    reservations.consume(staff(order(id).request.branch), id, order(id).request.branch)
    return id
  }
  function transferPickup() {
    const id = place({ ...pickup, method: 'cash_pickup', consolidate: true, lines: [{ ...card, quantity: 3 }] })
    assert.equal(reservations.transfers(admin).length, 0)
    reservations.confirm(admin, id)
    reservations.confirm(admin, id)
    const [transfer] = reservations.transfers(admin)
    assert.deepEqual([transfer.order, transfer.source, transfer.destination], [id, 'Talisay', 'Bacolod'])
    assert.equal(reservations.transfers(admin).length, 1)
    assert.throws(() => reservations.decideTransfer(staff('Talisay'), transfer.id, true, note), /Administrator/)
    reservations.decideTransfer(admin, transfer.id, true, note)
    assert.throws(() => reservations.dispatchTransfer(staff('Silay'), transfer.id, transfer.lines), /unavailable/)
    reservations.dispatchTransfer(staff('Talisay'), transfer.id, transfer.lines, 'DEMO-TRANSFER-PROOF')
    return { id, transfer: transfer.id }
  }
  function snapshot(id) {
    const row = id && order(id)
    const record = id && delivery(id)
    const balance = reservations.walletBalance(owner)
    assert.equal(balance.total, balance.available + balance.reserved)
    for (const variant of reservations.conservation(admin)) assert.equal(variant.difference, 0)
    for (const item of reservations.stock(admin)) {
      assert.equal(item.available, item.onHand - item.temporary - item.confirmed)
      assert.ok(item.available >= 0)
    }
    if (record) for (const line of record.custody) assert.equal(line.difference, 0)
    if (row) assert.equal(row.quote.total, row.quote.subtotal - row.quote.discount + row.quote.shipping)
    return { stock: stock(), wallet: [balance.total, balance.reserved, balance.available],
      order: row && { state: row.state, total: row.quote.total, externalDue: row.quote.externalDue,
        verified: row.payment?.verified ?? 0, excess: row.payment?.excess ?? 0, paymentOutstanding: row.payment?.outstanding ?? null },
      codCollected: exceptions.cashFacts(admin).reduce((sum, item) => sum + item.amount, 0),
      custody: record?.custody.map(line => [line.outbound, line.transit, line.awaiting, line.held, line.restored, line.quarantine, line.missing]),
      audit: countStates() }
  }
  return { now, advance: hours => { time += hours * 3_600_000 }, reservations, exceptions, support, order, delivery, place, submit,
    verify, deliver, failed, dispatched, transferPickup, snapshot }
}

const receipt = { kind: 'delivered', recipient: 'Fictional authorized recipient', authorized: true, method: 'Recipient confirmation',
  evidence, courierReference: 'DEMO-COURIER-DELIVERED', cod: 0, receipt: '' }
const investigation = { kind: 'investigate', note }

function scenario(letter, title, run) {
  test(`${letter} · ${title}`, async context => {
    const world = fixture()
    const initial = world.snapshot()
    const id = await run(world, context)
    context.diagnostic(JSON.stringify({ scenario: letter, initial, final: world.snapshot(id) }))
  })
}

scenario('A', 'verified GCash payment reaches the original home delivery handoff once', async world => {
  const id = world.place(home)
  await world.submit(id, 77_000)
  assert.equal(world.order(id).payment.verified, 0)
  await assert.rejects(world.verify(id, staff('Bacolod')), /Administrator/)
  await world.verify(id)
  world.reservations.confirm(admin, id)
  assert.equal(world.snapshot(id).stock[0][1], 1)
  world.reservations.consume(staff('Bacolod'), id, 'Bacolod')
  world.deliver(staff('Bacolod'), id, receipt)
  assert.equal(world.delivery(id).source.electronic, 77_000)
  assert.equal(world.delivery(id).source.quote.shipping, 8000)
  assert.equal(world.delivery(id).attempts[0].outcome, 'delivered')
  assert.equal(world.snapshot(id).stock[0][1], 0)
  return id
})

scenario('B', 'Cash on Pickup requires branch handoff, reference verification and cash attestation', world => {
  const id = world.place({ ...pickup, method: 'cash_pickup', consolidate: true })
  world.reservations.confirm(admin, id)
  world.reservations.prepare(staff('Bacolod'), id, false)
  world.reservations.prepare(staff('Bacolod'), id, true)
  assert.throws(() => world.reservations.consume(staff('Bacolod'), id, 'Bacolod', true), /identity check/)
  assert.throws(() => world.reservations.consume(staff('Bacolod'), id, 'Bacolod', false, true), /cash collection/)
  world.reservations.consume(staff('Bacolod'), id, 'Bacolod', true, true)
  assert.equal(world.order(id).handoff.kind, 'pickup')
  assert.equal(world.order(id).quote.shipping, 0)
  assert.equal(world.delivery(id), undefined)
  return id
})

scenario('C', 'Maya underpayment, approved extension and supplementary settlement retain the same hold', async world => {
  const id = world.place({ ...pickup, method: 'maya' })
  await world.submit(id, 30_001)
  await world.verify(id)
  assert.equal(world.order(id).payment.outstanding, 38_999)
  await world.reservations.discrepancy(admin, id, { kind: 'extend', deadline: '2026-12-19T10:00', reason: note })
  world.advance(25)
  assert.equal(world.reservations.expire(admin), 0)
  await world.submit(id, 38_999)
  world.advance(24)
  assert.equal(world.reservations.expire(admin), 0)
  await world.verify(id)
  world.reservations.confirm(admin, id)
  world.reservations.consume(admin, id, 'Bacolod')
  assert.equal(world.order(id).payment.verified, 69_000)
  return id
})

scenario('D', 'authorized overpayment converts one 1001 centavo excess into the linked fictional wallet', async world => {
  const id = world.place(pickup)
  await world.submit(id, 70_001)
  await world.verify(id)
  assert.throws(() => world.reservations.confirm(admin, id), /discrepancy/)
  await world.reservations.discrepancy(owner, id, { kind: 'request', preference: 'credit' })
  await assert.rejects(world.reservations.discrepancy(staff('Bacolod'), id, { kind: 'approve' }), /Administrator/)
  await world.reservations.discrepancy(admin, id, { kind: 'approve' })
  const close = { kind: 'complete', refundReference: '', originalMethodConfirmed: false }
  await world.reservations.discrepancy(admin, id, close)
  await assert.rejects(world.reservations.discrepancy(admin, id, close), /approved/)
  assert.deepEqual(world.snapshot(id).wallet, [151001, 0, 151001])
  world.reservations.confirm(admin, id)
  assert.equal(world.order(id).payment.applied, 69_000)
  return id
})

scenario('E', 'voucher and shipping precede wallet tender and exact bank-transfer remainder', async world => {
  const id = world.place({ ...home, voucher: 'HAVEN10', credit: 12_345, method: 'bank_transfer' })
  const quote = world.order(id).quote
  assert.deepEqual([quote.subtotal, quote.discount, quote.shipping, quote.total, quote.externalDue], [69000,6900,8000,70100,57755])
  assert.equal(world.snapshot(id).wallet[1], 12345)
  await world.submit(id, 57_755)
  await world.verify(id)
  world.reservations.confirm(admin, id)
  world.reservations.consume(admin, id, 'Bacolod')
  assert.deepEqual([world.delivery(id).source.wallet, world.delivery(id).source.electronic], [12345,57755])
  assert.deepEqual(world.snapshot(id).wallet, [137655,0,137655])
  return id
})

scenario('F', 'full wallet order has no new external cash', world => {
  const id = world.place({ ...home, method: 'wallet', credit: 77000 })
  world.reservations.confirm(admin, id)
  world.reservations.consume(admin, id, 'Bacolod')
  world.deliver(admin, id, receipt)
  assert.deepEqual([world.delivery(id).source.wallet, world.delivery(id).source.electronic], [77000,0])
  assert.deepEqual(world.exceptions.cashFacts(admin), [])
  assert.deepEqual(world.snapshot(id).wallet, [73000,0,73000])
  return id
})

scenario('G', 'unpaid electronic expiry releases wallet and inventory once', world => {
  const id = world.place({ ...pickup, credit: 12345 })
  world.advance(24)
  assert.equal(world.reservations.expire(admin), 1)
  assert.equal(world.reservations.expire(admin), 0)
  assert.equal(world.order(id).state, 'expired')
  assert.deepEqual(world.snapshot(id).wallet, [150000,0,150000])
  assert.deepEqual(world.snapshot(id).stock[0], ['Bacolod',1,0,0,1])
  return id
})

scenario('H', 'pending electronic proof holds the last unit after the ordinary deadline', async world => {
  const id = world.place(pickup)
  await world.submit(id, 69_000)
  world.advance(25)
  assert.equal(world.reservations.expire(admin), 0)
  assert.throws(() => world.place(pickup), /shortage/)
  assert.equal(world.order(id).pending, true)
  assert.equal(world.order(id).payment.verified, 0)
  assert.deepEqual(world.snapshot(id).stock[0], ['Bacolod',1,1,0,0])
  return id
})

scenario('I', 'confirmed multi-branch pickup preserves destination and requires two transfer receipts before readiness', world => {
  const { id, transfer } = world.transferPickup()
  const intake = [{ ...card, accepted:1, damaged:0, rejected:0, missing:0 }]
  const r = world.reservations
  assert.equal(r.conservation(admin).find(row => row.product === card.productId).transit, 2)
  assert.throws(() => r.receiveTransfer(staff('Talisay'), transfer, 'receipt-01', intake, note), /unavailable/)
  r.receiveTransfer(staff('Bacolod'), transfer, 'receipt-01', intake, note)
  assert.throws(() => r.prepare(admin, id, false), /all confirmed/)
  r.receiveTransfer(staff('Bacolod'), transfer, 'receipt-02', intake, note)
  assert.deepEqual(world.snapshot(id).stock[0], ['Bacolod',3,0,3,0])
  r.prepare(staff('Bacolod'), id, false)
  r.prepare(staff('Bacolod'), id, true)
  r.consume(staff('Bacolod'), id, 'Bacolod', true, true)
  assert.equal(world.order(id).quote.total, 207000)
  return id
})

scenario('J', 'damaged and missing transferred merchandise prevents handoff or cancellation release', world => {
  const { id, transfer } = world.transferPickup()
  const r = world.reservations
  r.receiveTransfer(staff('Bacolod'), transfer, 'receipt-03', [{ ...card, quantity:2, accepted:0, damaged:1, rejected:0, missing:1 }], note)
  assert.throws(() => r.prepare(admin, id, false), /all confirmed/)
  r.requestCancellation(owner, id)
  assert.throws(() => r.approveCancellation(admin, id, note), /custody/)
  const stock = r.conservation(admin).find(row => row.product === card.productId)
  assert.deepEqual([stock.onHand,stock.reserved,stock.transit,stock.damaged,stock.missing,stock.fulfilled,stock.difference], [1,1,0,1,1,0,0])
  return id
})

scenario('K', 'dispatched COD failure records an attempt without cash collection', world => {
  const id = world.dispatched()
  world.failed(id)
  assert.equal(world.delivery(id).state, 'failed')
  assert.equal(world.delivery(id).source.quote.total, 77000)
  assert.deepEqual(world.exceptions.cashFacts(admin), [])
  assert.equal(world.snapshot(id).stock[0][1], 0)
  return id
})

scenario('L', 'owner-confirmed redelivery collects COD without a second physical deduction', world => {
  const id = world.dispatched()
  world.failed(id)
  world.deliver(staff('Bacolod'), id, investigation)
  world.deliver(owner, id, { kind: 'address', destination: 'bacolod', recipient: 'Fictional owner' })
  world.deliver(staff('Bacolod'), id, { kind: 'redelivery', provider: 'express', tracking: 'DEMO-REDELIVERED', cost: 5001, note })
  world.deliver(admin, id, { kind: 'approve-redelivery', note, evidence })
  world.deliver(staff('Bacolod'), id, { ...receipt, cod: 77000, receipt: 'DEMO-COD-INTEGRATED' })
  assert.equal(world.delivery(id).attempts.length, 2)
  assert.equal(world.delivery(id).source.quote.total, 77000)
  assert.equal(world.snapshot(id).audit.filter(value => value.endsWith(':consumed')).length, 1)
  assert.equal(world.snapshot(id).codCollected, 77000)
  return id
})

scenario('M', 'partial return receipt restores one inspected unit while one remains quarantined', world => {
  const id = world.dispatched({ ...home, method: 'cod', branch: 'Talisay', lines: [{ ...card, quantity: 2 }] })
  world.failed(id)
  world.deliver(admin, id, { kind: 'return', provider: 'express', tracking: 'DEMO-RTS-INTEGRATED', note })
  world.deliver(staff('Talisay'), id, { kind: 'return-dispatch', note, evidence })
  for (let i = 0; i < 2; i++) world.deliver(staff('Talisay'), id, { kind: 'receive', line:'born-pink/holographic', received:1, missing:0, note, evidence })
  world.deliver(staff('Talisay'), id, { kind: 'inspect', line:'born-pink/holographic', accepted:1, damaged:1, rejected:0, condition:'One sealed and one damaged', note, evidence })
  assert.equal(world.snapshot(id).stock[2][1], 0)
  assert.throws(() => world.deliver(staff('Talisay'), id, { kind: 'restock', note, evidence }), /Administrator/)
  world.deliver(admin, id, { kind: 'restock', note, evidence })
  assert.equal(world.snapshot(id).stock[2][1], 1)
  assert.deepEqual(world.snapshot(id).custody[0], [0,0,0,0,1,1,0])
  return id
})

scenario('N', 'authorized expired-partial cancellation releases inventory and unspent wallet with receipts retained', async world => {
  const id = world.place({ ...pickup, credit: 10000 })
  await world.submit(id, 30000)
  await world.verify(id)
  world.advance(25)
  world.reservations.requestCancellation(owner, id)
  assert.throws(() => world.reservations.approveCancellation(staff('Bacolod'), id, note), /Administrator/)
  assert.throws(() => world.reservations.approveCancellation(admin, id, note), /referred/)
  await world.reservations.discrepancy(admin, id, { kind: 'refer', reason: note })
  world.reservations.approveCancellation(admin, id, note)
  world.reservations.approveCancellation(admin, id, note)
  assert.equal(world.order(id).payment.verified, 30000)
  assert.deepEqual(world.snapshot(id).wallet, [150000,0,150000])
  assert.deepEqual(world.snapshot(id).audit, ['Bacolod:temporary','Bacolod:released'])
  return id
})

scenario('O', 'delivery ticket shares order linkage but keeps internal support and delivery evidence private', async world => {
  const id = world.dispatched()
  world.failed(id)
  await assert.rejects(world.exceptions.openSupport(other, id, 'Failed delivery', 'Fictional order support request'), /unavailable/)
  const tickets = await Promise.all([world.exceptions.openSupport(owner, id, 'Failed delivery', 'Fictional order support request'),
    world.exceptions.openSupport(owner, id, 'Failed delivery', 'Fictional order support request')])
  assert.equal(tickets[0], tickets[1])
  assert.match((await world.support.get(previewCustomer, tickets[0])).subject, /RES-DEMO-1/)
  const assigned = { role:'staff', branches:['Bacolod'] }
  await assert.rejects(world.support.postMessage({ role:'staff', branches:['Silay'] }, tickets[0], { audience:'internal', body:'wrong branch', files:[] }), /cannot send/)
  await world.support.postMessage(assigned, tickets[0], { audience:'internal', body:'Private investigation marker', files:[file()] })
  await world.support.postMessage(assigned, tickets[0], { audience:'reply', body:'Your case is under review.', files:[] })
  const privateMessage = (await world.support.readConversation(assigned, tickets[0])).messages.find(row => row.audience === 'internal')
  const customerMessages = await world.support.readConversation(previewCustomer, tickets[0])
  assert.ok(privateMessage.attachments.length === 1)
  assert.equal(await world.support.readAttachment(previewCustomer, tickets[0], privateMessage.attachments[0].id), null)
  assert.deepEqual(customerMessages.messages.map(row => row.body), ['Your case is under review.'])
  assert.doesNotMatch(JSON.stringify(world.exceptions.tracking(owner)), /DEMO-INTEGRATED-EVIDENCE/)
  const report = await world.support.report(previewAdmin, { ...defaultAnalyticsFilters, queue:'Bacolod' })
  assert.equal(report.total, 1)
  for (const output of [JSON.stringify(reportCells(report)), Buffer.from(supportPdf(report)).toString(), Buffer.from(supportXlsx(report)).toString()]) {
    assert.doesNotMatch(output, /Private investigation marker|fixture\.pdf|Fictional order support request/)
  }
  return id
})

scenario('P', 'replays do not duplicate payment approval, transfer legs, cancellation, return receipt or restock', async (world, context) => {
  const r = world.reservations
  const paid = world.place({ ...pickup, branch:'Talisay' })
  await world.submit(paid, 69000)
  const proofId = world.order(paid).pendingProof.id
  await world.verify(paid)
  await assert.rejects(r.decide(admin, paid, proofId, { kind:'receipt', confirmed:true, confirmedAmount:'690.00', reviewedRisk:false }), /unreviewed/)
  r.confirm(admin, paid)
  r.confirm(admin, paid)
  r.consume(admin, paid, 'Talisay')
  r.consume(admin, paid, 'Talisay')
  const order = world.place({ ...pickup, consolidate:true, method:'cash_pickup', lines:[{ ...card, quantity:2 }] })
  r.confirm(admin, order)
  const transfer = r.transfers(admin).find(item => item.order === order)
  r.decideTransfer(admin, transfer.id, true, note)
  r.dispatchTransfer(staff('Talisay'), transfer.id, transfer.lines, 'DEMO-DISPATCH-REPLAY')
  r.dispatchTransfer(staff('Talisay'), transfer.id, transfer.lines, 'DEMO-DISPATCH-REPLAY')
  const intake = [{ ...card, accepted:1, damaged:0, rejected:0, missing:0 }]
  r.receiveTransfer(staff('Bacolod'), transfer.id, 'receipt-replay-01', intake, note)
  r.receiveTransfer(staff('Bacolod'), transfer.id, 'receipt-replay-01', intake, note)
  assert.equal(r.transfers(admin).find(item => item.id === transfer.id).receipts.length, 1)
  r.prepare(admin, order, false)
  r.prepare(admin, order, true)
  r.consume(admin, order, 'Bacolod', true, true)
  r.consume(admin, order, 'Bacolod', true, true)
  assert.equal(r.history(admin).filter(item => item.state === 'transfer dispatched').length, 1)
  assert.equal(r.history(admin).filter(item => item.state === 'transfer received').length, 1)
  const initial = createReservationPreview({ now:world.now, versions:() => [initialVersion] })
  const key = initial.review(pickup).key
  const cancelled = initial.place(owner, 'only-order-key', pickup, key)
  assert.equal(initial.place(owner, 'only-order-key', pickup, key), cancelled)
  initial.requestCancellation(owner, cancelled)
  initial.requestCancellation(owner, cancelled)
  assert.equal(initial.history(admin).filter(item => item.state === 'released').length, 1)
  context.diagnostic(JSON.stringify({ scenario:'P-cancellation', order:cancelled, movements:initial.history(admin) }))
  // A second fresh workflow proves return replay without inventing additional stock in the first workflow.
  const returned = fixture()
  const opening = returned.snapshot()
  const id = returned.dispatched()
  returned.failed(id)
  returned.deliver(admin, id, { kind:'return', provider:'express', tracking:'DEMO-RETURN-REPLAY', note })
  returned.deliver(admin, id, { kind:'return-dispatch', note, evidence })
  const receive = { kind:'receive', key:'receive-replay', line:'born-pink/holographic', received:1, missing:0, note, evidence }
  returned.deliver(admin, id, receive)
  returned.deliver(admin, id, receive)
  returned.deliver(admin, id, { kind:'inspect', line:'born-pink/holographic', accepted:1, damaged:0, rejected:0, condition:'Sealed', note, evidence })
  const restore = { kind:'restock', key:'restock-replay', note, evidence }
  returned.deliver(admin, id, restore)
  returned.deliver(admin, id, restore)
  assert.equal(returned.delivery(id).returnShipment.receipts.length, 1)
  assert.equal(returned.reservations.history(admin).filter(item => item.state === 'return restocked').length, 1)
  assert.equal(returned.snapshot(id).stock[0][1], 1)
  context.diagnostic(JSON.stringify({ scenario:'P-return', initial:opening, final:returned.snapshot(id) }))
  return order
})

test('shared C.4–7 receipt, wallet and reconciliation projections separate actual external cash, unmatched receipts and refunds', async context => {
  const now = () => new Date('2026-12-16T05:00:00Z')
  const { wallet, postApprovedExcess } = createWalletPreview(now)
  const payments = createPaymentPreview(now, async () => {}, postApprovedExcess)
  const recon = createReconciliation(now, () => ({ ...payments.reconciliationFacts(admin), wallet: wallet.reconciliationEntries(admin) }))
  const current = () => totals(filteredSlices(recon.read(admin).days, { ...emptyFilters, from:'2026-12-16', to:'2026-12-16' }))
  const order = 'PAY-DEMO-103'
  const statement = { kind:'receipt', method:'maya', account:'DEMO-MAYA-DESK v1', amount:85001, at:'2026-12-16T04:00:00Z',
    evidence:'DEMO-PRIVATE-PROVIDER', notes:note, reference:'DEMO-INTEGRATED-STATEMENT', order:'', refund:'' }
  const before = current()
  recon.record(admin, statement)
  const unmatched = current()
  assert.equal(unmatched.actualGross - before.actualGross, 85001)
  assert.equal(unmatched.verifiedGross, before.verifiedGross)
  assert.equal(unmatched.unmatched - before.unmatched, 85001)
  const proof = await payments.submit(owner, order, { method:'maya', reference:statement.reference, sender:'Fictional owner', amount:'850.01',
    transferredAt:'2026-12-16T12:00', remarks:'', file:file() })
  assert.deepEqual(current(), unmatched)
  await payments.decide(admin, order, proof.id, { kind:'receipt', confirmed:true, confirmedAmount:'850.01', reviewedRisk:false })
  const matched = current()
  assert.equal(matched.actualGross, unmatched.actualGross)
  assert.equal(matched.verifiedGross - before.verifiedGross, 85001)
  assert.equal(matched.applied - before.applied, 84000)
  await payments.manageDiscrepancy(owner, order, { kind:'request', preference:'refund' })
  await payments.manageDiscrepancy(admin, order, { kind:'approve' })
  assert.equal(current().recordedRefund, before.recordedRefund)
  await payments.manageDiscrepancy(admin, order, { kind:'complete', refundReference:'DEMO-REFUND-INTEGRATED', originalMethodConfirmed:true })
  recon.record(admin, { ...statement, kind:'refund', amount:1001, reference:'DEMO-REFUND-INTEGRATED', order })
  const after = current()
  assert.equal(after.actualNet - before.actualNet, 84000)
  assert.equal(after.recordedNet - before.recordedNet, 84000)
  const endingLedger = wallet.customer(owner).balance
  assert.equal(endingLedger.total, 150000)
  const report = reconciliationReport(filteredSlices(recon.read(admin).days, { ...emptyFilters, from:'2026-12-16', to:'2026-12-16' }))
  for (const format of ['csv','xlsx','pdf']) {
    const bytes = Buffer.from(reconciliationExport(report, format)).toString()
    assert.doesNotMatch(bytes, /DEMO-PRIVATE-PROVIDER|DEMO-INTEGRATED-STATEMENT|Fictional owner/)
    assert.match(bytes, /84000/)
  }
  context.diagnostic(JSON.stringify({ before, unmatched, matched, after, endingLedger }))
})

test('delivery Staff cannot publish rate versions and stored tracking references cannot be executable URLs', () => {
  const service = createDeliveryPreview({ today:() => '2026-12-17', newId:() => 'INTEGRATED-TRACK' })
  assert.throws(() => service.publish('staff', 1, '2026-12-17', initialVersion), /Administrator/)
  const data = { address:bacolod, courierId:'express', subtotal:69000, discount:0, parcel:{grams:200,longestCm:20} }
  const shipment = service.place({ id:'external-url-check', key:deliveryReviewKey(quoteDelivery(initialVersion, data), 'bag') }, data, 'bag', false)
  assert.throws(() => service.advance('admin', shipment.reference, 'Preparing', 'javascript:alert(1)'), /tracking/)
  assert.throws(() => service.advance('admin', shipment.reference, 'Preparing', 'https://example.invalid/'), /tracking/)
  assert.equal(service.getShipments()[0].status, 'Preparing')
})
