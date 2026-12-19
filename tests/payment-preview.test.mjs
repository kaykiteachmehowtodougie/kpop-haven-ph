import assert from 'node:assert/strict'
import test from 'node:test'
import { additionalPaymentPeriodMs, paymentAmounts } from '../src/features/payment-preview/discrepancy.ts'
import {
  blankProof, evidenceLimit, inspectPaymentEvidence, normalizeReference, proofIssues, rejectionReasons,
  transactionInstant,
} from '../src/features/payment-preview/model.ts'
import {
  createPaymentPreview, emptyQueueFilters, filterQueue, paymentAdmin, paymentCustomer, paymentStaff,
} from '../src/features/payment-preview/service.ts'

const now = new Date('2026-12-16T04:00:00Z')
const fresh = () => createPaymentPreview(() => now, async () => {})
const pdf = () => new File(['%PDF-1.4\nFictional receipt only'], 'fictional.pdf', { type: 'application/pdf' })
const draft = overrides => ({
  method: 'maya', reference: 'DEMO-NEW-REF', sender: 'Demo Sender', amount: '840.00',
  transferredAt: '2026-12-16T10:00', remarks: '', file: pdf(), ...overrides,
})
const receipt = (overrides = {}) => ({ kind: 'receipt', confirmed: true, confirmedAmount: '840.00', reviewedRisk: false, ...overrides })
const own = async (preview, id) => (await preview.customerCases(paymentCustomer)).find(order => order.id === id)

test('payment proof requires method, reference, fictional sender, amount, Manila time and evidence', () => {
  const order = { placedAt: '2026-12-13T00:00:00Z' }
  assert.deepEqual(Object.keys(proofIssues(blankProof, order, ['maya'], now)),
    ['method','reference','sender','amount','transferredAt','file'])
  assert.deepEqual(proofIssues(draft(), order, ['maya'], now), {})
  assert.ok(proofIssues(draft(), order, [], now).method)
  for (const amount of ['0', '-10', '1.001', '1e2', '1,200', '99999999999999999']) {
    assert.ok(proofIssues(draft({ amount }), order, ['maya'], now).amount, amount)
  }
  assert.equal(transactionInstant('2026-12-16T10:00').toISOString(), '2026-12-16T02:00:00.000Z')
  for (const transferredAt of ['2026-02-30T10:00', '2026-12-16T24:00', '2026-12-16T12:01', '2026-12-12T00:00']) {
    assert.ok(proofIssues(draft({ transferredAt }), order, ['maya'], now).transferredAt, transferredAt)
  }
})

test('evidence validation rejects unsupported files, false headers and bytes above the preview limit', async () => {
  assert.equal((await inspectPaymentEvidence(pdf())).kind, 'pdf')
  await assert.rejects(inspectPaymentEvidence(new File(['%PDF-1.4'], 'fake.png', { type: 'image/png' })), /contents/)
  await assert.rejects(inspectPaymentEvidence(new File(['%PDF-1.4'], 'fake.pdf', { type: 'image/png' })), /type does not match/)
  await assert.rejects(inspectPaymentEvidence(new File(['test'], 'fake.webp')), /JPEG, PNG or PDF/)
  await assert.rejects(inspectPaymentEvidence({ name: 'big.pdf', size: evidenceLimit + 1 }), /5 MB/)
})

test('possible duplicate detection crosses branches but masks other orders from Staff and customers', async () => {
  const preview = fresh()
  assert.equal(normalizeReference('  ｄｅｍｏ -match a  '), 'DEMOMATCHA')
  const admin = await preview.queue(paymentAdmin)
  assert.equal(admin.filter(row => row.risk === 'possible-reuse').length, 2)
  const staff = await preview.queue(paymentStaff)
  assert.deepEqual(staff.map(row => [row.orderId,row.risk]), [['PAY-DEMO-101','possible-reuse']])
  assert.equal(await preview.reviewCase(paymentStaff, 'PAY-DEMO-102'), null)
  assert.equal(await preview.evidence(paymentStaff, 'PAY-DEMO-102', 'PROOF-2'), null)
  const visible = await own(preview, 'PAY-DEMO-101')
  assert.doesNotMatch(JSON.stringify(visible), /Bacolod|possible-reuse|PAY-DEMO-102/)
  assert.equal(await preview.evidence(paymentCustomer, 'PAY-DEMO-102', 'PROOF-2'), null)
})

