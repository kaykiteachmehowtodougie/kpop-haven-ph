import assert from 'node:assert/strict'
import test from 'node:test'
import { branches } from '../src/admin/model.ts'
import { createPaymentPreview, paymentAdmin, paymentCustomer, paymentStaff } from '../src/features/payment-preview/service.ts'
import { walletOwners } from '../src/features/wallet-preview/model.ts'
import { createWalletPreview } from '../src/features/wallet-preview/service.ts'

const first = walletOwners[0].id
const second = walletOwners[1].id
const other = { role: 'customer', id: second }
const time = new Date('2026-12-16T04:00:00Z')
const fresh = () => createWalletPreview(() => time).wallet
const quote = (credit, options) => ({ basket: 'standard', branch: 'Silay', fulfillment: 'delivery', voucher: 'HAVEN10', credit, ...options })
const correction = (kind, amount, evidence='DEMO-ADJ-A01') => ({ kind, amount, evidence, confirmed: true, reason: 'Fictional correction' })
const reserve = (wallet, amount, options) => wallet.reserve(paymentCustomer, 'intent-123', quote(amount, options))

test('only an approved, consented refund issues exact credit once to the same owner', () => {
  const wallet = fresh()
  const refund = 'DEMO-REFUND-APPROVED-A'
  assert.throws(() => wallet.issueRefundCredit(paymentAdmin, refund), /consent/)
  assert.throws(() => wallet.consentToRefundCredit(other, refund), /unavailable/)
  assert.throws(() => wallet.issueRefundCredit(paymentAdmin, 'DEMO-UNKNOWN'), /approved/)
  wallet.consentToRefundCredit(paymentCustomer, refund)
  assert.equal(wallet.customer(paymentCustomer).refunds[0].consentAt, time.toISOString())
  assert.throws(() => wallet.issueRefundCredit(paymentStaff, refund), /Administrator/)
  wallet.issueRefundCredit(paymentAdmin, refund)
  assert.throws(() => wallet.issueRefundCredit(paymentAdmin, refund), /already/)
  assert.deepEqual(wallet.customer(paymentCustomer).balance, { total:207525, reserved:0, available:207525 })
  assert.equal(wallet.customer(other).balance.total, 0)
  assert.equal(wallet.customer(paymentCustomer).history.at(-1).sourceId, refund)
})

test('overpayment issuance requires owner consent and Admin approval, posts once and preserves gross verified cash', async () => {
  const { wallet, postApprovedExcess } = createWalletPreview(() => time)
  const payment = createPaymentPreview(() => time, async () => {}, postApprovedExcess)
  const order = 'PAY-DEMO-103'
  const proof = await payment.submit(paymentCustomer, order, {
    method:'maya', reference:'DEMO WALLET EXCESS', sender:'Demo Customer', amount:'850.01',
    transferredAt:'2026-12-16T10:00', remarks:'', file:new File(['%PDF-1.4'],'fictional.pdf',{type:'application/pdf'}),
  })
  await payment.decide(paymentAdmin, order, proof.id, { kind:'receipt', confirmed:true, confirmedAmount:'850.01', reviewedRisk:false })
  const complete = { kind:'complete', refundReference:'', originalMethodConfirmed:false }
  await assert.rejects(payment.manageDiscrepancy(paymentAdmin, order, complete), /approved/)
  await assert.rejects(payment.manageDiscrepancy(other, order, { kind:'request', preference:'credit' }), /unavailable/)
  await payment.manageDiscrepancy(paymentCustomer, order, { kind:'request', preference:'credit' })
  await assert.rejects(payment.manageDiscrepancy(paymentStaff, order, {kind:'approve'}), /Administrator/)
  await payment.manageDiscrepancy(paymentAdmin, order, {kind:'approve'})
  assert.deepEqual(await payment.approvedWalletCredits(paymentAdmin, first), [{ id:'DEMO-EXCESS-PAY-DEMO-103', order, amount:1001 }])
  await assert.rejects(payment.approvedWalletCredits(paymentStaff, first), /Administrator/)
  await payment.manageDiscrepancy(paymentAdmin, order, complete)
  await assert.rejects(payment.manageDiscrepancy(paymentAdmin, order, complete), /approved/)
  assert.equal((await payment.approvedWalletCredits(paymentAdmin, first)).length, 0)
  const summary = (await payment.customerCases(paymentCustomer)).find(row => row.id === order).payment
  assert.deepEqual([summary.verified, summary.applied, summary.excess, summary.clearanceEligible], [85001,84000,1001,true])
  const ledger = wallet.customer(paymentCustomer)
  assert.equal(ledger.balance.total, 151001)
  assert.equal(ledger.history.filter(row => row.source === 'overpayment').length, 1)
  assert.equal(ledger.history.at(-1).related, order)
  assert.equal(ledger.history.at(-1).consentAt, time.toISOString())
})

