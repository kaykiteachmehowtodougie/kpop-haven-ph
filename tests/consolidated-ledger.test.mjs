import assert from 'node:assert/strict'
import test from 'node:test'
import { consolidatedLedger } from '../src/features/reconciliation/consolidated-ledger.ts'
import { createReconciliation } from '../src/features/reconciliation/service.ts'
import { paymentAdmin } from '../src/features/payment-preview/service.ts'
import { emptyPayables } from '../src/admin/payables/model.ts'

const now = () => new Date('2026-12-18T08:00:00Z')
const finance = { accounts: [], orders: [], receipts: [], refunds: [], wallet: [] }
const empty = () => ({
  electronic: { ...finance, providers: [], register: [], days: [] },
  reservation: { ...finance, pickups: [], cashDue: [], discrepancies: [] },
  wallet: [], cod: [], discrepancies: [], payables: emptyPayables,
})
const at = now().toISOString()

test('customer receipts, provider corroboration, refunds and unmatched amounts remain separately reconcilable', () => {
  const reconciler = createReconciliation(now, () => finance)
  const facts = reconciler.ledgerFacts(paymentAdmin)
  const report = consolidatedLedger({ ...empty(), electronic: facts })
  assert.equal(report.customerInflow, 99_916n)
  assert.equal(report.customerOutflow, 201n)
  assert.equal(report.unmatched, 9_799n)
  assert.equal(report.rows.filter(row => row.activity === 'Verified receipt allocation').length, 6)
  assert.equal(report.rows.filter(row => row.activity === 'Refund statement corroboration').length, 1)
})

test('wallet lifecycle and unconfirmed COD/COP never add to cash and suppliers are separate by currency', () => {
  const input = empty()
  input.wallet = [
    { kind: 'issuance', walletChange: 10, reservedChange: 0 },
    { kind: 'reservation', walletChange: 0, reservedChange: 3 },
    { kind: 'consumption', walletChange: -3, reservedChange: -3 },
    { kind: 'restoration', walletChange: 3, reservedChange: 0 },
    { kind: 'release', walletChange: 0, reservedChange: -1 },
  ].map((row, index) => ({ ...row, at, related: 'WALLET-ORDER', id: 'W-' + index }))
  input.reservation.cashDue = [{ order: 'COD1', method: 'cod', at, amount: 101 }, { order: 'COP1', method: 'cash_pickup', at, amount: 102 }]
  input.payables = { ...emptyPayables, payments: [
    { id: 'S1', reference: 'DEMO-S1', status: 'Verified', date: at, money: { amount: 9n, currency: 'USD' } },
    { id: 'S2', reference: 'DEMO-S2', status: 'Verified', date: at, money: { amount: 8n, currency: 'KRW' } },
    { id: 'S3', reference: 'DEMO-S3', status: 'Rejected', date: at, money: { amount: 7n, currency: 'USD' } },
    { id: 'S4', reference: 'DEMO-S4', status: 'Pending verification', date: at, money: { amount: 6n, currency: 'USD' } },
  ] }
  const first = consolidatedLedger(input)
  assert.equal(first.customerInflow, 0n)
  assert.equal(first.customerOutflow, 0n)
  assert.equal(first.rows.filter(row => row.classification === 'obligation').length, 2)
  assert.equal(first.rows.find(row => row.activity === 'consumption').amount, -3n)
  assert.deepEqual(first.supplierOutflows, [{ currency: 'KRW', amount: 8n }, { currency: 'USD', amount: 9n }])
  const cod = { order: 'COD1', reference: 'DEMO-COD1', amount: 101, at }
  input.cod = [cod, cod]
  input.reservation.pickups = [{ order: 'COP1', reference: 'DEMO-COP1', amount: 102, at }]
  const confirmed = consolidatedLedger(input)
  assert.equal(confirmed.customerInflow, 203n)
  assert.equal(confirmed.rows.some(row => row.classification === 'obligation'), false)
})

test('duplicate electronic references contribute only one cash row across fixture sources', () => {
  const input = empty()
  const receipt = { id: 'VERIFIED-1', method: 'gcash', reference: 'DEMO-A1', order: 'ORD1', at, amount: 103, applied: 101, openExcess: 2 }
  input.electronic.receipts = [receipt]
  input.reservation.receipts = [{ ...receipt, id: 'VERIFIED-2', order: 'ORD2' }]
  const report = consolidatedLedger(input)
  assert.equal(report.customerInflow, 103n)
  assert.equal(report.rows.find(row => row.classification === 'liability').amount, 2n)
  assert.equal(report.rows.filter(row => row.activity.startsWith('Duplicate verified')).length, 1)
})
