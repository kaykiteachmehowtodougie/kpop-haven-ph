import assert from 'node:assert/strict'
import test from 'node:test'
import { addQuantity, bagItems, readBag, setQuantity } from '../src/features/bag/bag.ts'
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
  assert.deepEqual(readBag(JSON.stringify(bag)), bag)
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

test('bag reload keeps identifiers and quantities and drops malformed or duplicate data', () => {
  const good = [{ productId: 'album', variantId: 'regular', quantity: 2 }]
  assert.deepEqual(readBag(JSON.stringify([...good, ...good, null, { productId: 'album', variantId: 'x', quantity: 0 }])), good)
  assert.deepEqual(readBag('{bad'), [])
  assert.deepEqual(readBag('{"name":"ignored"}'), [])
  assert.deepEqual(Object.keys(readBag(JSON.stringify([{ ...good[0], email: 'sample@example.com' }]))[0]), ['productId', 'variantId', 'quantity'])
})
