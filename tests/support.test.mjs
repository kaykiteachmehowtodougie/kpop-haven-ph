import assert from 'node:assert/strict'
import test from 'node:test'

test('operator assignment maintains FIFO and keeps reasons branch-scoped and private', async () => {
  const preview = createSupportPreview(undefined, undefined, async () => {})
  const fifo = (await preview.list(previewAdmin)).map(row => row.id)
  await assert.rejects(preview.assignOperator(previewStaff, 'DEMO-001', 'demo-Silay-relief', 'Cross-branch'), /eligible operator/)
  await assert.rejects(preview.assignOperator(previewStaff, 'DEMO-002', 'demo-admin', 'Cross-branch ticket'), /unavailable/)
  await assert.rejects(preview.assignOperator(previewCustomer, 'DEMO-001', 'demo-admin', 'Customer override'), /unavailable/)
  await assert.rejects(preview.assignOperator(previewStaff, 'DEMO-001', 'demo-Talisay-relief', ' '), /reason/)
  await preview.assignOperator(previewStaff, 'DEMO-001', 'demo-Talisay-relief', 'Fictional relief coverage')
  await preview.assignOperator(previewAdmin, 'DEMO-001', 'demo-admin', 'Fictional admin handoff')
  const operator = await preview.get(previewAdmin, 'DEMO-001')
  assert.deepEqual(operator.assignments.map(row => row.reason), ['Fictional relief coverage', 'Fictional admin handoff'])
  assert.equal(operator.assignedTo, 'Demo Administrator')
  const customer = await preview.get(previewCustomer, 'DEMO-001')
  assert.equal(customer.assignedTo, 'Demo Administrator')
  assert.equal(customer.assignments, undefined)
  assert.deepEqual((await preview.list(previewAdmin)).map(row => row.id), fifo)
})

test('support order linker checks the ticket owner at the command boundary', async () => {
  const other = { role: 'customer', customerId: 'fixture-owner-b' }
  const date = '2026-12-10T00:00:00.000Z'
  const rows = [
    { owner: previewCustomer.customerId, reference: 'ORDER-A', date, status: 'Completed', products: '1 sample album' },
    { owner: other.customerId, reference: 'ORDER-B', date, status: 'Cancelled', products: '2 sample cards' },
  ]
  const preview = createSupportPreview(undefined, undefined, async () => {}, () => rows)
  assert.deepEqual(preview.ordersFor(previewStaff, 'DEMO-001').map(row => row.reference), ['ORDER-A'])
  assert.deepEqual(preview.ordersFor(previewStaff, 'DEMO-002'), [])
  assert.deepEqual(preview.ordersFor(previewAdmin, 'DEMO-002').map(row => row.status), ['Cancelled'])
  await assert.rejects(preview.linkOrder(previewStaff, 'DEMO-001', 'ORDER-B'), /ticket customer/)
  await assert.rejects(preview.linkOrder(other, 'DEMO-001', 'ORDER-A'), /unavailable/)
  await assert.rejects(preview.linkOrder(previewStaff, 'DEMO-002', 'ORDER-B'), /unavailable/)
  await preview.linkOrder(previewStaff, 'DEMO-001', 'order-a')
  await assert.rejects(preview.linkOrder(previewAdmin, 'DEMO-001', 'ORDER-A'), /unavailable/)
  assert.equal((await preview.get(previewCustomer, 'DEMO-001')).orderReference, 'ORDER-A')
  const draft = { category: 'order', queue: 'Central', subject: 'Sample order help', description: 'A fictional support inquiry for a sample order.' }
  await assert.rejects(preview.submit(previewCustomer, { ...draft, orderReference: 'ORDER-B' }), /ticket customer/)
  const { id } = await preview.submit(previewCustomer, draft)
  assert.equal((await preview.get(previewCustomer, id)).orderReference, undefined)
})
import {
  createSupportPreview, previewAdmin, previewCustomer, previewStaff, supportFixtures,
} from '../src/features/support/preview-service.ts'
import {
  categoriesFor, emptyTicketFilters, filterTickets, ticketTransitions, validateTicket,
} from '../src/features/support/tickets.ts'
import { attachmentLimits, attachmentQuotaIssue, inspectAttachment, makeMediaPreview } from '../src/features/support/attachments.ts'
import { replyIssue } from '../src/features/support/conversations.ts'
import { defaultAnalyticsFilters, summarizeSupport } from '../src/features/support/analytics.ts'
import { manilaDay } from '../src/features/support/calendar.ts'
import { unattended } from '../src/features/support/lifecycle.ts'
import { reportCells, reportColumns, reportDataset, supportPdf, supportXlsx } from '../src/features/support/report-exports.ts'
import { demoCsv } from '../src/admin/csv.ts'

