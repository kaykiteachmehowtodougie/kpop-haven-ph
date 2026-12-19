import test from 'node:test'
import assert from 'node:assert/strict'
import { integrationHealth } from '../scripts/integration-health.mjs'

const approvedOrigin = 'https://staging.example.invalid'
const configuration = { mode: 'connected', environment: 'staging', key: 'sb_publishable_fixture', url: approvedOrigin }
const client = {
  supabaseUrl: approvedOrigin,
  auth: { getUser: async () => ({ data: { user: { id: 'private-fixture' } } }) },
  rpc: name => ({ abortSignal: async () => name.includes('inventory')
    ? { error: new Error('private-detail') } : { data: [] } }),
}
test('configuration alone gives no connectivity or tenant evidence', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('unreachable') })
  const missing = await integrationHealth({ client, configuration, approvedOrigin: 'wrong' })
  assert.equal(missing.endpoint, 'untested')
  const report = await integrationHealth({ client, configuration, approvedOrigin })
  assert.equal(report.endpoint, 'unreachable')
  assert.equal(report.authentication, 'untested')
  assert.equal(report.tenant, 'unverified')
})
test('read checks are independent and incomplete scope proof fails closed', async t => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true }))
  const report = await integrationHealth({ client, configuration, approvedOrigin,
    scopeProbe: async () => ({ authorizedStoreRead: true }) })
  assert.deepEqual(report, { configuration: 'present', endpoint: 'reachable', authentication: 'passed',
    catalog: 'passed', inventory: 'failed', orders: 'passed', tenant: 'failed' })
  assert.equal(JSON.stringify(report).includes('private'), false)
})