test('credit has no expiry and wallet records and reservations remain nontransferable', () => {
  let current = time
  const { wallet } = createWalletPreview(() => current)
  const reservation = reserve(wallet, 101)
  current = new Date('2056-12-16T04:00:00Z')
  assert.deepEqual(wallet.customer(paymentCustomer).balance, { total:150000, reserved:101, available:149899 })
  assert.throws(() => wallet.release(other, reservation, 'cancelled'), /unavailable/)
  assert.equal(wallet.customer(other).checkouts.length, 0)
  assert.equal(wallet.customer(other).history.length, 0)
  assert.throws(() => wallet.customer(paymentStaff), /unavailable/)
  assert.throws(() => wallet.admin(other, first), /Administrator/)
  assert.throws(() => wallet.quote(other, quote(101)), /exceed/)
})

test('checkout uses credit as tender after existing voucher and shipping across all branches', () => {
  const wallet = fresh()
  for (const branch of branches) {
    const q = wallet.quote(paymentCustomer, quote(2555, { branch }))
    assert.deepEqual([q.branch,q.merchandise,q.discount,q.shipping,q.total,q.wallet,q.externalDue], [branch,120000,12000,18000,126000,2555,123445])
    assert.equal(wallet.quote(paymentCustomer, quote(126000, { branch })).externalDue, 0)
    const id = wallet.reserve(paymentCustomer, 'intent-' + branch, quote(100, {branch}))
    assert.equal(wallet.customer(paymentCustomer).checkouts.find(row => row.id === id).quote.branch, branch)
  }
  assert.equal(wallet.quote(paymentCustomer, quote(0, {basket:'large'})).shipping, 0)
  assert.equal(wallet.quote(paymentCustomer, quote(0, {fulfillment:'pickup'})).total, 108000)
  assert.throws(() => wallet.quote(paymentCustomer, quote(0, {voucher:'HAVEN10 HAVEN10'})), /one eligible/)
  assert.throws(() => wallet.quote(paymentCustomer, quote(0, {voucher:'OLDERA'})), /expired/)
  assert.throws(() => wallet.quote(paymentCustomer, quote(126001)), /order total/)
})

test('reservations reduce available credit, reject duplicate and insufficient requests and release once', () => {
  const wallet = fresh()
  const id = reserve(wallet, 100001)
  assert.deepEqual(wallet.customer(paymentCustomer).balance, {total:150000,reserved:100001,available:49999})
  assert.throws(() => reserve(wallet, 1), /already has/)
  assert.throws(() => wallet.reserve(paymentCustomer, 'intent-next', quote(50000)), /available/)
  wallet.release(paymentCustomer, id, 'checkout-failed')
  assert.throws(() => wallet.release(paymentCustomer, id, 'cancelled'), /open/)
  assert.throws(() => wallet.consume(paymentAdmin, id, true), /open/)
  assert.deepEqual(wallet.customer(paymentCustomer).balance, {total:150000,reserved:0,available:150000})
  assert.equal(wallet.customer(paymentCustomer).checkouts[0].state, 'released')
})