const guest = { role: 'guest' }
const instant = new Date('2026-12-16T04:00:00.000Z')
const draft = { category: 'general', queue: 'Central', subject: ' Sample inquiry ', description: ' A fictional inquiry for the preview. ' }
const service = () => createSupportPreview(supportFixtures, () => instant, async () => {})
const ids = rows => rows.map(ticket => ticket.id)

test('ticket form validates trimmed boundaries, category eligibility and allowed queues', () => {
  assert.deepEqual(validateTicket(draft, 'customer'), {})
  assert.deepEqual(validateTicket(draft, 'guest'), {})
  assert.deepEqual(Object.keys(validateTicket({ category: 'payment', queue: 'Silay', subject: '    ', description: 'short' }, 'guest')),
    ['category', 'queue', 'subject', 'description'])
  assert.deepEqual(Object.keys(validateTicket({ ...draft, subject: 'x'.repeat(101), description: 'x'.repeat(1001) }, 'customer')),
    ['subject', 'description'])
  assert.deepEqual(validateTicket({ ...draft, subject: 'x'.repeat(100), description: 'x'.repeat(1000) }, 'customer'), {})
  assert.deepEqual(categoriesFor('guest').map(category => category.id), ['general', 'catalog', 'preorders', 'policy'])
  assert.equal(categoriesFor('customer').length, 10)
  assert.equal(new Set(categoriesFor('customer').map(category => category.id)).size, 10)
})

test('FIFO uses received time and a stable key tie break across combined filters', () => {
  const reversed = [...supportFixtures].reverse()
  assert.deepEqual(ids(filterTickets(reversed, emptyTicketFilters)), ['DEMO-001', 'DEMO-002', 'DEMO-003', 'DEMO-004', 'DEMO-005'])
  assert.deepEqual(ids(filterTickets(reversed, {
    search: '   SAMPLE ORDER ', queue: 'Talisay', category: 'delivery', status: 'submitted',
  })), ['DEMO-001'])
  assert.deepEqual(filterTickets(reversed, { ...emptyTicketFilters, queue: 'Central', status: 'closed' }), [])
})

test('fictional customers see only their tickets, staff see assigned branches, Admin sees all', async () => {
  const preview = service()
  assert.deepEqual(ids(await preview.list(previewCustomer)), ['DEMO-001', 'DEMO-004', 'DEMO-005'])
  assert.deepEqual(ids(await preview.list(previewStaff)), ['DEMO-001', 'DEMO-005'])
  assert.equal((await preview.list(previewAdmin)).length, 5)
  assert.equal(await preview.get(previewCustomer, 'DEMO-002'), null)
  assert.equal(await preview.get(previewStaff, 'DEMO-003'), null)
  assert.equal(await preview.get(previewCustomer, 'DEMO-003'), null)
  assert.equal(await preview.get(previewAdmin, 'missing'), null)
})

