import { manilaDaysBetween } from './calendar.ts'
import type { SupportStatus, SupportTicket } from './tickets.ts'

export type StatusEvent = { status: SupportStatus; at: string; actor: string; operator?: boolean; reason?: string }
export type Feedback = { rating: number; comment: string; at: string }
export type ReplyFact = { at: string; role: 'customer' | 'staff' | 'admin'; actor: string }
export type AutomationSummary = {
  day: string
  total: number
  unresolved: number
  unattended: string[]
  eligibleAttachments: number
  closed: string[]
  reminders: { ticket: string; assignee: string }[]
}

const pending = new Set<SupportStatus>(['submitted','assigned','in_progress','awaiting_customer','escalated','reopened'])
export const unresolved = (ticket: Pick<SupportTicket,'status'>) => pending.has(ticket.status)

export function unattended(ticket: Pick<SupportTicket,'status'|'createdAt'>, replies: readonly ReplyFact[], now: Date) {
  if (!unresolved(ticket) || ticket.status === 'awaiting_customer') return false
  const last = replies.at(-1)
  return (!last || last.role === 'customer') && manilaDaysBetween(last?.at ?? ticket.createdAt, now) >= 3
}

export function closureEligible(ticket: SupportTicket, protectedTicket: boolean, now: Date) {
  return ticket.status === 'resolved' && ticket.resolvedAt !== null
    && !protectedTicket && manilaDaysBetween(ticket.resolvedAt, now) >= 7
}

export function retentionEligible(ticket: SupportTicket, protectedTicket: boolean, now: Date) {
  return ticket.status === 'closed' && ticket.closedAt !== null
    && !protectedTicket && manilaDaysBetween(ticket.closedAt, now) >= 90
}

export function feedbackIssue(rating: number, comment: string) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return 'Select a rating from one to five stars.'
  return comment.trim().length > 500 ? 'Keep feedback to 500 characters or fewer.' : ''
}
