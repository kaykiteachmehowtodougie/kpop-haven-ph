import assert from 'node:assert/strict'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { developmentPickupConfig, pickupEmailHandler, pickupEvidenceHandler } from '../supabase/functions/_shared/development-pickup.ts'

const schedulerSecret = randomBytes(32).toString('hex')
const evidenceSecret = randomBytes(32).toString('hex')
const destination = 'pickup-test@example.invalid'
const origin = 'http://localhost'
const now = Date.now()
const seconds = Math.floor(now / 1000)
const request = (secret = schedulerSecret) => new Request(origin, {
  method: 'POST', headers: { authorization: `Bearer ${secret}` }, body: JSON.stringify({ to: 'ignored@example.invalid' }),
})

function withRunTelemetry(rpc, complete = () => true) {
  return async (name, args) => {
    if (name === 'begin_development_pickup_run') return randomUUID()
    if (name === 'finish_development_pickup_run') return complete(args)
    return rpc(name, args)
  }
}

test('scheduler uses the fixed recipient and stops at five even with more work', async () => {
  const jobs = Array.from({ length: 6 }, () => ({ job_id: randomUUID(), lease_token: randomUUID() }))
  const sends = []
  const results = []
  const run = pickupEmailHandler({ schedulerSecret, destination,
    rpc: withRunTelemetry(async (name, args) => name.startsWith('claim') ? [jobs[sends.length]] : (results.push(args), true)),
    send: async (args) => (sends.push(args), 'accepted'),
  })
  assert.equal((await run(request(evidenceSecret))).status, 401)
  assert.deepEqual(await (await run(request())).json(), { code: 'processed', processed: 5 })
  assert.deepEqual(sends, jobs.slice(0, 5).map(({ job_id }) => ({ to: destination, idempotencyKey: job_id })))
  assert.deepEqual(results, jobs.slice(0, 5).map(({ job_id, lease_token }) => ({
    p_job: job_id, p_token: lease_token, p_outcome: 'accepted',
  })))
})

test('a temporary failure retains the same idempotency key and thrown sends become ambiguous', async () => {
  const jobId = randomUUID()
  const tokens = [randomUUID(), randomUUID()]
  const outcomes = []
  let currentRun = 0
  let claimed = false
  const run = pickupEmailHandler({ schedulerSecret, destination, rpc: withRunTelemetry(async (name, args) => {
    if (!name.startsWith('claim')) { outcomes.push(args); return true }
    if (claimed) return []
    claimed = true
    return [{ job_id: jobId, lease_token: tokens[currentRun] }]
  }), send: async ({ idempotencyKey }) => {
    assert.equal(idempotencyKey, jobId)
    if (currentRun === 0) return 'temporary_failure'
    throw new Error('synthetic failure content')
  } })
  assert.equal((await run(request())).status, 200)
  currentRun++
  claimed = false
  assert.equal((await run(request())).status, 200)
  assert.deepEqual(outcomes, ['temporary_failure', 'ambiguous'].map((p_outcome, i) => ({
    p_job: jobId, p_token: tokens[i], p_outcome,
  })))
})

test('a lost completion stops the run and does not submit the same send again', async () => {
  let sends = 0
  let outcome
  const run = pickupEmailHandler({ schedulerSecret, destination,
    rpc: withRunTelemetry(async (name) => name.startsWith('claim') ? [{ job_id: randomUUID(), lease_token: randomUUID() }] : false,
      ({ p_outcome, p_processed }) => (outcome = { p_outcome, p_processed }, true)),
    send: async () => (sends++, 'accepted'),
  })
  const response = await run(request())
  assert.equal(response.status, 503)
  assert.equal(sends, 1)
  assert.deepEqual(await response.json(), { code: 'dispatch_unconfirmed', processed: 1 })
  assert.deepEqual(outcome, { p_outcome: 'failed', p_processed: 1 })
})

test('paused worker cannot claim, and a pause during a run allows only the claimed job to complete', async () => {
  const calls = []
  const paused = pickupEmailHandler({ schedulerSecret, destination, rpc: async (name) => (calls.push(name), null),
    send: async () => assert.fail('Paused worker sent mail'),
  })
  assert.deepEqual(await (await paused(request())).json(), { code: 'paused_or_unavailable', processed: 0 })
  assert.deepEqual(calls, ['begin_development_pickup_run'])

  let pauseOnNextClaim = false
  const active = pickupEmailHandler({ schedulerSecret, destination,
    rpc: withRunTelemetry(async (name) => name.startsWith('claim')
      ? (pauseOnNextClaim ? [] : [{ job_id: randomUUID(), lease_token: randomUUID() }]) : true),
    send: async () => { pauseOnNextClaim = true; return 'accepted' },
  })
  assert.deepEqual(await (await active(request())).json(), { code: 'processed', processed: 1 })
})

test('signed evidence requires the exact body, fresh timestamp and independent secret', async () => {
  const entries = []
  const handle = pickupEvidenceHandler({ evidenceSecret, now: () => now, rpc: async (name, args) => {
    assert.equal(name, 'record_development_pickup_evidence')
    entries.push(args)
    return true
  } })
  const event = { id: randomUUID(), messageId: randomUUID(), evidence: 'delivered' }
  const raw = JSON.stringify(event)
  function signed(body, { timestamp = seconds, signBody = body, key = evidenceSecret } = {}) {
    return new Request(origin, { method: 'POST', body, headers: {
      'x-kph-timestamp': String(timestamp),
      'x-kph-signature': createHmac('sha256', key).update(`kph-pickup-fixture-v1.${timestamp}.${signBody}`).digest('hex'),
    } })
  }
  assert.equal((await handle(signed(raw, { timestamp: seconds - 301 }))).status, 401)
  assert.equal((await handle(signed(raw, { key: schedulerSecret }))).status, 401)
  assert.equal((await handle(signed(raw + ' ', { signBody: raw }))).status, 401)
  assert.equal((await handle(signed(JSON.stringify({ ...event, evidence: 'accepted' })))).status, 400)
  assert.equal((await handle(signed('x'.repeat(1025)))).status, 400)
  assert.equal(entries.length, 0)
  assert.equal((await handle(signed(raw))).status, 200)
  assert.deepEqual(entries, [{ p_event: event.id, p_message: event.messageId, p_evidence: 'delivered' }])
})

test('configuration fails closed for incomplete, mismatched or real-recipient settings', () => {
  const syntheticProject = 'https://' + 'a'.repeat(20) + '.supabase.co'
  const config = {
    SUPABASE_URL: syntheticProject, KPH_NOTIFICATION_APPROVED_SUPABASE_URL: syntheticProject,
    SUPABASE_SERVICE_ROLE_KEY: 'mock', KPH_NOTIFICATION_MODE: 'development-simulated',
    KPH_NOTIFICATION_SCHEDULER_SECRET: schedulerSecret, KPH_NOTIFICATION_EVIDENCE_SECRET: evidenceSecret,
    KPH_NOTIFICATION_TEST_RECIPIENT: destination,
  }
  const read = (overrides) => developmentPickupConfig((name) => ({ ...config, ...overrides })[name])
  assert.ok(read())
  assert.equal(read({ KPH_NOTIFICATION_TEST_RECIPIENT: 'test@example.com' }), null)
  assert.equal(read({ KPH_NOTIFICATION_MODE: undefined }), null)
  assert.equal(read({ KPH_NOTIFICATION_APPROVED_SUPABASE_URL: 'http://localhost' }), null)
  assert.equal(read({ KPH_NOTIFICATION_EVIDENCE_SECRET: schedulerSecret }), null)
})
