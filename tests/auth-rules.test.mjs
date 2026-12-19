import assert from 'node:assert/strict'
import test from 'node:test'
import { accountRole, assertPublicBuildEnvironment, canEnter, passwordIssue, resolveBackendConfiguration, safeReturn, validEmail } from '../src/services/auth-rules.ts'

const local = 'http://localhost:5177'
// URL syntax fixture only. These values are never used for a network request.
const endpoint = 'https://' + 'fixtureproject'.concat('.supabase.co')
const configuration = (origin = local, environment = 'development') => ({ url: endpoint,
  approvedUrl: endpoint, key: 'sb_publishable_fixture', environment, callback: origin + '/auth/callback' })

test('a build rejects server credentials and credential-bearing URLs before bundling', () => {
  assert.doesNotThrow(() => assertPublicBuildEnvironment({ VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture' }))
  for (const values of [
    { VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_fixture' }, { VITE_DATABASE_PASSWORD: 'fixture' },
    { VITE_SUPABASE_URL: endpoint.replace('://', '://fixture-user@') },
  ]) {
    assert.throws(() => assertPublicBuildEnvironment(values), /Unsafe public build setting: VITE_/)
  }
})

test('public backend settings require an exact approved project and a publishable key', () => {
  assert.equal(resolveBackendConfiguration({}, local).mode, 'demo')
  assert.equal(resolveBackendConfiguration({}, 'https://store.example.invalid').mode, 'unavailable')
  assert.equal(resolveBackendConfiguration(configuration(), local).mode, 'connected')
  for (const change of [{ environment: '' }, { key: '' }, { key: 'sb_secret_fixture' }, { approvedUrl: '' },
    { url: endpoint.replace('fixtureproject', 'unapproved') }, { url: endpoint + '/', approvedUrl: endpoint + '/' },
    { url: endpoint.replace('://', '://user@'), approvedUrl: endpoint.replace('://', '://user@') }]) {
    assert.equal(resolveBackendConfiguration({ ...configuration(), ...change }, local).mode, 'unavailable')
  }
})

test('configured callbacks must match the exact browser origin and fixed callback path', () => {
  const staging = 'https://staging.example.invalid'
  const production = 'https://store.example.invalid'
  assert.equal(resolveBackendConfiguration(configuration(staging, 'staging'), staging).environment, 'staging')
  assert.equal(resolveBackendConfiguration(configuration(production, 'production'), production).environment, 'production')
  assert.equal(resolveBackendConfiguration(configuration(local, 'production'), local).mode, 'unavailable')
  for (const callback of [local + '/auth/callback?next=/account', local + '/auth/callback#', local + '/auth/callback/',
    'http://localhost:5199/auth/callback', 'https://other.example.invalid/auth/callback', local + '/login']) {
    assert.equal(resolveBackendConfiguration({ ...configuration(), callback }, local).mode, 'unavailable')
  }
  const insecure = 'http://store.example.invalid'
  assert.equal(resolveBackendConfiguration(configuration(insecure, 'staging'), insecure).mode, 'unavailable')
})

test('login redirects stay on allowlisted routes for the matching surface', () => {
  assert.equal(safeReturn('/checkout'), '/checkout')
  assert.equal(safeReturn('/admin/orders?order=sample', true), '/admin/orders?order=sample')
  assert.equal(safeReturn('/admin/orders'), '/account')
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

test('an internal demo request never degrades to ordinary offline login', () => {
  assert.equal(resolveBackendConfiguration({ internalDemo: true }, local).mode, 'unavailable')
  assert.equal(resolveBackendConfiguration({ ...configuration(), internalDemo: true }, local).mode, 'connected')
  assert.equal(resolveBackendConfiguration({ ...configuration(local, 'staging'), internalDemo: true }, local).mode, 'unavailable')
  for (const name of Object.keys(configuration())) {
    assert.equal(resolveBackendConfiguration({ [name]: configuration()[name] }, local).mode, 'unavailable')
  }
})

test('only assigned Staff may enter the connected workspace', () => {
  for (const scope of [null, undefined, [], 'bacolod', [''], [null], ['silay', 'unknown']]) {
    assert.equal(canEnter(accountRole('staff', scope), true), false)
  }
  for (const scope of [['bacolod'], ['silay'], ['talisay'], ['bacolod', 'silay']]) {
    assert.equal(accountRole('staff', scope), 'staff')
  }
  assert.equal(accountRole('admin', []), 'admin')
})

test('a known branch cannot elevate a disabled, unverified or unsupported principal', () => {
  for (const role of ['restricted', 'unverified', 'manager', 'ADMIN', null, undefined]) {
    const resolved = accountRole(role, ['bacolod'])
    assert.equal(canEnter(resolved, true), false)
    assert.equal(canEnter(resolved, false), false)
  }
  assert.equal(accountRole('manager', ['silay']), null)
  assert.equal(canEnter(accountRole('customer', []), true), false)
})