test('guest intake returns a reference only, keeps guest rows out of customer history and rejects invalid drafts', async () => {
  const preview = service()
  await assert.rejects(preview.submit(guest, { ...draft, category: 'payment' }), /Review your inquiry/)
  const receipt = await preview.submit(guest, draft)
  assert.deepEqual(Object.keys(receipt), ['id'])
  assert.equal(await preview.get(previewCustomer, receipt.id), null)
  assert.equal(await preview.get(previewStaff, receipt.id), null)
  assert.equal((await preview.get(previewAdmin, receipt.id)).customerId, null)
  assert.equal((await preview.get(previewAdmin, receipt.id)).subject, 'Sample inquiry')
  const customer = await preview.submit(previewCustomer, { ...draft, category: 'order', queue: 'Talisay' })
  assert.ok(await preview.get(previewCustomer, customer.id))
  assert.ok(await preview.get(previewStaff, customer.id))
})

test('Admin reassignment changes staff visibility without changing original FIFO position', async () => {
  const preview = service()
  await assert.rejects(preview.reassign(previewStaff, 'DEMO-001', 'Silay'), /cannot be reassigned/)
  await preview.reassign(previewAdmin, 'DEMO-002', 'Talisay')
  assert.deepEqual(ids(await preview.list(previewStaff)), ['DEMO-001', 'DEMO-002', 'DEMO-005'])
  assert.equal((await preview.get(previewAdmin, 'DEMO-002')).createdAt, supportFixtures[1].createdAt)
  assert.equal(supportFixtures[1].queue, 'Silay')
})

test('status changes enforce actor and timing, including the seven-day reopen boundary', async () => {
  const preview = service()
  await assert.rejects(preview.changeStatus(previewStaff, 'DEMO-004', 'in_progress'), /unavailable/)
  await assert.rejects(preview.changeStatus(previewCustomer, 'DEMO-001', 'closed'), /unavailable/)
  await assert.rejects(preview.changeStatus(previewStaff, 'DEMO-001', 'resolved'), /unavailable/)
  await preview.changeStatus(previewStaff, 'DEMO-001', 'assigned')
  await preview.changeStatus(previewStaff, 'DEMO-001', 'in_progress')
  await preview.changeStatus(previewStaff, 'DEMO-001', 'resolved')
  await preview.changeStatus(previewCustomer, 'DEMO-001', 'closed')
  const closed = await preview.get(previewCustomer, 'DEMO-001')
  const boundary = new Date(instant.getTime() + 7 * 24 * 60 * 60 * 1000)
  const after = new Date('2026-12-23T16:00:00Z')
  assert.deepEqual(ticketTransitions(previewCustomer, closed, boundary), ['reopened'])
  assert.deepEqual(ticketTransitions(previewCustomer, closed, after), [])
  assert.deepEqual(ticketTransitions(previewAdmin, closed, after), ['reopened'])
  await assert.rejects(preview.changeStatus(previewCustomer, 'DEMO-001', 'reopened'), /reason/)
  await preview.changeStatus(previewCustomer, 'DEMO-001', 'reopened','The sample issue is still open.')
  assert.equal((await preview.get(previewCustomer, 'DEMO-001')).closedAt, null)
})

test('failed preview reads can be retried without changing the ticket records', async () => {
  let calls = 0
  const preview = createSupportPreview(supportFixtures, () => instant, async () => {
    if (++calls === 1) throw new Error('Fictional read unavailable')
  })
  await assert.rejects(preview.list(previewCustomer), /unavailable/)
  assert.deepEqual(ids(await preview.list(previewCustomer)), ['DEMO-001', 'DEMO-004', 'DEMO-005'])
})

const pdf = () => new File(['%PDF-1.7\nFictional evidence'], 'fictional.pdf', { type: 'application/pdf' })
const message = (body, files = [], audience = 'reply') => ({ body, files, audience })

