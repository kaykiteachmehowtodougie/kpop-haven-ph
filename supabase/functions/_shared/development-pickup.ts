type Job = { job_id: string; lease_token: string }
type SendOutcome = 'accepted' | 'temporary_failure' | 'permanent_failure' | 'ambiguous'
type Evidence = 'delivered' | 'permanent_failure'
type GetEnv = (name: string) => string | undefined
type Rpc = (name: string, args: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>

const bytes = new TextEncoder()
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const testAddress = /^[a-z0-9._+-]+@(?:[a-z0-9-]+\.)*example\.invalid$/
const secretFormat = /^[A-Za-z0-9_-]{32,128}$/

function reply(status: number, code: string, processed?: number) {
  return Response.json({ code, ...(processed === undefined ? {} : { processed }) }, { status })
}

async function hmac(secret: string) {
  return crypto.subtle.importKey('raw', bytes.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

async function schedulerAuthorized(request: Request, secret: string) {
  const supplied = request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{32,128})$/)?.[1]
  if (!supplied) return false
  const key = await hmac(secret)
  const challenge = bytes.encode('kph-development-pickup-scheduler')
  const tag = await crypto.subtle.sign('HMAC', await hmac(supplied), challenge)
  return crypto.subtle.verify('HMAC', key, tag, challenge)
}

export function pickupEmailHandler(settings: {
  schedulerSecret: string
  destination: string
  rpc: Rpc
  send: (input: { to: string; idempotencyKey: string }) => Promise<SendOutcome>
}) {
  return async (request: Request) => {
    if (request.method !== 'POST') return reply(405, 'method')
    if (!secretFormat.test(settings.schedulerSecret) || !testAddress.test(settings.destination)) return reply(503, 'unconfigured')
    if (!await schedulerAuthorized(request, settings.schedulerSecret)) return reply(401, 'unauthorized')

    const budget = AbortSignal.timeout(25_000)
    let processed = 0
    let run: string | undefined
    let failure: string | undefined
    try {
      const started = await settings.rpc('begin_development_pickup_run', {}, budget)
      if (started === null) return reply(200, 'paused_or_unavailable', 0)
      if (typeof started !== 'string' || !uuid.test(started)) return reply(503, 'worker_unavailable', 0)
      run = started
      while (processed < 5 && !budget.aborted) {
        const job = (await settings.rpc('claim_development_pickup_email', {}, budget) as Job[])[0]
        if (!job) break
        if (!uuid.test(job.job_id) || !uuid.test(job.lease_token)) throw new Error('Invalid job identity')
        const outcome = await settings.send({ to: settings.destination, idempotencyKey: job.job_id })
          .catch(() => 'ambiguous' as const)
        processed++
        const finished = await settings.rpc('finish_development_pickup_send', {
          p_job: job.job_id, p_token: job.lease_token, p_outcome: outcome,
        }, budget)
        if (finished !== true) { failure = 'dispatch_unconfirmed'; break }
      }
      if (budget.aborted) failure ??= 'worker_unavailable'
    } catch {
      failure = 'worker_unavailable'
    }
    if (run) {
      try {
        const recorded = await settings.rpc('finish_development_pickup_run', {
          p_run: run, p_outcome: failure ? 'failed' : 'completed', p_processed: processed,
        }, AbortSignal.timeout(4000))
        if (recorded !== true) failure ??= 'run_unconfirmed'
      } catch { failure ??= 'run_unconfirmed' }
    }
    return failure ? reply(503, failure, processed) : reply(200, 'processed', processed)
  }
}

async function smallBody(request: Request) {
  const reader = request.body?.getReader()
  const buffer = new Uint8Array(1024)
  let length = 0
  if (!reader) return null
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return buffer.subarray(0, length)
      if (length + value.length > buffer.length) {
        await reader.cancel()
        return null
      }
      buffer.set(value, length)
      length += value.length
    }
  } finally { reader.releaseLock() }
}

export function pickupEvidenceHandler(settings: { evidenceSecret: string; rpc: Rpc; now?: () => number }) {
  return async (request: Request) => {
    if (request.method !== 'POST') return reply(405, 'method')
    if (!secretFormat.test(settings.evidenceSecret)) return reply(503, 'unconfigured')
    const timestamp = request.headers.get('x-kph-timestamp') ?? ''
    const signature = request.headers.get('x-kph-signature') ?? ''
    const now = Math.floor((settings.now?.() ?? Date.now()) / 1000)
    if (!/^\d{10}$/.test(timestamp) || Math.abs(now - Number(timestamp)) > 300 || !/^[0-9a-f]{64}$/.test(signature)) {
      return reply(401, 'unauthorized')
    }
    try {
      const body = await smallBody(request)
      if (!body) return reply(400, 'invalid_event')
      const prefix = bytes.encode(`kph-pickup-fixture-v1.${timestamp}.`)
      const signed = new Uint8Array(prefix.length + body.length)
      signed.set(prefix)
      signed.set(body, prefix.length)
      const signatureBytes = Uint8Array.from(signature.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16))
      if (!await crypto.subtle.verify('HMAC', await hmac(settings.evidenceSecret), signatureBytes, signed)) {
        return reply(401, 'unauthorized')
      }
      let event: { id?: string; messageId?: string; evidence?: Evidence } | null
      try { event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) } catch { return reply(400, 'invalid_event') }
      if (!event || typeof event.id !== 'string' || typeof event.messageId !== 'string' || !uuid.test(event.id) || !uuid.test(event.messageId)
        || (event.evidence !== 'delivered' && event.evidence !== 'permanent_failure')) return reply(400, 'invalid_event')
      const recorded = await settings.rpc('record_development_pickup_evidence', {
        p_event: event.id, p_message: event.messageId, p_evidence: event.evidence,
      }, AbortSignal.timeout(5000))
      return recorded === true ? reply(200, 'recorded') : reply(409, 'unmatched_event')
    } catch { return reply(503, 'evidence_unavailable') }
  }
}

export function developmentPickupConfig(env: GetEnv) {
  const url = env('SUPABASE_URL') ?? ''
  const trusted = env('KPH_NOTIFICATION_APPROVED_SUPABASE_URL') ?? ''
  const key = env('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  const schedulerSecret = env('KPH_NOTIFICATION_SCHEDULER_SECRET') ?? ''
  const evidenceSecret = env('KPH_NOTIFICATION_EVIDENCE_SECRET') ?? ''
  const destination = env('KPH_NOTIFICATION_TEST_RECIPIENT') ?? ''
  if (env('KPH_NOTIFICATION_MODE') !== 'development-simulated' || !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)
    || url !== trusted || !key || schedulerSecret === evidenceSecret || !secretFormat.test(schedulerSecret)
    || !secretFormat.test(evidenceSecret) || !testAddress.test(destination)) return null

  const rpc: Rpc = async (name, args, signal) => {
    const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify(args), signal,
    })
    if (!response.ok) throw new Error('Database operation unavailable')
    return response.json()
  }
  return { schedulerSecret, evidenceSecret, destination, rpc }
}
