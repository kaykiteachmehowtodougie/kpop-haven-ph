import assert from 'node:assert/strict'
import test from 'node:test'
import { isSuggested, splitStreet, streetOptions } from '../src/services/street-search.ts'

test('only a suggested street is accepted, with any house number', () => {
  const options = ['Lacson Street, Mandalagan', '6th Street, Barangay 1']
  for (const valid of ['12 Lacson Street, Mandalagan', 'lacson street', '6th Street, Barangay 1']) assert.ok(isSuggested(valid, options), valid)
  for (const invalid of ['asdad', 'Lacson', '12 Fake Street, Mandalagan', 'Lacson Street, Nowhere']) assert.ok(!isSuggested(invalid, options), invalid)
})

test('suggestions stay in the chosen town and keep the house number', () => {
  assert.deepEqual(splitStreet('Blk 4 Lot 2 Lacson'), { house: 'Blk 4 Lot 2 ', street: 'Lacson' })
  const features = [
    { properties: { type: 'street', name: 'Lacson Street', district: 'Banago', city: 'Bacolod' } },
    { properties: { type: 'house', name: 'Stop', street: 'Lacson Street', district: 'Banago', city: 'Bacolod' } },
    { properties: { type: 'street', name: 'Lacson Street', city: 'Talisay' } },
    { properties: { type: 'other', name: 'A shop', city: 'Bacolod' } },
  ]
  assert.deepEqual(streetOptions(features, 'Bacolod', '12 '), ['12 Lacson Street, Banago'])
})
