import { supportOrders } from './orders.ts'
import { eligibleOperators, type AssignmentEvent, type SupportOrder } from './operators.ts'
import {
  canViewTicket, emptyTicketFilters, filterTickets, supportQueues, ticketTransitions, validateTicket,
  type SupportCategory, type SupportQueue, type SupportStatus, type SupportTicket,
  type TicketDraft, type TicketSubmitter, type TicketViewer,
} from './tickets.ts'
import { attachmentQuotaIssue, inspectAttachment, type Attachment } from './attachments.ts'
import {
  previewAuthors, replyIssue, type ConversationActivity, type MessageDraft, type SupportConversation, type SupportMessage,
} from './conversations.ts'
import { manilaDay, manilaStart } from './calendar.ts'
import { summarizeSupport, type AnalyticsFilters, type SupportReport } from './analytics.ts'
import {
  closureEligible, feedbackIssue, retentionEligible, unattended, unresolved,
  type AutomationSummary, type Feedback, type StatusEvent,
} from './lifecycle.ts'

export type TicketRecord = SupportTicket & {
  history: StatusEvent[]
  assignments?: AssignmentEvent[]
  statusUpdates: number
  feedback?: Feedback
  protection?: { reason: string; retentionEligible: boolean }
}

export interface SupportService {
  list(viewer: TicketViewer): Promise<(SupportTicket & ConversationActivity & { statusUpdates: number; latestAssignment?: string })[]>
  get(viewer: TicketViewer, id: string): Promise<TicketRecord | null>
  submit(submitter: TicketSubmitter, draft: TicketDraft): Promise<{ id: string }>
  changeStatus(viewer: TicketViewer, id: string, status: SupportStatus, reason?: string): Promise<void>
  reassign(viewer: TicketViewer, id: string, queue: SupportQueue, reason?: string): Promise<void>
  assignOperator(viewer: TicketViewer, id: string, operatorId: string, reason: string): Promise<void>
  ordersFor(viewer: TicketViewer, id?: string): SupportOrder[]
  linkOrder(viewer: TicketViewer, id: string, reference: string): Promise<void>
  readConversation(viewer: TicketViewer, id: string): Promise<SupportConversation | null>
  postMessage(viewer: TicketViewer, id: string, draft: MessageDraft): Promise<void>
  readAttachment(viewer: TicketViewer, id: string, attachmentId: string): Promise<File | null>
  currentTime(): Date
  protect(viewer: TicketViewer, id: string, reason: string): Promise<void>
  rate(viewer: TicketViewer, id: string, rating: number, comment: string): Promise<void>
  runDay(viewer: TicketViewer, day: string): Promise<AutomationSummary>
  reminders(viewer: TicketViewer): Promise<AutomationSummary['reminders']>
  report(viewer: TicketViewer, filters: AnalyticsFilters): Promise<SupportReport>
}

export const previewCustomer = { role: 'customer', customerId: 'fixture-owner-a' } as const
export const previewStaff = { role: 'staff', branches: ['Talisay'] } as const
export const previewAdmin = { role: 'admin' } as const

const samples = [
  { id: 'DEMO-001', customerId: previewCustomer.customerId, queue: 'Talisay', category: 'delivery',
    subject: 'Pickup availability for a sample order', description: 'Can the displayed pickup option be changed for this sample order?',
    status: 'submitted', createdAt: '2026-12-12T00:00:00.000Z' },
  { id: 'DEMO-002', customerId: 'fixture-owner-b', queue: 'Silay', category: 'catalog',
    subject: 'Sample album version availability', description: 'I would like to check which fictional album versions are available.',
    status: 'in_progress', createdAt: '2026-12-12T00:00:00.000Z' },
  { id: 'DEMO-003', customerId: null, queue: 'Central', category: 'general',
    subject: 'Question about the sample catalog', description: 'Where can I see the list of featured categories in the preview?',
    status: 'submitted', createdAt: '2026-12-13T02:00:00.000Z' },
  { id: 'DEMO-004', customerId: previewCustomer.customerId, queue: 'Bacolod', category: 'order',
    subject: 'Sample order status clarified', description: 'The sample account display now shows the expected order update.',
    status: 'resolved', createdAt: '2026-12-14T03:00:00.000Z' },
  { id: 'DEMO-005', customerId: previewCustomer.customerId, queue: 'Talisay', category: 'payment',
    subject: 'Question about fictional proof status', description: 'The sample order shows an example payment review status.',
    status: 'awaiting_customer', createdAt: '2026-12-15T07:00:00.000Z' },
] satisfies Array<Omit<SupportTicket, 'updatedAt' | 'closedAt' | 'resolvedAt' | 'assignedTo'>>