test('conversation order is chronological with deterministic ties and follows reassigned tickets', async () => {
  const preview = service()
  await preview.postMessage(previewStaff, 'DEMO-001', message('First same-time reply'))
  await preview.postMessage(previewCustomer, 'DEMO-001', message('Second same-time reply'))
  const before = await preview.readConversation(previewCustomer, 'DEMO-001')
  assert.deepEqual(before.messages.map(row => row.body), [
    'Please confirm which pickup queue you want to use in this sample.', 'First same-time reply', 'Second same-time reply',
  ])
  assert.deepEqual(before.messages.map(row => row.author.role), ['staff', 'staff', 'customer'])
  await preview.reassign(previewAdmin, 'DEMO-001', 'Silay')
  assert.equal(await preview.readConversation(previewStaff, 'DEMO-001'), null)
  await assert.rejects(preview.postMessage(previewStaff, 'DEMO-001', message('Out of scope')), /cannot send/)
  assert.deepEqual((await preview.readConversation(previewCustomer, 'DEMO-001')).messages, before.messages)
  assert.equal((await preview.readConversation(previewAdmin, 'DEMO-001')).messages.length, 4)
  assert.equal(await preview.readConversation(previewCustomer, 'DEMO-002'), null)
})

test('unread indicators are per reader and private activity does not change the customer projection', async () => {
  const preview = service()
  const activity = async viewer => (await preview.list(viewer)).find(row => row.id === 'DEMO-001')
  const customerBefore = await activity(previewCustomer)
  assert.equal(customerBefore.unread, 1)
  assert.equal((await activity(previewAdmin)).unread, 1)
  await preview.postMessage(previewStaff, 'DEMO-001', message('Another private note', [pdf()], 'internal'))
  assert.deepEqual(await activity(previewCustomer), customerBefore)
  assert.equal((await activity(previewAdmin)).unread, 2)
  assert.equal((await preview.readConversation(previewCustomer, 'DEMO-001')).unread, 1)
  assert.equal((await activity(previewCustomer)).unread, 0)
  assert.equal((await activity(previewAdmin)).unread, 2)
  await preview.postMessage(previewCustomer, 'DEMO-001', message('Thanks for the fictional reply'))
  assert.equal((await activity(previewCustomer)).unread, 0)
  assert.equal((await activity(previewAdmin)).unread, 3)
})

test('reply validation and service authorization protect private messages and attachment bytes', async () => {
  const preview = service()
  assert.match(replyIssue('   '), /Enter a message/)
  assert.match(replyIssue('x'.repeat(1001)), /1000/)
  assert.equal(replyIssue('x'.repeat(1000)), '')
  await assert.rejects(preview.postMessage(previewCustomer, 'DEMO-001', message(' ', [])), /Enter a message/)
  await assert.rejects(preview.postMessage(previewCustomer, 'DEMO-001', message('Private', [], 'internal')), /cannot send/)
  await preview.postMessage(previewAdmin, 'DEMO-001', message('Fictional confidential evidence', [pdf()], 'internal'))
  await preview.postMessage(previewStaff, 'DEMO-001', message('Customer-facing evidence', [pdf()]))
  const operator = await preview.readConversation(previewStaff, 'DEMO-001')
  const file = operator.messages.find(row => row.body === 'Fictional confidential evidence').attachments[0]
  assert.equal(await preview.readAttachment(previewStaff, 'DEMO-001', file.id) instanceof File, true)
  assert.equal(await preview.readAttachment(previewCustomer, 'DEMO-001', file.id), null)
  assert.equal(await preview.readAttachment(previewStaff, 'DEMO-002', file.id), null)
  const customer = await preview.readConversation(previewCustomer, 'DEMO-001')
  assert.ok(customer.messages.every(row => row.audience === 'reply'))
  assert.doesNotMatch(JSON.stringify(customer), /confidential|fixture-private-note|Fictional handoff/)
  const replyFile = customer.messages.find(row => row.body === 'Customer-facing evidence').attachments[0]
  assert.deepEqual(Object.keys(replyFile).sort(), ['id', 'kind', 'name', 'size'])
  assert.ok(await preview.readAttachment(previewCustomer, 'DEMO-001', replyFile.id))
})