test('full and mixed settlement consume once, with no cash collection or allocation change', () => {
  const wallet = fresh()
  const mixed = reserve(wallet, 15001)
  const original = wallet.customer(paymentCustomer).checkouts[0].quote
  assert.throws(() => wallet.consume(paymentStaff, mixed, true), /Administrator/)
  assert.throws(() => wallet.consume(paymentAdmin, mixed, false), /external portion/)
  wallet.consume(paymentAdmin, mixed, true)
  assert.throws(() => wallet.consume(paymentAdmin, mixed, true), /open/)
  const full = wallet.reserve(paymentCustomer, 'intent-full', quote(126000))
  wallet.consume(paymentAdmin, full, false)
  const ledger = wallet.customer(paymentCustomer)
  assert.deepEqual(ledger.checkouts[0].quote, original)
  assert.deepEqual(ledger.history.filter(row => row.kind === 'consumption').map(row => row.walletChange), [-15001,-126000])
  assert.deepEqual(ledger.balance, {total:8999,reserved:0,available:8999})
  assert.equal(ledger.history.filter(row => row.walletChange > 0).length, 1)
  assert.doesNotMatch(JSON.stringify(ledger), /cashCollection|externalReceipt/)
})

test('an Administrator can restore eligible consumed credit once after fictional cancellation', () => {
  const wallet = fresh()
  const id = reserve(wallet, 10055)
  assert.throws(() => wallet.restore(paymentAdmin, id, 'Sample cancellation', true), /consumed/)
  wallet.consume(paymentAdmin, id, true)
  assert.throws(() => wallet.restore(paymentStaff, id, 'Sample cancellation', true), /Administrator/)
  assert.throws(() => wallet.restore(paymentAdmin, id, 'Sample cancellation', false), /eligibility/)
  wallet.restore(paymentAdmin, id, 'Sample cancellation', true)
  assert.throws(() => wallet.restore(paymentAdmin, id, 'Sample cancellation', true), /once/)
  const dashboard = wallet.admin(paymentAdmin, first)
  assert.deepEqual(dashboard.history.map(row=>row.kind), ['issuance','reservation','consumption','restoration'])
  assert.equal(dashboard.checkouts[0].quote.externalDue, 115945)
  assert.equal(dashboard.checkouts[0].state, 'restored')
  assert.equal(dashboard.balance.total, 150000)
})

test('audited corrective entries append and cannot debit reserved credit or make a balance negative', () => {
  const wallet = fresh()
  reserve(wallet, 120000)
  const original = wallet.admin(paymentAdmin, first).history
  assert.throws(() => wallet.adjust(paymentStaff, first, correction('corrective-credit', 1)), /Administrator/)
  assert.throws(() => wallet.adjust(paymentAdmin, first, {...correction('corrective-credit', 1), confirmed:false}), /Confirm/)
  assert.throws(() => wallet.adjust(paymentAdmin, first, {...correction('corrective-credit', 1), evidence:'actual-001'}), /evidence/)
  assert.throws(() => wallet.adjust(paymentAdmin, first, correction('corrective-debit', 30001)), /available/)
  wallet.adjust(paymentAdmin, first, correction('corrective-debit', 30000))
  assert.throws(() => wallet.adjust(paymentAdmin, first, correction('corrective-credit', 1)), /already/)
  wallet.adjust(paymentAdmin, first, correction('corrective-credit', 1, 'DEMO-ADJ-B02'))
  const reviewed = wallet.admin(paymentAdmin, first)
  assert.deepEqual(reviewed.history.slice(0,2), original)
  assert.deepEqual(reviewed.history.slice(2).map(row => [row.kind,row.reason,row.evidence,row.actor]), [
    ['corrective-debit','Fictional correction','DEMO-ADJ-A01','Demo Administrator'],
    ['corrective-credit','Fictional correction','DEMO-ADJ-B02','Demo Administrator'],
  ])
  assert.equal(reviewed.balance.available, 1)
  assert.doesNotMatch(JSON.stringify(wallet.customer(paymentCustomer)), /Fictional correction|DEMO-ADJ-A01/)
  assert.throws(() => wallet.adjust(paymentAdmin, first, correction('corrective-credit', 0.1, 'DEMO-ADJ-C03')), /centavos/)
})