test('legitimate same-order resubmission keeps evidence, configuration version and earlier history', async () => {
  const preview = fresh()
  const first = await preview.submit(paymentCustomer, 'PAY-DEMO-103', draft())
  const second = await preview.submit(paymentCustomer, 'PAY-DEMO-103', draft({ reference: ' demo new ref ' }))
  const reviewed = await preview.reviewCase(paymentStaff, 'PAY-DEMO-103')
  assert.deepEqual(reviewed.submissions.map(row => row.id), [first.id,second.id])
  assert.equal(reviewed.submissions.at(-1).risk, 'resubmission')
  assert.equal(reviewed.submissions.at(-1).accountVersion, 1)
  assert.equal((await preview.evidence(paymentCustomer, 'PAY-DEMO-103', first.id)).name, 'fictional.pdf')
  await assert.rejects(preview.decide(paymentAdmin, 'PAY-DEMO-103', first.id, receipt()), /latest unreviewed/)
})

test('structured rejection requires an explanation for Other and preserves customer-visible and internal history', async () => {
  const preview = fresh()
  const proof = await preview.submit(paymentCustomer, 'PAY-DEMO-103', draft())
  await preview.addRemark(paymentStaff, 'PAY-DEMO-103', proof.id, 'Private branch observation')
  const action = { kind: 'reject', reason: rejectionReasons.at(-1), explanation: '', staffRemark: 'Private Admin note' }
  await assert.rejects(preview.decide(paymentAdmin, 'PAY-DEMO-103', proof.id, action), /explanation/)
  await preview.decide(paymentAdmin, 'PAY-DEMO-103', proof.id, { ...action, explanation: 'Provide a clearer fictional receipt.' })
  await preview.submit(paymentCustomer, 'PAY-DEMO-103', draft())
  const visible = await own(preview, 'PAY-DEMO-103')
  assert.deepEqual(visible.submissions.map(row => row.status), ['rejected','pending'])
  assert.equal(visible.submissions[0].decision.explanation, 'Provide a clearer fictional receipt.')
  assert.doesNotMatch(JSON.stringify(visible), /Private branch observation|Private Admin note/)
  const review = await preview.reviewCase(paymentStaff, 'PAY-DEMO-103')
  assert.deepEqual(review.submissions[0].staffRemarks.map(r => r.author), ['Demo Talisay Staff','Demo Administrator'])
})

test('receipt decisions require explicit Admin verification and distinguish mismatches without settlement', async () => {
  for (const [amount, status] of [['830','underpayment'],['840','approved'],['850','overpayment']]) {
    const preview = fresh()
    const proof = await preview.submit(paymentCustomer, 'PAY-DEMO-103', draft({ amount }))
    await assert.rejects(preview.decide(paymentStaff, 'PAY-DEMO-103', proof.id, receipt()), /Administrator/)
    await assert.rejects(preview.decide(paymentAdmin, 'PAY-DEMO-103', proof.id, receipt({ confirmed:false })), /Manually confirm/)
    await assert.rejects(preview.decide(paymentAdmin, 'PAY-DEMO-103', proof.id, receipt({ confirmedAmount:'10' })), /match this evidence/)
    await preview.decide(paymentAdmin, 'PAY-DEMO-103', proof.id, receipt({ confirmedAmount:amount }))
    const result = await own(preview, 'PAY-DEMO-103')
    assert.equal(result.expected, 84000)
    assert.equal(result.submissions[0].status, status)
    assert.equal(Object.hasOwn(result, 'payment_status'), false)
    if (status !== 'underpayment') await assert.rejects(preview.submit(paymentCustomer, 'PAY-DEMO-103', draft()), /changed/)
  }
})

test('duplicate receipt decisions require an Admin risk check and cannot both confirm the reference', async () => {
  const preview = fresh()
  await assert.rejects(preview.decide(paymentAdmin, 'PAY-DEMO-101', 'PROOF-1', receipt({ confirmedAmount:'1250' })), /reference reuse/)
  const results = await Promise.allSettled([
    preview.decide(paymentAdmin, 'PAY-DEMO-101', 'PROOF-1', receipt({ confirmedAmount:'1250', reviewedRisk:true })),
    preview.decide(paymentAdmin, 'PAY-DEMO-102', 'PROOF-2', receipt({ confirmedAmount:'1100', reviewedRisk:true })),
  ])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.match(results.find(result => result.status === 'rejected').reason.message, /already associated/)
})