const assigneeFor = (queue: SupportQueue) => queue === 'Central' ? 'Demo Central Desk' : `Demo ${queue} Staff`
export const supportFixtures: readonly SupportTicket[] = samples.map(ticket => ({
  ...ticket, updatedAt: ticket.createdAt, closedAt: null,
  resolvedAt: ticket.id === 'DEMO-004' ? '2026-12-14T09:00:00.000Z' : null,
  assignedTo: ticket.status === 'submitted' ? null : assigneeFor(ticket.queue),
}))

type StoredMessage = Omit<SupportMessage, 'attachments'> & {
  ordinal: number
  reader: string
  attachments: (Attachment & { file: File })[]
}

const readerKey = (viewer: TicketViewer) => viewer.role === 'customer' ? 'customer:' + viewer.customerId : viewer.role

const messagesForFixture: StoredMessage[] = [
  { id: 'fixture-reply', ordinal: 1, reader: 'staff', audience: 'reply', author: previewAuthors.staff,
    body: 'Please confirm which pickup queue you want to use in this sample.',
    createdAt: '2026-12-12T03:00:00.000Z', attachments: [] },
  { id: 'fixture-private-note', ordinal: 2, reader: 'admin', audience: 'internal', author: previewAuthors.admin,
    body: 'Fictional handoff: review the branch assignment before following up.',
    createdAt: '2026-12-12T04:00:00.000Z', attachments: [] },
]