test('guest inquiries provide no guest history or attachment surface', async () => {
  const preview = service()
  const { id } = await preview.submit(guest, draft)
  assert.equal(await preview.readConversation(guest, id), null)
  assert.equal(await preview.readAttachment(guest, 'DEMO-001', 'anything'), null)
  await assert.rejects(preview.postMessage(previewAdmin, id, message('Guest note', [pdf()], 'internal')), /without files/)
  await assert.rejects(preview.postMessage(previewAdmin, id, message('Guest reply')), /without files/)
  await preview.postMessage(previewAdmin, id, message('Fictional guest intake note', [], 'internal'))
  assert.equal((await preview.readConversation(previewAdmin, id)).messages.length, 1)
})

test('attachments validate the extension, declared MIME, recognized header and size', async () => {
  const asFile = (name, type, header, size) => ({
    name, type, size, slice: () => new Blob([header]),
  })
  const sampleFiles = [
    ['sample.JPG', 'image/jpeg', Uint8Array.of(255, 216, 255), 'image'],
    ['sample.jpeg', 'image/jpeg', Uint8Array.of(255, 216, 255), 'image'],
    ['sample.png', 'image/png', Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), 'image'],
    ['sample.webp', 'image/webp', 'RIFF0000WEBP', 'image'],
    ['sample.pdf', 'application/pdf', '%PDF-', 'pdf'],
    ['sample.mp4', 'video/mp4', '0000ftypisom', 'video'],
    ['sample.mov', 'video/quicktime', '0000ftypqt  ', 'video'],
  ]
  for (const [name, type, header, kind] of sampleFiles) {
    const size = attachmentLimits[kind]
    assert.deepEqual(await inspectAttachment(asFile(name, type, header, size)), { kind, size })
    await assert.rejects(inspectAttachment(asFile(name, type, header, size + 1)), /maximum/)
  }
  await assert.rejects(inspectAttachment(new File(['<svg/>'], 'image.svg', { type: 'image/svg+xml' })), /choose a/)
  await assert.rejects(inspectAttachment(new File(['%PDF-'], 'image.png', { type: 'application/pdf' })), /type does not match/)
  await assert.rejects(inspectAttachment(new File(['<html>'], 'fake.png', { type: 'image/png' })), /contents do not match/)
  await assert.rejects(inspectAttachment(new File([], 'empty.pdf')), /empty/)
  assert.equal((await inspectAttachment(new File(['%PDF-1.7'], 'metadata.pdf'))).kind, 'pdf')
})

test('ticket quotas count all audiences and concurrent writes cannot exceed five attachments', async () => {
  const sized = (kind, size) => ({ kind, size: size * 1_000_000 })
  const exact = [sized('video', 50), sized('pdf', 10), sized('pdf', 10), sized('image', 5)]
  assert.equal(attachmentQuotaIssue(exact), '')
  assert.match(attachmentQuotaIssue([...exact, sized('image', 1)]), /75 MB/)
  assert.match(attachmentQuotaIssue([sized('video', 2), sized('video', 3)]), /only one video/)
  assert.match(attachmentQuotaIssue(Array.from({ length: 6 }, () => sized('image', 1))), /five/)

  const preview = service()
  await preview.postMessage(previewStaff, 'DEMO-001', message('Private capacity', [pdf(), pdf()], 'internal'))
  const draft = channel => message(channel, [pdf(), pdf()], channel)
  const outcomes = await Promise.allSettled([
    preview.postMessage(previewCustomer, 'DEMO-001', draft('reply')),
    preview.postMessage(previewAdmin, 'DEMO-001', draft('internal')),
  ])
  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal((await preview.readConversation(previewAdmin, 'DEMO-001')).messages.flatMap(row => row.attachments).length, 4)
})

