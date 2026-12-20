import assert from 'node:assert/strict'
import test from 'node:test'
import { toCsv } from '../src/admin/csv.ts'
import { chartBuckets, displayStatus, needsAction, orderTotal, periodStart, productStock, rankLines, saleOrders, setStock, shiftDay, stockByProduct } from '../src/admin/metrics.ts'
import { averageCollection, inventorySummary, netCollectionBuckets } from '../src/admin/reports/report-calculations.ts'
import { manilaVoucherInput, parseVoucherForm } from '../src/admin/vouchers/voucher-input.ts'

const line = { productId: 'daydream', variantId: 'blue-noon', name: 'Daydream', variant: 'Blue Noon', artist: 'ENHYPEN', price: 10.15, quantity: 3 }
const order = { id: 'DEMO', date: '2026-12-11', branch: 'Silay', status: 'Processing', payment: 'Pending', lines: [line] }

function voucherForm(overrides = {}) {
  const form = new FormData()
  for (const [key, value] of Object.entries({ code: ' dev-qa ', kind: 'percentage', amount: '12.05', minimum: '500.25',
    starts: '2034-03-10T00:00', expires: '2034-03-11T00:00', maximum: '20', per_customer: '', enabled: '', ...overrides })) {
    form.set(key, value)
  }
  form.append('category', 'fixture-category')
  return form
}

test('voucher input keeps basis points, centavos, Philippine times and nullable caps', () => {
  assert.deepEqual(parseVoucherForm(voucherForm()), {
    p_voucher: null, p_code: 'DEV-QA', p_kind: 'percentage', p_amount: 1205, p_minimum: 50025,
    p_starts: '2034-03-09T16:00:00.000Z', p_expires: '2034-03-10T16:00:00.000Z',
    p_max: 20, p_per_customer: null, p_categories: ['fixture-category'], p_enabled: false,
  })
  assert.equal(manilaVoucherInput('2034-03-09T16:00:00Z'), '2034-03-10T00:00:00')
})

test('voucher validation rejects invalid discounts, calendars and use limits', () => {
  for (const invalid of [{ amount: '100.01' }, { kind: 'fixed', amount: '0' }, { kind: 'unknown' },
    { expires: '2034-02-30T00:00' }, { expires: '2034-03-10T00:00' }, { maximum: '0' },
    { maximum: '1.5' }, { per_customer: '2147483648' }]) {
    assert.throws(() => parseVoucherForm(voucherForm(invalid)))
  }
  const input = parseVoucherForm(voucherForm({ kind: 'free_shipping', amount: '999', maximum: '', enabled: 'enabled' }))
  assert.equal(input.p_amount, 0)
  assert.equal(input.p_max, null)
  assert.equal(input.p_enabled, true)
})

test('voucher edits retain stored time precision and reject a cap below existing uses', () => {
  const current = { id: 'fixture-id', starts_at: '2034-03-09T16:00:00.123Z', expires_at: '2034-03-10T16:00:00.456Z',
    maximum_uses: 20, reserved: 1, redeemed: 1 }
  const edited = parseVoucherForm(voucherForm({ maximum: '2' }), current)
  assert.equal(edited.p_voucher, current.id)
  assert.equal(edited.p_starts, current.starts_at)
  assert.equal(edited.p_expires, current.expires_at)
  assert.throws(() => parseVoucherForm(voucherForm({ maximum: '1' }), current), /reserved and redeemed/)
})

test('branch stock keys include variant and reject invalid or negative adjustment', () => {
  const a = { productId: 'daydream', variantId: 'blue-noon', branch: 'Silay' }
  const b = { ...a, variantId: 'white-midnight' }
  const c = { ...a, branch: 'Talisay' }
  const rows = setStock(setStock(setStock([], a, 3), b, 7), c, 4)
  assert.equal(productStock(rows, 'daydream', 'Silay'), 10)
  assert.equal(productStock(rows, 'daydream'), 14)
  for (const invalid of [-1, 1.5, NaN, Infinity]) assert.equal(setStock(rows, a, invalid), rows)
  assert.equal(productStock(setStock(rows, b, 0), 'daydream', 'Silay'), 3)
  const recordedZero = { ...a, productId: 'sold-out', quantity: 0 }
  const indexed = stockByProduct([...rows, recordedZero], 'Silay')
  assert.equal(indexed.get('daydream').total, productStock(rows, 'daydream', 'Silay'))
  assert.deepEqual(indexed.get('daydream').rows.map(({ variantId }) => variantId), [a.variantId, b.variantId])
  assert.deepEqual(indexed.get('sold-out'), { total: 0, rows: [recordedZero] })
  assert.equal(indexed.has('no-balance'), false)
})