// This adapter is in-memory and uses only fictional principals. A connected adapter
// must derive actors from the server session and enforce access independently.
export function createSupportPreview(
  seed: readonly SupportTicket[] = supportFixtures,
  now = () => new Date(),
  wait = () => new Promise<void>(resolve => setTimeout(resolve, 120)),
  orderSource: (owner: string) => readonly SupportOrder[] = () => [],
): SupportService {
  const tickets = new Map(seed.map(ticket => [ticket.id, { ...ticket }]))
  const assignments = new Map<string, AssignmentEvent[]>()
  function ownedOrders(owner?: string | null) {
    return owner ? orderSource(owner).filter(row => row.owner === owner).map(row => ({ ...row })) : []
  }
  function verifyOrder(owner: string | null, reference: string) {
    const normalized = reference.trim().toUpperCase()
    if (normalized && !ownedOrders(owner).some(row => row.reference === normalized)) throw new Error('Choose an order belonging to this ticket customer.')
    return normalized || undefined
  }
  const conversations = new Map<string, StoredMessage[]>()
  if (tickets.get('DEMO-001')?.customerId === previewCustomer.customerId) {
    conversations.set('DEMO-001', messagesForFixture.map(message => ({ ...message, attachments: [] })))
  }
  const readThrough = new Map<string, number>()
  const history = new Map<string, StatusEvent[]>()
  const statusRead = new Map<string,number>()
  const feedback = new Map<string, Feedback>()
  const holds = new Map<string, string>()
  const dayRuns = new Map<string, AutomationSummary>()
  let clockFloor = 0
  const currentTime = () => new Date(Math.max(now().getTime(), clockFloor))
  let sequence = 100
  let messageSequence = 2
  for (const ticket of tickets.values()) {
    const events: StatusEvent[] = [{ status:'submitted', at:ticket.createdAt, actor:ticket.customerId ? 'Demo Customer' : 'Demo Guest' }]
    if (ticket.assignedTo) events.push({ status:'assigned', at:ticket.createdAt, actor:'Assignment preview' })
    if (ticket.status !== 'submitted' && ticket.status !== 'assigned') {
      events.push({ status:ticket.status, at:ticket.closedAt ?? ticket.resolvedAt ?? ticket.updatedAt,
        actor:ticket.assignedTo ?? 'Demo Admin', operator:true })
    }
    history.set(ticket.id, events)
    if (ticket.assignedTo) assignments.set(ticket.id, [{ at: ticket.createdAt, actor: 'Assignment preview', from: null, to: ticket.assignedTo, fromQueue: ticket.queue, queue: ticket.queue, reason: 'Fictional starting assignment' }])
  }

  function find(viewer: TicketViewer, id: string) {
    const ticket = tickets.get(id)
    return ticket && canViewTicket(viewer, ticket) ? ticket : null
  }

  function visibleMessages(viewer: TicketViewer, id: string) {
    return (conversations.get(id) ?? []).filter(message => viewer.role !== 'customer' || message.audience === 'reply')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.ordinal - b.ordinal)
  }

  function activity(viewer: TicketViewer, ticket: SupportTicket, messages = visibleMessages(viewer, ticket.id)) {
    const reader = readerKey(viewer)
    const lastSeen = readThrough.get(ticket.id + '/' + reader) ?? 0
    return {
      latestActivity: messages.at(-1)?.createdAt ?? ticket.createdAt,
      unread: messages.filter(message => message.ordinal > lastSeen && message.reader !== reader).length,
    }
  }

  function replyFacts(id: string) {
    return (conversations.get(id) ?? []).filter(message => message.audience === 'reply')
      .map(message => ({ at:message.createdAt, role:message.author.role, actor:message.author.name }))
  }
  function statusUpdates(viewer: TicketViewer,id: string) {
    if (viewer.role !== 'customer') return 0
    return (history.get(id) ?? []).slice(statusRead.get(id) ?? 0)
      .filter(event => event.status !== 'submitted' && event.actor !== 'Demo Customer').length
  }

  function transition(ticket: SupportTicket, status: SupportStatus, at: Date, actor: string, operator: boolean, reason?: string) {
    ticket.status = status
    ticket.updatedAt = at.toISOString()
    ticket.closedAt = status === 'closed' ? ticket.updatedAt : null
    ticket.resolvedAt = status === 'resolved' ? ticket.updatedAt : null
    if (!ticket.assignedTo && status === 'assigned') recordAssignment(ticket, assigneeFor(ticket.queue), ticket.queue, 'Assigned through status workflow', actor, at)
    history.get(ticket.id)?.push({ status, at:ticket.updatedAt, actor, operator, reason })
  }

  function recordAssignment(ticket: SupportTicket, next: string, queue: SupportQueue, reason: string, actor: string, at = currentTime()) {
    assignments.set(ticket.id, [...(assignments.get(ticket.id) ?? []), {
      at: at.toISOString(), actor, from: ticket.assignedTo, to: next, fromQueue: ticket.queue, queue, reason,
    }])
    ticket.assignedTo = next
    ticket.queue = queue
    ticket.updatedAt = at.toISOString()
  }

  return {
    ordersFor(viewer, id) {
      return ownedOrders(id ? find(viewer, id)?.customerId : viewer.role === 'customer' ? viewer.customerId : null)
    },
    async linkOrder(viewer, id, reference) {
      await wait()
      const ticket = find(viewer, id)
      if (!ticket || viewer.role === 'customer' || !ticket.customerId || ticket.status === 'closed' || ticket.orderReference) {
        throw new Error('Order linking is unavailable for this ticket.')
      }
      const verified = verifyOrder(ticket.customerId, reference)
      if (!verified) throw new Error('Select an order.')
      ticket.orderReference = verified
      ticket.updatedAt = currentTime().toISOString()
    },
    async assignOperator(viewer, id, operatorId, reason) {
      await wait()
      const ticket = find(viewer, id)
      if (!ticket || viewer.role === 'customer' || ticket.status === 'closed' || ticket.status === 'escalated' && viewer.role !== 'admin') {
        throw new Error('Operator assignment is unavailable for this ticket.')
      }
      const operator = eligibleOperators(ticket.queue).find(item => item.id === operatorId)
      const note = reason.trim()
      if (!operator || !note || note.length > 300) throw new Error('Choose an eligible operator and enter a reason from one to 300 characters.')
      if (ticket.assignedTo === operator.name) return
      const actor = viewer.role === 'admin' ? 'Demo Administrator' : assigneeFor(ticket.queue)
      recordAssignment(ticket, operator.name, ticket.queue, note, actor)
      if (ticket.status === 'submitted') transition(ticket, 'assigned', currentTime(), actor, true)
    },
    async list(viewer) {
      await wait()
      return filterTickets([...tickets.values()].filter(ticket => canViewTicket(viewer, ticket)), emptyTicketFilters)
        .map(ticket => ({ ...ticket, ...activity(viewer, ticket), statusUpdates:statusUpdates(viewer,ticket.id), latestAssignment: viewer.role === 'customer' ? undefined : assignments.get(ticket.id)?.at(-1)?.at }))
    },
    async get(viewer, id) {
      await wait()
      const ticket = find(viewer, id)
      if (!ticket) return null
      const ownedFeedback = viewer.role === 'customer' ? feedback.get(id) : undefined
      const events = history.get(id) ?? []
      const updates = statusUpdates(viewer,id)
      if (viewer.role === 'customer') statusRead.set(id,events.length)
      return {
        ...ticket, history:events.map(event => ({ ...event,
          reason:viewer.role === 'customer' && event.status === 'escalated' ? undefined : event.reason })),
        assignments: viewer.role !== 'customer' ? structuredClone(assignments.get(id) ?? []) : undefined,
        statusUpdates:updates,
        feedback:ownedFeedback ? { ...ownedFeedback } : undefined,
        protection:viewer.role === 'admin' ? {
          reason:holds.get(id) ?? '', retentionEligible:retentionEligible(ticket, holds.has(id), currentTime()),
        } : undefined,
      }
    },
    async submit(submitter, draft) {
      if (Object.keys(validateTicket(draft, submitter.role)).length) throw new Error('Review your inquiry details.')
      await wait()
      let id: string
      do { id = 'DEMO-' + ++sequence } while (tickets.has(id))
      const createdAt = currentTime().toISOString()
      const ticket: SupportTicket = {
        id, customerId: submitter.role === 'customer' ? submitter.customerId : null,
        category: draft.category as SupportCategory, queue: draft.queue as SupportQueue,
        subject: draft.subject.trim(), description: draft.description.trim(),
        orderReference: verifyOrder(submitter.role === 'customer' ? submitter.customerId : null, draft.orderReference ?? ''),
        status: 'submitted', createdAt, updatedAt: createdAt, closedAt: null, resolvedAt:null, assignedTo:null,
      }
      tickets.set(id,ticket)
      history.set(id,[{status:'submitted',at:createdAt,actor:submitter.role === 'customer' ? 'Demo Customer' : 'Demo Guest'}])
      if (ticket.queue !== 'Central') transition(ticket,'assigned',currentTime(),'Assignment preview',false)
      return { id }
    },
    async changeStatus(viewer, id, status, reason) {
      await wait()
      const ticket = find(viewer, id)
      const timestamp = currentTime()
      if (!ticket || !ticketTransitions(viewer, ticket, timestamp).includes(status)) {
        throw new Error('This status change is unavailable. Refresh the ticket and try again.')
      }
      const note = reason?.trim()
      if ((status === 'reopened' || status === 'escalated') && (!note || note.length > 300)) {
        throw new Error('Enter a reason from one to 300 characters.')
      }
      const actor = viewer.role === 'staff' ? assigneeFor(ticket.queue) : previewAuthors[viewer.role].name
      transition(ticket,status,timestamp,actor,viewer.role !== 'customer',note)
    },
    async reassign(viewer, id, queue, reason = 'Queue routing changed') {
      await wait()
      const ticket = find(viewer, id)
      if (viewer.role !== 'admin' || !ticket || !supportQueues.includes(queue) || ticket.status === 'closed') {
        throw new Error('This ticket cannot be reassigned.')
      }
      if (ticket.queue === queue) return
      const note = reason.trim()
      if (!note || note.length > 300) throw new Error('Enter a queue change reason from one to 300 characters.')
      recordAssignment(ticket, assigneeFor(queue), queue, note, 'Demo Administrator')
      if (ticket.status === 'submitted') transition(ticket,'assigned',currentTime(),'Demo Admin',true)
    },
    async readConversation(viewer, id) {
      await wait()
      const ticket = find(viewer, id)
      if (!ticket) return null
      const visible = visibleMessages(viewer, id)
      const summary = activity(viewer, ticket, visible)
      const key = id + '/' + readerKey(viewer)
      readThrough.set(key, visible.reduce((highest, message) => Math.max(highest, message.ordinal), readThrough.get(key) ?? 0))
      return {
        ...summary,
        messages: visible.map(({ id, audience, body, author, createdAt, attachments }) => ({
          id, audience, body, author: { ...author }, createdAt,
          attachments: attachments.map(({ id, kind, name, size }) => ({ id, kind, name, size })),
        })),
      }
    },
    async postMessage(viewer, id, draft) {
      await wait()
      function requireWrite() {
        const ticket = find(viewer, id)
        if (!ticket || ticket.status === 'closed' || (draft.audience !== 'internal' && draft.audience !== 'reply')
          || (viewer.role === 'customer' && draft.audience !== 'reply')) {
          throw new Error('You cannot send this message on the selected ticket.')
        }
        if (ticket.customerId === null && (draft.audience === 'reply' || draft.files.length)) {
          throw new Error('Guest inquiries support staff notes without files only.')
        }
        return ticket
      }
      requireWrite()
      const issue = replyIssue(draft.body)
      if (issue) throw new Error(issue)
      const preliminary = attachmentQuotaIssue(draft.files.map(file => ({ size: file.size, kind: 'image' })))
      if (preliminary) throw new Error(preliminary)
      const attachments = await Promise.all(draft.files.map(async file => ({
        ...await inspectAttachment(file), name: file.name, id: crypto.randomUUID(), file,
      })))
      // File inspection can yield while the ticket is reassigned, closed, or receives another file.
      const ticket = requireWrite()
      const existing = conversations.get(id) ?? []
      const quota = attachmentQuotaIssue([...existing.flatMap(message => message.attachments), ...attachments])
      if (quota) {
        throw new Error(viewer.role === 'customer' ? 'These files exceed the available attachment capacity for this ticket.' : quota)
      }
      const message = {
        id: crypto.randomUUID(), ordinal: ++messageSequence, reader: readerKey(viewer),
        author: viewer.role === 'staff' ? { name:assigneeFor(ticket.queue), role:'staff' as const } : previewAuthors[viewer.role],
        audience: draft.audience, body: draft.body.trim(), attachments, createdAt: currentTime().toISOString(),
      }
      conversations.set(id, [...existing, message])
      if (viewer.role === 'customer' && ticket.status === 'awaiting_customer') {
        transition(ticket,'in_progress',new Date(message.createdAt),'Demo Customer',false,'Customer replied.')
      }
    },
    async readAttachment(viewer, id, attachmentId) {
      await wait()
      if (!find(viewer, id)) return null
      return visibleMessages(viewer, id).flatMap(message => message.attachments)
        .find(attachment => attachment.id === attachmentId)?.file ?? null
    },
    currentTime,
    async protect(viewer,id,reason) {
      await wait()
      if (viewer.role !== 'admin' || !find(viewer,id)) throw new Error('Protection is available only to an Administrator.')
      const note = reason.trim()
      if (note.length > 300) throw new Error('Keep the protection reason to 300 characters or fewer.')
      if (note) holds.set(id,note)
      else holds.delete(id)
    },
    async rate(viewer,id,rating,comment) {
      await wait()
      const ticket = find(viewer,id)
      if (viewer.role !== 'customer' || ticket?.status !== 'closed') throw new Error('Feedback is available for your closed tickets.')
      if (feedback.has(id)) throw new Error('Feedback has already been submitted for this ticket.')
      const issue = feedbackIssue(rating,comment)
      if (issue) throw new Error(issue)
      feedback.set(id,{rating,comment:comment.trim(),at:currentTime().toISOString()})
    },
    async runDay(viewer,day) {
      await wait()
      if (viewer.role !== 'admin') throw new Error('Daily simulation requires the Administrator preview.')
      if (dayRuns.has(day)) return structuredClone(dayRuns.get(day)!)
      const target = manilaStart(day)
      if (!target || day < manilaDay(currentTime())) throw new Error('Choose today or a later Manila date.')
      clockFloor = Math.max(clockFloor,target.getTime())
      const timestamp = currentTime()
      const summary: AutomationSummary = { day,total:tickets.size,unresolved:0,unattended:[],eligibleAttachments:0,closed:[],reminders:[] }
      for(const ticket of filterTickets([...tickets.values()],emptyTicketFilters)) {
        if (closureEligible(ticket,holds.has(ticket.id),timestamp)) {
          transition(ticket,'closed',timestamp,'Closure simulation',false,'Resolution was not confirmed within seven calendar days.')
          summary.closed.push(ticket.id)
        }
        if (unresolved(ticket)) {
          summary.unresolved++
          if (ticket.assignedTo) summary.reminders.push({ticket:ticket.id,assignee:ticket.assignedTo})
        }
        if (unattended(ticket,replyFacts(ticket.id),timestamp)) summary.unattended.push(ticket.id)
        if (retentionEligible(ticket,holds.has(ticket.id),timestamp)) {
          summary.eligibleAttachments += (conversations.get(ticket.id) ?? []).reduce((count,row) => count+row.attachments.length,0)
        }
      }
      dayRuns.set(day,summary)
      return structuredClone(summary)
    },
    async report(viewer,filters) {
      await wait()
      if (viewer.role !== 'admin') throw new Error('Support analytics require the Administrator preview.')
      return summarizeSupport([...tickets.values()].map(ticket => {
        const rating = feedback.get(ticket.id)
        const { createdAt,status,queue,category } = ticket
        return {
          ticket:{createdAt,status,queue,category},
          guest:ticket.customerId === null, history:(history.get(ticket.id) ?? []).map(({at,actor,status,operator}) => ({at,actor,status,operator})),
          replies:replyFacts(ticket.id), rating:rating && {rating:rating.rating,at:rating.at},
        }
      }),filters,currentTime())
    },
    async reminders(viewer) {
      await wait()
      if (viewer.role !== 'staff') return []
      const summary = dayRuns.get(manilaDay(currentTime()))
      return (summary?.reminders ?? []).filter(reminder => {
        const ticket = find(viewer,reminder.ticket)
        return ticket && unresolved(ticket) && ticket.assignedTo === reminder.assignee
      }).map(reminder => ({...reminder}))
    },
  }
}

export const supportPreview = createSupportPreview(undefined, undefined, undefined, supportOrders)