test('media preview returns a revocable temporary URL and uses no URL for PDF details', () => {
  const calls = []
  const api = {
    createObjectURL(file) { calls.push(['create', file.name]); return 'blob:fictional-test' },
    revokeObjectURL(url) { calls.push(['revoke', url]) },
  }
  const file = new File([Uint8Array.of(255, 216, 255)], 'fictional.jpg', { type: 'image/jpeg' })
  const result = makeMediaPreview(file, 'image', api)
  assert.equal(result.url, 'blob:fictional-test')
  result.dispose()
  assert.equal(makeMediaPreview(pdf(), 'pdf', api), null)
  assert.deepEqual(calls, [['create', 'fictional.jpg'], ['revoke', 'blob:fictional-test']])
})

test('manual escalation and disagreement preserve actor, reason, FIFO and customer-safe history', async () => {
  const preview = service()
  await preview.changeStatus(previewStaff,'DEMO-001','assigned')
  await preview.changeStatus(previewStaff,'DEMO-001','escalated','Fictional escalation note')
  await assert.rejects(preview.changeStatus(previewStaff,'DEMO-001','resolved'),/unavailable/)
  await preview.changeStatus(previewAdmin,'DEMO-001','resolved')
  const customer = await preview.get(previewCustomer,'DEMO-001')
  assert.equal(customer.statusUpdates,3)
  assert.deepEqual(customer.history.map(event=>event.status),['submitted','assigned','escalated','resolved'])
  assert.equal(customer.history[2].reason,undefined)
  assert.equal((await preview.get(previewAdmin,'DEMO-001')).history[2].reason,'Fictional escalation note')
  await preview.changeStatus(previewCustomer,'DEMO-001','reopened','Pickup question remains.')
  assert.equal((await preview.get(previewCustomer,'DEMO-001')).statusUpdates,0)
  assert.equal((await preview.list(previewAdmin))[0].id,'DEMO-001')
})

test('daily simulation deduplicates and applies Manila closure days and dispute protection', async () => {
  const preview = service()
  await assert.rejects(preview.runDay(previewStaff,'2026-12-20'),/Administrator/)
  await assert.rejects(preview.protect(previewStaff,'DEMO-001','Private'),/Administrator/)
  await preview.protect(previewAdmin,'DEMO-004','Ongoing fictional investigation')
  const before = await preview.runDay(previewAdmin,'2026-12-20')
  assert.deepEqual(before.closed,[])
  assert.ok(before.unattended.includes('DEMO-003'))
  assert.ok(!before.unattended.includes('DEMO-005'))
  assert.ok(!before.unattended.includes('DEMO-001'))
  assert.deepEqual(await preview.runDay(previewAdmin,'2026-12-20'),before)
  assert.deepEqual((await preview.reminders(previewStaff)).map(item=>item.ticket),['DEMO-005'])
  assert.deepEqual((await preview.runDay(previewAdmin,'2026-12-21')).closed,[])
  await preview.protect(previewAdmin,'DEMO-004','')
  assert.deepEqual((await preview.runDay(previewAdmin,'2026-12-22')).closed,['DEMO-004'])
  assert.equal((await preview.get(previewCustomer,'DEMO-004')).history.at(-1).actor,'Closure simulation')
  const after = await preview.runDay(previewAdmin,'2026-12-30')
  assert.equal(after.closed.length,0)
  await assert.rejects(preview.changeStatus(previewCustomer,'DEMO-004','reopened','Too late'),/unavailable/)
  await preview.changeStatus(previewAdmin,'DEMO-004','reopened','Administrator follow-up')
  assert.equal((await preview.get(previewCustomer,'DEMO-004')).status,'reopened')
  const guestOnly = createSupportPreview(supportFixtures.filter(ticket => ticket.id === 'DEMO-003'), () => instant, async () => {})
  await guestOnly.changeStatus(previewAdmin,'DEMO-003','assigned')
  await guestOnly.changeStatus(previewAdmin,'DEMO-003','resolved')
  assert.deepEqual((await guestOnly.runDay(previewAdmin,'2026-12-22')).closed,[])
  assert.deepEqual((await guestOnly.runDay(previewAdmin,'2026-12-23')).closed,['DEMO-003'])
})