test('configuration is Admin-only, rejects real-looking destinations and keeps version history', async () => {
  const preview = fresh()
  const update = { enabled: false, label:'Demo Secondary Desk', destination:'DEMO-SECONDARY-DESK', instructions:'Fictional example only.' }
  await assert.rejects(preview.configuration(paymentStaff), /Administrator/)
  await assert.rejects(preview.saveAccount(paymentCustomer, 'gcash', update), /Administrator/)
  await assert.rejects(preview.saveAccount(paymentAdmin, 'gcash', { ...update, destination:'09170000000' }), /fictional destination/)
  await preview.saveAccount(paymentAdmin, 'gcash', update)
  assert.equal((await preview.paymentOptions(paymentCustomer)).some(option => option.method === 'gcash'), false)
  assert.deepEqual((await preview.configuration(paymentAdmin))[0].versions.map(row => row.version), [1, 2])
  assert.equal((await preview.reviewCase(paymentAdmin, 'PAY-DEMO-101')).submissions[0].destination, 'DEMO-GCASH-DESK')
})

test('queue filters combine on visible rows using Manila submission dates', async () => {
  const rows = await fresh().queue(paymentAdmin)
  const filter = { ...emptyQueueFilters, search:'demo match', branch:'Talisay', method:'gcash', date:'2026-12-15', status:'pending' }
  assert.deepEqual(filterQueue(rows,filter).map(row => row.orderId), ['PAY-DEMO-101'])
  assert.deepEqual(filterQueue(rows,{...filter,date:'2026-12-16'}), [])
})

const sample = 'PAY-DEMO-103'
const ownerCase = preview => own(preview, sample)
const withClock = () => {
  let time = now.getTime()
  return { preview: createPaymentPreview(() => new Date(time), async () => {}), advance: ms => { time += ms } }
}
const submit = (preview, amount, reference, id = sample) => preview.submit(paymentCustomer, id, draft({ amount, reference }))
const confirm = (preview, proof, confirmedAmount, id = sample) =>
  preview.decide(paymentAdmin, id, proof.id, receipt({ confirmedAmount }))
const disposition = (preview, action, viewer = paymentAdmin) => preview.manageDiscrepancy(viewer, sample, action)
const rejectEvidence = { kind: 'reject', reason: 'Payment not received', explanation: 'Check the sample transaction.', staffRemark: 'Private sample note.' }

test('centavo totals separate applied money, balance, and excess', () => {
  assert.deepEqual(paymentAmounts(91, 91), { expected:91, verified:91, applied:91, outstanding:0, excess:0, classification:'exact' })
  assert.deepEqual(paymentAmounts(91, 90), { expected:91, verified:90, applied:90, outstanding:1, excess:0, classification:'underpayment' })
  assert.deepEqual(paymentAmounts(91, 92), { expected:91, verified:92, applied:91, outstanding:0, excess:1, classification:'overpayment' })
  assert.throws(() => paymentAmounts(91, Number.MAX_SAFE_INTEGER + 1), /centavo range/)
})

test('only verified receipts count across multiple supplements, and the last centavo clears the outstanding balance', async () => {
  const preview = fresh()
  const first = await submit(preview, '100.01', 'DEMO FIRST')
  assert.equal((await ownerCase(preview)).payment.verified, 0)
  assert.equal((await ownerCase(preview)).payment.classification, 'unverified')
  await confirm(preview, first, '100.01')
  const { deadline } = (await ownerCase(preview)).payment
  const rejected = await submit(preview, '10.00', 'DEMO REJECT')
  await preview.decide(paymentAdmin, sample, rejected.id, rejectEvidence)
  const second = await submit(preview, '739.98', 'DEMO SECOND')
  let payment = (await ownerCase(preview)).payment
  assert.deepEqual([payment.verified, payment.outstanding, payment.clearanceEligible], [10001, 73999, false])
  await confirm(preview, second, '739.98')
  payment = (await ownerCase(preview)).payment
  assert.deepEqual([payment.verified, payment.outstanding, payment.deadline], [83999, 1, deadline])
  const third = await submit(preview, '0.01', 'DEMO THIRD')
  await confirm(preview, third, '0.01')
  const result = await ownerCase(preview)
  assert.deepEqual(result.submissions.map(row => [row.status,row.supplementary]),
    [['underpayment',false],['rejected',true],['underpayment',true],['approved',true]])
  assert.deepEqual([result.payment.verified, result.payment.outstanding, result.payment.status, result.payment.clearanceEligible], [84000, 0, 'settled', true])
  await assert.rejects(confirm(preview, third, '0.01'), /latest unreviewed/)
})

