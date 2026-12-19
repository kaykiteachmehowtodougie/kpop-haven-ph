import { branches } from '../../admin/model.ts'
import { manilaDaysBetween } from './calendar.ts'

export const supportQueues = ['Central', ...branches] as const
export type SupportQueue = typeof supportQueues[number]

export const supportCategories = [
  { id: 'general', label: 'General inquiry', guest: true },
  { id: 'catalog', label: 'Products and availability', guest: true },
  { id: 'preorders', label: 'Pre-order information', guest: true },
  { id: 'policy', label: 'Store and delivery information', guest: true },
  { id: 'account', label: 'Account help', guest: false },
  { id: 'order', label: 'Order status or changes', guest: false },
  { id: 'payment', label: 'Payment or proof', guest: false },
  { id: 'delivery', label: 'Delivery or pickup for an order', guest: false },
  { id: 'damage', label: 'Missing, incorrect or damaged item', guest: false },
  { id: 'returns', label: 'Returns, cancellations or refunds', guest: false },
] as const
export type SupportCategory = typeof supportCategories[number]['id']

export const supportStatuses = {
  submitted: 'Submitted',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  awaiting_customer: 'Awaiting Customer Response',
  escalated: 'Escalated to Admin',
  resolved: 'Resolved',
  closed: 'Closed',
  reopened: 'Reopened',
} as const
export type SupportStatus = keyof typeof supportStatuses

export type TicketViewer =
  | { role: 'customer'; customerId: string }
  | { role: 'staff'; branches: readonly Exclude<SupportQueue, 'Central'>[] }
  | { role: 'admin' }
export type TicketSubmitter = Extract<TicketViewer, { role: 'customer' }> | { role: 'guest' }

export type SupportTicket = {
  id: string
  customerId: string | null
  category: SupportCategory
  queue: SupportQueue
  subject: string
  description: string
  status: SupportStatus
  createdAt: string
  updatedAt: string
  closedAt: string | null
  resolvedAt: string | null
  assignedTo: string | null
  orderReference?: string
}

export type TicketDraft = { category: string; queue: string; subject: string; description: string; orderReference?: string }
export type TicketIssues = Partial<Record<keyof TicketDraft, string>>

export const ticketLimits = { subjectMin: 5, subjectMax: 100, descriptionMin: 15, descriptionMax: 1000 }
export const emptyTicketDraft: TicketDraft = { category: '', queue: 'Central', subject: '', description: '' }

export function categoriesFor(role: TicketSubmitter['role']) {
  return supportCategories.filter(category => role === 'customer' || category.guest)
}

export function categoryLabel(id: SupportCategory) {
  return supportCategories.find(category => category.id === id)?.label ?? id
}

export function validateTicket(draft: TicketDraft, role: TicketSubmitter['role']): TicketIssues {
  const errors: TicketIssues = {}
  const subjectLength = draft.subject.trim().length
  const descriptionLength = draft.description.trim().length
  if (!categoriesFor(role).some(category => category.id === draft.category)) errors.category = 'Select an inquiry category.'
  if (!supportQueues.some(queue => queue === draft.queue) || (role === 'guest' && draft.queue !== 'Central')) {
    errors.queue = 'Select an available support queue.'
  }
  if (subjectLength < ticketLimits.subjectMin || subjectLength > ticketLimits.subjectMax) {
    errors.subject = `Enter a subject from ${ticketLimits.subjectMin} to ${ticketLimits.subjectMax} characters.`
  }
  if (descriptionLength < ticketLimits.descriptionMin || descriptionLength > ticketLimits.descriptionMax) {
    errors.description = `Enter a description from ${ticketLimits.descriptionMin} to ${ticketLimits.descriptionMax} characters.`
  }
  return errors
}

export function canViewTicket(viewer: TicketViewer, ticket: SupportTicket) {
  if (viewer.role === 'admin') return true
  if (viewer.role === 'customer') return ticket.customerId === viewer.customerId
  return viewer.role === 'staff' && ticket.queue !== 'Central' && viewer.branches.includes(ticket.queue)
}

export type TicketFilters = { search: string; queue: string; category: string; status: string }
export const emptyTicketFilters: TicketFilters = { search: '', queue: '', category: '', status: '' }

export function filterTickets<T extends SupportTicket>(rows: readonly T[], filters: TicketFilters) {
  const search = filters.search.trim().toLowerCase()
  return rows.filter(ticket =>
    (!filters.queue || ticket.queue === filters.queue)
    && (!filters.category || ticket.category === filters.category)
    && (!filters.status || ticket.status === filters.status)
    && (!search || `${ticket.id} ${ticket.subject}`.toLowerCase().includes(search)),
  ).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || (a.id < b.id ? -1 : Number(a.id !== b.id)))
}

const operatorTransitions: Record<SupportStatus, readonly SupportStatus[]> = {
  submitted: ['assigned'],
  assigned: ['in_progress', 'awaiting_customer', 'resolved', 'escalated'],
  in_progress: ['awaiting_customer', 'resolved', 'escalated'],
  awaiting_customer: ['in_progress', 'resolved', 'escalated'],
  escalated: ['in_progress', 'resolved'],
  resolved: ['in_progress'],
  closed: [],
  reopened: ['in_progress', 'awaiting_customer', 'resolved', 'escalated'],
}

export function ticketTransitions(viewer: TicketViewer, ticket: SupportTicket, now: Date): readonly SupportStatus[] {
  if (!canViewTicket(viewer, ticket)) return []
  if (ticket.status === 'closed' && ticket.closedAt) {
    const elapsed = manilaDaysBetween(ticket.closedAt, now)
    const customerWindow = elapsed >= 0 && elapsed <= 7
    return (viewer.role === 'customer' && customerWindow) || (viewer.role === 'admin' && elapsed > 7)
      ? ['reopened'] : []
  }
  if (viewer.role === 'customer') return ticket.status === 'resolved' ? ['closed', 'reopened'] : []
  if (ticket.status === 'escalated' && viewer.role !== 'admin') return []
  return operatorTransitions[ticket.status]
}

const manilaFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
})

export function ticketDate(timestamp: string) {
  return manilaFormatter.format(new Date(timestamp))
}
