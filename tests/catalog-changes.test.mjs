import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { announceCatalogChange, watchCatalogChanges } from '../src/services/catalog-changes.ts'

test('catalog refresh carries no product, account or stock data', async t => {
  const channel = new BroadcastChannel('kph:catalog-changed')
  t.after(() => channel.close())
  const event = once(channel, 'message', { signal: AbortSignal.timeout(3000) })
  announceCatalogChange()
  const [message] = await event
  assert.equal(message.data, 'refresh')
})

test('only refresh messages trigger storefront reads and disposal stops the listener', { timeout: 3000 }, async t => {
  const channel = new BroadcastChannel('kph:catalog-changed')
  t.after(() => channel.close())
  const received = Promise.withResolvers()
  let count = 0
  const stop = watchCatalogChanges(() => {
    count++
    received.resolve()
  })
  t.after(stop)
  channel.postMessage('ignored')
  channel.postMessage('refresh')
  await received.promise
  stop()
  channel.postMessage('refresh')
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(count, 1)
})
