import assert from 'node:assert/strict'
import test from 'node:test'
import { addQuantity, bagItems, readBag, setQuantity } from '../src/features/bag/bag.ts'
import { checkVoucher, shippingQuote, voucherDiscount } from '../src/features/checkout/preview.ts'
import { previewCustomerReturn, validPreviewCustomer } from '../src/features/checkout/customer-preview.ts'
import { ownedPreviewOrder, pickupBranch, pickupBranches, pickupReviewKey, pickupStockIssue } from '../src/features/checkout/preview-orders.ts'

test('fictional customer identity distinguishes verified, unverified, invalid and expired sessions', () => {
  const at = 1_800_000_000_000
  assert.equal(validPreviewCustomer({ id: 'fixture-payment-owner', signedInAt: at }, at)?.verified, true)
  assert.equal(validPreviewCustomer({ id: 'kai', signedInAt: at }, at)?.verified, false)
  assert.equal(validPreviewCustomer({ id: 'invalid', signedInAt: at }, at), undefined)
  assert.equal(validPreviewCustomer({ id: 'fixture-payment-owner', signedInAt: at }, at + 8 * 60 * 60 * 1000), undefined)
  assert.equal(previewCustomerReturn('/checkout/reservations?mode=pickup'), '/checkout/reservations?mode=pickup')
  for (const value of ['//example.invalid/checkout', '/admin', '/checkout/../../admin', '/\\example.invalid']) {
    assert.equal(previewCustomerReturn(value), '/account')
  }
})

test('pickup uses only approved branch identifiers and checks quantity at the selected branch', () => {
  assert.deepEqual(pickupBranches, ['Bacolod', 'Talisay', 'Silay'])
  for (const branch of pickupBranches) assert.equal(pickupBranch(branch), branch)
  for (const name of ['', 'Quezon City', 'Makati', 'Cebu City']) assert.equal(pickupBranch(name), undefined)
  const lines = [{ productId: 'product', variantId: 'variant', quantity: 2 }]
  const stock = pickupBranches.map((branch, quantity) => ({ ...lines[0], branch, quantity }))
  assert.equal(pickupStockIssue('Bacolod', lines, stock), true)
  assert.equal(pickupStockIssue('Talisay', lines, stock), true)
  assert.equal(pickupStockIssue('Silay', lines, stock), false)
  assert.notEqual(pickupReviewKey('Bacolod', lines), pickupReviewKey('Silay', lines))
  const order = { owner: 'fixture-payment-owner', order: { id: 'PICKUP', branch: 'Silay' } }
  assert.equal(ownedPreviewOrder('different-fixture-owner', 'PICKUP', [order]), undefined)
  assert.equal(ownedPreviewOrder(undefined, 'PICKUP', [order]), undefined)
  assert.equal(ownedPreviewOrder(order.owner, 'PICKUP', [order]).order.branch, 'Silay')
})

test('different variants are distinct bag lines and contribute to subtotal', () => {
  const first = addQuantity([], 'daydream', 'blue-noon', 2)
  const next = addQuantity(first, 'daydream', 'white-midnight', 1)
  const lines = bagItems(next)
  assert.deepEqual(lines.map(line => [line.variant.label, line.quantity]), [['Blue Noon', 2], ['White Midnight', 1]])
  assert.equal(lines.reduce((total, { quantity, product }) => total + quantity * product.price, 0), 4350)
  assert.equal(setQuantity(next, 'daydream', 'blue-noon', 0).length, 1)
})

test('hosted bag resolves stable variant and product image references', () => {
  const product = {
    id: 'album', price: 500, imageAsset: 'storage:album/main.webp',
    variants: [
      { id: 'moon', available: true, price: 550, imageAsset: 'storage:album/moon.webp' },
      { id: 'sun', available: true, price: 600 },
    ],
  }
  const bag = [
    { productId: 'album', variantId: 'moon', quantity: 1 },
    { productId: 'album', variantId: 'sun', quantity: 1 },
  ]
  const lines = bagItems(bag, (id) => id === product.id ? product : undefined)
  assert.deepEqual(lines.map(({ imageAsset, price }) => [imageAsset, price]), [
    ['storage:album/moon.webp', 550],
    ['storage:album/main.webp', 600],
  ])
  assert.deepEqual(readBag(JSON.stringify(bag), true), bag)
})

test('quantity changes respect aggregate sample stock and reject invalid lines', () => {
  const first = addQuantity([], 'daydream', 'blue-noon', 11)
  const limited = addQuantity(first, 'daydream', 'white-midnight', 4)
  assert.equal(limited[1].quantity, 1)
  assert.equal(setQuantity(limited, 'daydream', 'blue-noon', 99)[0].quantity, 11)
  for (const invalid of [-1, 0, 1.1, NaN, Infinity]) {
    assert.equal(addQuantity(limited, 'daydream', 'blue-noon', invalid), limited)
  }
  assert.equal(addQuantity(limited, 'daydream', 'invalid', 1), limited)
  assert.equal(addQuantity(limited, 'born-pink', 'holographic', 1), limited)
})

test('bag reload keeps identifiers and quantities and drops stale or malformed data', () => {
  const good = addQuantity([], 'hop', 'hiptape', 2)
  const source = JSON.stringify([...good, { productId: 'hop', variantId: 'missing', quantity: 1 }, null])
  assert.deepEqual(readBag(source), good)
  assert.deepEqual(readBag('{bad'), [])
  assert.deepEqual(readBag('{"name":"ignored"}'), [])
  assert.deepEqual(Object.keys(readBag(JSON.stringify([{ ...good[0], email: 'sample@example.com' }]))[0]), ['productId', 'variantId', 'quantity'])
})

test('hosted bag respects per-variant limits and can drop an unpublished item', () => {
  const product = { id: 'album', stock: 1, price: 500, connected: true,
    variants: [{ id: 'regular', price: 599.25, available: true }] }
  const lookup = (id) => id === product.id ? product : undefined
  const bag = addQuantity([], 'album', 'regular', 2, lookup)
  assert.deepEqual(bag, [{ productId: 'album', variantId: 'regular', quantity: 2, priceAtAdd: 59925 }])
  assert.equal(setQuantity(bag, 'album', 'regular', 1001, lookup), bag)
  assert.deepEqual(setQuantity(bag, 'album', 'regular', 0, () => undefined), [])
})

test('checkout preview applies only provisional shipping and voucher fixtures', () => {
  assert.equal(shippingQuote(2499, 'delivery'), 180)
  assert.equal(shippingQuote(2500, 'delivery'), 0)
  assert.equal(shippingQuote(100, 'pickup'), 0)
  assert.equal(checkVoucher(' haven10 '), 'valid')
  assert.equal(checkVoucher('OLDERA'), 'expired')
  assert.equal(checkVoucher('other'), 'invalid')
  assert.equal(voucherDiscount(1184, 'valid'), 118)
  assert.equal(voucherDiscount(1184, 'expired'), 0)
})