test('the same reference cannot allocate a second receipt to the same payment', async () => {
  const preview = fresh()
  await confirm(preview, await submit(preview, '300', 'DEMO DUPLICATE'), '300')
  const duplicate = await submit(preview, '300', 'demo-duplicate')
  await assert.rejects(confirm(preview, duplicate, '300'), /already associated/)
  assert.deepEqual([(await ownerCase(preview)).payment.verified, (await ownerCase(preview)).payment.outstanding], [30000, 54000])
})

test('24 hours starts from the simulated notice, and existing evidence suspends expiry at the boundary until review', async () => {
  const { preview, advance } = withClock()
  await confirm(preview, await submit(preview, '100', 'DEMO FIRST'),'100')
  let result = await ownerCase(preview)
  assert.equal(result.events[0].at, now.toISOString())
  assert.equal(Date.parse(result.payment.deadline) - Date.parse(result.events[0].at), additionalPaymentPeriodMs)
  advance(additionalPaymentPeriodMs - 1)
  const pending = await submit(preview, '200', 'DEMO BEFORE')
  advance(1)
  result = await ownerCase(preview)
  assert.deepEqual([result.payment.status, result.payment.verificationHold, result.payment.clearanceEligible], ['reviewing', true, false])
  await assert.rejects(submit(preview, '300', 'DEMO TOO LATE'), /deadline/)
  await preview.decide(paymentAdmin, sample, pending.id, rejectEvidence)
  result = await ownerCase(preview)
  assert.deepEqual([result.payment.status, result.payment.verified, result.payment.outstanding], ['expired', 10000, 74000])
  await assert.rejects(submit(preview, '300', 'DEMO EXPIRED'), /deadline/)
})

test('extension and expired exception review require Admin, preserve funds and enforce the new deadline', async () => {
  const { preview, advance } = withClock()
  await confirm(preview, await submit(preview, '100', 'DEMO FIRST'),'100')
  const extension = { kind:'extend', deadline:'2026-12-17T13:00', reason:'Private approval basis' }
  await assert.rejects(disposition(preview, extension, paymentStaff), /Administrator/)
  await assert.rejects(disposition(preview, { ...extension, deadline:'2026-12-17T12:00' }), /later/)
  await assert.rejects(disposition(preview, { ...extension, reason:'' }), /reason/)
  const referral = { kind:'refer', reason:'Private refund review' }
  await assert.rejects(disposition(preview, referral), /expired/)
  advance(additionalPaymentPeriodMs)
  await disposition(preview, referral)
  await assert.rejects(disposition(preview, referral), /already/)
  await disposition(preview, extension)
  const ownerView = await ownerCase(preview)
  assert.equal(ownerView.payment.status, 'awaiting')
  assert.equal(ownerView.payment.verified, 10000)
  assert.doesNotMatch(JSON.stringify(ownerView), /Private approval basis|Private refund review/)
  const staffView = await preview.reviewCase(paymentStaff, sample)
  assert.equal(staffView.events.at(-1).reason, extension.reason)
  assert.equal(staffView.events.at(-1).actor, 'Demo Administrator')
  advance(3600000)
  assert.equal((await ownerCase(preview)).payment.status, 'expired')
})

test('a timely supplementary proof can settle after the deadline while it is protected for review', async () => {
  const { preview, advance } = withClock()
  await confirm(preview, await submit(preview, '100', 'DEMO FIRST'),'100')
  advance(additionalPaymentPeriodMs - 1)
  const timely = await submit(preview, '740', 'DEMO TIMELY')
  advance(60_000)
  assert.equal((await ownerCase(preview)).payment.status, 'reviewing')
  await confirm(preview, timely, '740')
  const { payment } = await ownerCase(preview)
  assert.deepEqual([payment.status,payment.verified,payment.clearanceEligible], ['settled',84000,true])
})

