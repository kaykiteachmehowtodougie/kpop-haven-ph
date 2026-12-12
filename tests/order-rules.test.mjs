import assert from 'node:assert/strict'
import { test } from 'node:test'
import { amountInCentavos, canSettleCash, canSubmitProof, nextFulfillment, refundableBalance } from '../src/features/orders/orderRules.ts'

test('peso input converts to exact centavos and rejects rounding and overflow', () => {
  assert.equal(amountInCentavos('1630.09'), 163009)
  assert.equal(amountInCentavos(' 10.1 '), 1010)
  for (const value of ['1.005', '-7', '1e3', '1,630', '90071992547410']) {
    assert.throws(() => amountInCentavos(value), /peso amount/)
  }
})

test('refund balance accounts for approved and completed refunds on each collection', () => {
  const receipt = { id: 'verified', amount_centavos: 261000 }
  const refunds = [
    { receipt_id: 'verified', amount_centavos: 61000, state: 'completed' },
    { receipt_id: 'verified', amount_centavos: 50000, state: 'approved' },
    { receipt_id: 'verified', amount_centavos: 20000, state: 'declined' },
    { receipt_id: 'late', amount_centavos: 200000, state: 'completed' },
  ]
  assert.equal(refundableBalance(receipt, refunds), 150000)
  assert.equal(refundableBalance(receipt, [...refunds, { receipt_id: 'verified', amount_centavos: 150000, state: 'completed' }]), 0)
  assert.equal(refundableBalance({ id: 'separate-late', amount_centavos: 5000 }, refunds), 5000)
})

test('electronic proof may be submitted only before the original deadline', () => {
  const order = { fulfillment: 'placed', payment_method: 'gcash', payment: 'failed', deadline: '2026-12-12T00:00:00Z' }
  const deadline = Date.parse(order.deadline)
  assert.equal(canSubmitProof(order, deadline - 1), true)
  assert.equal(canSubmitProof(order, deadline), false)
  assert.equal(canSubmitProof({ ...order, payment: 'awaiting_verification' }, deadline - 1), false)
  assert.equal(canSubmitProof({ ...order, payment_method: 'cod' }, deadline - 1), false)
})

test('cash collection is gated by shipment or readiness and electronic orders require verification', () => {
  const order = { method: 'delivery', fulfillment: 'placed', payment_method: 'gcash', payment: 'unpaid' }
  assert.equal(nextFulfillment(order), undefined)
  assert.equal(nextFulfillment({ ...order, payment: 'paid' }), 'processing')
  const cod = { ...order, payment_method: 'cod' }
  assert.equal(canSettleCash(cod), false)
  assert.equal(canSettleCash({ ...cod, fulfillment: 'shipped' }), true)
  assert.equal(nextFulfillment({ ...cod, fulfillment: 'shipped' }), undefined)
  const pickup = { ...cod, method: 'pickup', payment_method: 'cash_pickup', fulfillment: 'ready_for_pickup' }
  assert.equal(canSettleCash(pickup), true)
  assert.equal(nextFulfillment({ ...pickup, payment: 'paid' }), 'completed')
})