test('unattended detection changes at Manila midnight and excludes waiting for the customer', async () => {
  const ticket = {...supportFixtures[0],createdAt:'2026-12-12T15:59:00Z'}
  assert.equal(unattended(ticket,[],new Date('2026-12-14T15:59:59Z')),false)
  assert.equal(unattended(ticket,[],new Date('2026-12-14T16:00:00Z')),true)
  assert.equal(unattended({...ticket,status:'awaiting_customer'},[],new Date('2026-12-21T00:00:00Z')),false)
  const preview=service()
  await preview.postMessage(previewCustomer,'DEMO-005',message('Fictional answer to the request'))
  assert.equal((await preview.get(previewCustomer,'DEMO-005')).status,'in_progress')
})

test('attachment retention holds and reclosure restart eligibility without deleting anything', async () => {
  const preview = service()
  await preview.postMessage(previewCustomer,'DEMO-004',message('Sample evidence',[pdf()]))
  await preview.changeStatus(previewCustomer,'DEMO-004','closed')
  assert.equal((await preview.runDay(previewAdmin,'2027-03-15')).eligibleAttachments,0)
  await preview.protect(previewAdmin,'DEMO-004','Refund evidence')
  assert.equal((await preview.runDay(previewAdmin,'2027-03-16')).eligibleAttachments,0)
  await preview.protect(previewAdmin,'DEMO-004','')
  assert.equal((await preview.get(previewAdmin,'DEMO-004')).protection.retentionEligible,true)
  await preview.changeStatus(previewAdmin,'DEMO-004','reopened','Evidence requested')
  assert.equal((await preview.get(previewAdmin,'DEMO-004')).protection.retentionEligible,false)
  await preview.changeStatus(previewAdmin,'DEMO-004','resolved')
  await preview.changeStatus(previewCustomer,'DEMO-004','closed')
  assert.equal((await preview.get(previewAdmin,'DEMO-004')).protection.retentionEligible,false)
  const file = (await preview.readConversation(previewCustomer,'DEMO-004')).messages[0].attachments[0]
  assert.ok(await preview.readAttachment(previewCustomer,'DEMO-004',file.id))
})

test('one owner-only rating on closure persists across reopening and reclosure', async () => {
  const preview = service()
  await assert.rejects(preview.rate(previewCustomer,'DEMO-004',4,''),/closed/)
  await preview.changeStatus(previewCustomer,'DEMO-004','closed')
  await assert.rejects(preview.rate(previewAdmin,'DEMO-004',5,''),/closed/)
  await assert.rejects(preview.rate({...previewCustomer,customerId:'fixture-owner-b'},'DEMO-004',5,''),/closed/)
  await assert.rejects(preview.rate(previewCustomer,'DEMO-004',6,''),/five/)
  await preview.rate(previewCustomer,'DEMO-004',5,'Private feedback sample')
  await preview.changeStatus(previewCustomer,'DEMO-004','reopened','Remaining question')
  await preview.changeStatus(previewAdmin,'DEMO-004','resolved')
  await preview.changeStatus(previewCustomer,'DEMO-004','closed')
  await assert.rejects(preview.rate(previewCustomer,'DEMO-004',4,''),/already/)
  assert.equal((await preview.get(previewCustomer,'DEMO-004')).feedback.rating,5)
})

