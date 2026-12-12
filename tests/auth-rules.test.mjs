import assert from 'node:assert/strict'
import test from 'node:test'
import { backendMode, canEnter, passwordIssue, safeReturn, validEmail } from '../src/services/auth-rules.ts'

test('backend configuration selects demo only when both values are unset', () => {
  const approvedUrl = 'https://project.example.invalid'
  assert.equal(backendMode(), 'demo')
  assert.equal(backendMode(approvedUrl, 'sb_publishable_fixture', approvedUrl), 'connected')
  assert.equal(backendMode(approvedUrl, undefined, approvedUrl), 'unavailable')
  assert.equal(backendMode('', 'sb_publishable_fixture'), 'unavailable')
  assert.equal(backendMode(approvedUrl, 'sb_publishable_fixture'), 'unavailable')
  assert.equal(backendMode(approvedUrl, 'sb_secret_fixture', approvedUrl), 'unavailable')
  assert.equal(backendMode('https://other-project.example.invalid', 'sb_publishable_fixture', approvedUrl), 'unavailable')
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