test('a supplementary receipt can create excess, and refund resolution requires approval and original-method evidence', async () => {
  const preview = fresh()
  await confirm(preview, await submit(preview, '100.01','DEMO FIRST'),'100.01')
  await confirm(preview, await submit(preview, '740','DEMO EXCESS'),'740')
  const approval = { kind:'approve' }
  const request = { kind:'request', preference:'refund' }
  const completion = { kind:'complete', refundReference:'DEMO-REFUND-ABC', originalMethodConfirmed:true }
  let result = await ownerCase(preview)
  assert.deepEqual([result.payment.verified,result.payment.applied,result.payment.excess,result.payment.status,result.payment.clearanceEligible],
    [84001,84000,1,'preference',false])
  await assert.rejects(disposition(preview, completion), /approved/)
  await assert.rejects(disposition(preview, request, paymentStaff), /customer/)
  await disposition(preview, request, paymentCustomer)
  assert.equal((await ownerCase(preview)).payment.status, 'approval')
  await assert.rejects(disposition(preview, approval, paymentStaff), /Administrator/)
  await assert.rejects(disposition(preview, approval, paymentCustomer), /Administrator/)
  await disposition(preview, approval)
  assert.equal((await ownerCase(preview)).payment.clearanceEligible, false)
  await assert.rejects(disposition(preview, { ...completion, refundReference:'' }), /evidence/)
  await assert.rejects(disposition(preview, { ...completion, originalMethodConfirmed:false }), /original payment method/)
  await disposition(preview, completion)
  await assert.rejects(disposition(preview, completion), /approved/)
  result = await ownerCase(preview)
  assert.deepEqual([result.payment.status,result.payment.excess,result.payment.clearanceEligible], ['completed',1,true])
  assert.doesNotMatch(JSON.stringify(result), /DEMO-REFUND-ABC/)
  assert.equal((await preview.reviewCase(paymentAdmin,sample)).events.at(-1).refundReference, 'DEMO-REFUND-ABC')
})

test('rejected disposition preserves history and the customer can request simulated credit without wallet issuance', async () => {
  const preview = fresh()
  await confirm(preview, await submit(preview, '850','DEMO EXCESS'),'850')
  await disposition(preview, { kind:'request', preference:'refund' }, paymentCustomer)
  await disposition(preview, { kind:'reject', reason:'Use a different fictional resolution.' })
  assert.equal((await ownerCase(preview)).payment.status, 'preference')
  await disposition(preview, { kind:'request', preference:'credit' }, paymentCustomer)
  await disposition(preview, { kind:'approve' })
  await disposition(preview, { kind:'complete', refundReference:'', originalMethodConfirmed:false })
  const result = await ownerCase(preview)
  assert.deepEqual(result.events.map(event => event.kind),
    ['overpayment-notified','resolution-requested','resolution-rejected','resolution-requested','resolution-approved','resolution-completed'])
  assert.equal(result.payment.excess, 1000)
  assert.doesNotMatch(JSON.stringify(result), /walletBalance|creditIssued/)
})

test('discrepancy queue and resolution actions respect branch and owner scope', async () => {
  const preview = fresh()
  await confirm(preview, await submit(preview, '850','DEMO EXCESS'),'850')
  await preview.decide(paymentAdmin, 'PAY-DEMO-102','PROOF-2', receipt({ confirmedAmount:'1100', reviewedRisk:true }))
  const filters = { ...emptyQueueFilters, discrepancy:'all' }
  assert.deepEqual(filterQueue(await preview.queue(paymentStaff),filters).map(row => row.orderId), [sample])
  assert.equal(await preview.reviewCase(paymentStaff,'PAY-DEMO-102'), null)
  await assert.rejects(preview.manageDiscrepancy(paymentCustomer,'PAY-DEMO-102',{kind:'request', preference:'credit'}), /unavailable/)
  assert.deepEqual((await preview.customerCases(paymentCustomer)).map(row => row.id), ['PAY-DEMO-101',sample])
})