test('analytics follows filters, Manila reporting buckets and denominator rules', () => {
  const a = {ticket:{createdAt:'2026-12-13T16:00:00Z',queue:'Talisay',category:'order',status:'resolved'},
    guest:false, replies:[{at:'2026-12-13T18:00:00Z',role:'staff',actor:'Demo Talisay Staff'}],
    history:[{status:'resolved',at:'2026-12-14T16:00:00Z',actor:'Demo Talisay Staff',operator:true}],
    rating:{rating:4,at:'2026-12-31T16:00:00Z'}}
  const b = {ticket:{createdAt:'2026-12-14T16:00:00Z',queue:'Central',category:'general',status:'submitted'},
    guest:true, replies:[],history:[]}
  const report = summarizeSupport([a,b],defaultAnalyticsFilters,new Date('2026-12-20T00:00:00Z'))
  const value = label => report.rows.find(row=>row.measure===label)?.value
  assert.deepEqual([report.total,value('Average first response (hours)'),value('Average first resolution (hours)'),
    value('First response sample'),value('Rated tickets'),value('2027-01')],[2,2,24,1,1,'4 / 5 (1 rated)'])
  assert.equal(manilaDay(a.ticket.createdAt),'2026-12-14')
  for (const [period,key] of [['daily','2026-12-14'],['weekly','2026-12-14'],['monthly','2026-12'],['yearly','2026']]) {
    const filtered = summarizeSupport([a,b],{...defaultAnalyticsFilters,from:'2026-12-14',to:'2026-12-14',
      queue:'Talisay',category:'order',status:'resolved',period},instant)
    assert.equal(filtered.total,1)
    assert.ok(filtered.rows.some(row=>row.section==='Tickets received by period' && row.measure===key && row.value===1))
  }
  const empty = summarizeSupport([a,b],{...defaultAnalyticsFilters,queue:'Silay'},instant)
  assert.equal(empty.total,0)
  assert.ok(empty.rows.some(row=>row.measure==='Average satisfaction (out of 5)' && row.value==='N/A'))
})

test('filtered CSV, PDF and Excel contain the same metrics and omit private data', async () => {
  const preview = service()
  await preview.postMessage(previewStaff,'DEMO-001',message('PRIVATE-MARKER',[pdf()],'internal'))
  await preview.changeStatus(previewCustomer,'DEMO-004','closed')
  await preview.rate(previewCustomer,'DEMO-004',5,'FEEDBACK-MARKER')
  await assert.rejects(preview.report(previewStaff,defaultAnalyticsFilters),/Administrator/)
  const report = await preview.report(previewAdmin,{...defaultAnalyticsFilters,queue:'Bacolod'})
  assert.equal(report.total,1)
  const csv=demoCsv(reportColumns,reportCells(report),reportDataset)
  const pdfText=Buffer.from(supportPdf(report)).toString()
  const book=Buffer.from(supportXlsx(report))
  let offset=0, sheet=''
  while (book.readUInt32LE(offset)===0x04034b50) {
    const length=book.readUInt32LE(offset+18), nameLength=book.readUInt16LE(offset+26)
    const name=book.toString('utf8',offset+30,offset+30+nameLength)
    const start=offset+30+nameLength
    if (name.endsWith('/sheet1.xml')) sheet=book.toString('utf8',start,start+length)
    offset=start+length
  }
  assert.match(csv,/"Total tickets","1"/)
  assert.match(pdfText,/%PDF-1.4/)
  assert.match(pdfText,/Overview \| Total tickets \| 1/)
  assert.equal(pdfText.slice(Number(pdfText.match(/startxref\n(\d+)/)[1])).startsWith('xref'),true)
  assert.match(sheet,/<t xml:space="preserve">Total tickets<\/t><\/is><\/c><c r="D\d+"><v>1<\/v>/)
  for (const output of [csv,pdfText,sheet]) assert.doesNotMatch(output,/PRIVATE-MARKER|FEEDBACK-MARKER|fictional\.pdf|fixture-owner|DEMO-004/)
})
