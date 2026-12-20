import assert from 'node:assert/strict'
import test from 'node:test'
import { assertPublicBuildEnvironment, canEnter, passwordIssue, resolveBackendConfiguration, safeReturn, validEmail } from '../src/services/auth-rules.ts'

const local = 'http://localhost:5177'
// URL syntax fixture only. These values are never used for a network request.
const endpoint = 'https://' + 'fixtureproject'.concat('.supabase.co')
const configuration = () => ({ url: endpoint, key: 'sb_publishable_fixture' })

test('a build rejects server credentials and credential-bearing URLs before bundling', () => {
  assert.doesNotThrow(() => assertPublicBuildEnvironment({ VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture' }))
  for (const values of [
    { VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_fixture' }, { VITE_DATABASE_PASSWORD: 'fixture' },
    { VITE_SUPABASE_URL: endpoint.replace('://', '://fixture-user@') },
  ]) {
    assert.throws(() => assertPublicBuildEnvironment(values), /Unsafe public build setting: VITE_/)
  }
})

test('only a Supabase URL and a publishable key are needed to connect', () => {
  assert.equal(resolveBackendConfiguration({}, local).mode, 'unavailable')
  const connected = resolveBackendConfiguration(configuration(), local)
  assert.equal(connected.mode, 'connected')
  assert.equal(connected.callback, local + '/auth/callback')
  assert.equal(resolveBackendConfiguration({ ...configuration(), url: endpoint + '/' }, local).url, endpoint)
  for (const change of [{ url: '' }, { key: '' }, { key: 'sb_secret_fixture' }, { url: 'https://example.invalid' },
    { url: endpoint.replace('://', '://user@') }, { url: endpoint + '/rest' }]) {
    assert.equal(resolveBackendConfiguration({ ...configuration(), ...change }, local).mode, 'unavailable')
  }
  assert.equal(resolveBackendConfiguration(configuration(), 'http://store.example.invalid').mode, 'unavailable')
})

test('login redirects stay on allowlisted routes for the matching surface', () => {
  assert.equal(safeReturn('/checkout'), '/checkout')
  assert.equal(safeReturn('/admin/orders?order=sample', true), '/admin/orders?order=sample')
  assert.equal(safeReturn('/admin/orders'), '/account')
  assert.equal(safeReturn('/products/sample-1'), '/products/sample-1')
  assert.equal(safeReturn('/products/a/b'), '/account')
  assert.equal(safeReturn('/account', true), '/admin')
  for (const invalid of ['//example.com', 'https://example.com', '/\\example.com', '/login?next=/checkout', '/%2fexample.com']) {
    assert.equal(safeReturn(invalid), '/account')
  }
})

test('customer registration and recovery enforce email and password form constraints', () => {
  assert.ok(validEmail('fixture@example.invalid'))
  assert.ok(!validEmail('invalid'))
  assert.ok(passwordIssue('short', 'short'))
  assert.ok(passwordIssue('fixture-password', 'different-password'))
  assert.ok(passwordIssue('🙂'.repeat(19), '🙂'.repeat(19)))
  assert.equal(passwordIssue('fixture-password', 'fixture-password'), '')
})

test('workspace access requires a resolved staff or administrator role', () => {
  assert.ok(canEnter('staff', true))
  assert.ok(canEnter('admin', true))
  assert.ok(canEnter('customer', false))
  assert.ok(!canEnter('customer', true))
  assert.ok(!canEnter('restricted', true))
  assert.ok(!canEnter('unverified', false))
})