test('provisional reporting uses reference labels and inclusive date and branch filters', () => {
  const unpaid = { ...order, status: 'Pending' }
  const paid = { ...unpaid, payment: 'Paid' }
  assert.equal(displayStatus(paid), 'Paid')
  assert.equal(orderTotal(order), 30.45)
  assert.deepEqual(saleOrders([unpaid, paid, order], '2026-12-11', '2026-12-11', 'Silay'), [paid, order])
  assert.deepEqual(saleOrders([order], '2026-12-12'), [])
  assert.deepEqual(saleOrders([{ ...order, branch: null }], '', '', 'Unassigned').length, 1)
  assert.equal(needsAction({ ...order, status: 'Shipped' }), false)
})

test('daily and monthly charts and seller ranks derive from sample rows', () => {
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01')
  assert.equal(periodStart('Last 7 days', '2026-12-11'), '2026-12-05')
  const daily = chartBuckets([order], 'Last 7 days', '2026-12-11')
  assert.equal(daily.length, 7)
  assert.equal(daily.at(-1).total, 30.45)
  assert.deepEqual(chartBuckets([order], 'All time', '2026-12-11'), [{ date: '2026-12', label: '2026-12', total: 30.45 }])
  assert.deepEqual(rankLines([order, order], (item) => item.artist), [['ENHYPEN', 6, 60.9]])
})

test('CSV identifies demonstration data, quotes fields and neutralizes formula-like text', () => {
  const csv = toCsv(['Name', 'Name with quoting', 'Number'], [
    ['  =1+1', 'Demo, "Fan"', 4], ['@DEMO', '＠DEMO', -3], ['\tDemo', '+DEMO', 0],
  ], 'Demonstration data')
  assert.match(csv, /^"Dataset","Name","Name with quoting","Number"/)
  assert.match(csv, /"Demonstration data","Text:   =1\+1","Demo, ""Fan""","4"/)
  assert.match(csv, /"Text: @DEMO","Text: ＠DEMO","-3"/)
  assert.match(csv, /"Text: \tDemo","Text: \+DEMO","0"/)
})

test('collection averages handle zero settled orders and round Philippine centavos once', () => {
  assert.equal(averageCollection(0, 0), 0)
  assert.equal(averageCollection(9000, 0), 0)
  assert.equal(averageCollection(406001, 2), 203001)
})

test('Manila chart preserves refund-only negative net and fills missing dates with zero', () => {
  const buckets = netCollectionBuckets([
    { bucket: '2026-12-10', net_collections: 9000 }, { bucket: '2026-12-12', net_collections: -2055 },
  ], 'Last 7 days', '2026-12-12')
  assert.equal(buckets.length, 7)
  assert.deepEqual(buckets.slice(-3).map(({ total }) => total), [90, 0, -20.55])
  assert.deepEqual(netCollectionBuckets([{ bucket: '2026-12-01', net_collections: -2055 }], 'All time', '2026-12-12'), [
    { date: '2026-12', label: '2026-12', total: -20.55 },
  ])
})

test('retail stock value uses on-hand units and low stock uses eligible available units per branch', () => {
  const first = { branch_id: 'talisay', branch: 'Talisay', product_id: 'daydream', product: 'Daydream', artist: 'Artist',
    category: 'Albums', supplier: 'Supplier', variant_id: 'blue', variant: 'Blue', sku: 'BLUE',
    on_hand: 3, reserved: 2, available: 1, price_centavos: 123456, counts_for_low_stock: true }
  const summary = inventorySummary([first,
    { ...first, variant_id: 'white', on_hand: 2, reserved: 0, available: 2, price_centavos: 99000 },
    { ...first, variant_id: 'archived-version', on_hand: 4, reserved: 0, available: 4, price_centavos: 33000, counts_for_low_stock: false },
    { ...first, branch_id: 'silay', branch: 'Silay', on_hand: 7, reserved: 1, available: 6 },
  ], 5)
  assert.equal(summary.retailCentavos, 10 * 123456 + 2 * 99000 + 4 * 33000)
  assert.equal(summary.products[0].onHand, 16)
  assert.equal(summary.products[0].reserved, 3)
  assert.equal(summary.products[0].available, 13)
  assert.deepEqual(summary.low.map(({ branch, units }) => [branch, units]), [['Talisay', 3]])
})
