import { manilaDay, manilaStart, reportPeriodKey, type ReportPeriod } from './calendar.ts'
import { unattended, type ReplyFact, type StatusEvent } from './lifecycle.ts'
import { categoryLabel, supportStatuses, supportQueues, type SupportTicket } from './tickets.ts'

export type AnalyticsFilters = { from: string; to: string; queue: string; category: string; status: string; period: ReportPeriod }
export const defaultAnalyticsFilters: AnalyticsFilters = { from: '', to: '', queue: '', category: '', status: '', period: 'daily' }
export type AnalyticsTicket = {
  ticket: Pick<SupportTicket, 'createdAt' | 'status' | 'category' | 'queue'>
  guest: boolean
  history: readonly Omit<StatusEvent, 'reason'>[]
  replies: readonly ReplyFact[]
  rating?: { rating: number; at: string }
}
export type ReportRow = { section: string; measure: string; value: string | number }
export type SupportReport = { rows: ReportRow[]; total: number }

export function analyticsIssue({ from, to }: AnalyticsFilters) {
  if ((from && !manilaStart(from)) || (to && !manilaStart(to))) return 'Enter valid Manila calendar dates.'
  if (from && to && from > to) return 'The end date must be on or after the start date.'
  return ''
}
function mean(values: readonly number[]) {
  return values.length ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2)) : 'N/A'
}
const hours = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / 3_600_000
function count(values: Map<string, number>, key: string) { values.set(key, (values.get(key) ?? 0) + 1) }

export function summarizeSupport(facts: readonly AnalyticsTicket[], filters: AnalyticsFilters, now: Date): SupportReport {
  const issue = analyticsIssue(filters)
  if (issue) throw new Error(issue)
  const selected = facts.filter(({ ticket }) => {
    const day = manilaDay(ticket.createdAt)
    return (!filters.from || day >= filters.from) && (!filters.to || day <= filters.to)
      && (!filters.queue || ticket.queue === filters.queue) && (!filters.category || ticket.category === filters.category)
      && (!filters.status || ticket.status === filters.status)
  })
  const rows: ReportRow[] = []
  const add = (section: string, measure: string, value: string | number) => rows.push({ section, measure, value })
  const responses: number[] = [], resolutions: number[] = [], ratings: number[] = []
  const categories = new Map<string, number>(), periods = new Map<string, number>(), staff = new Map<string, number>()
  const months = new Map<string, number[]>()
  let reopened = 0, escalated = 0, unattendedCount = 0, guests = 0
  for (const { ticket, guest, history, replies, rating } of selected) {
    const operators = replies.filter(reply => reply.role !== 'customer')
    const first = operators[0]
    const resolved = history.find(event => event.status === 'resolved')
    if (first) responses.push(hours(ticket.createdAt, first.at))
    if (resolved) resolutions.push(hours(ticket.createdAt, resolved.at))
    reopened += Number(history.some(event => event.status === 'reopened'))
    escalated += Number(history.some(event => event.status === 'escalated'))
    unattendedCount += Number(unattended(ticket, replies, now))
    guests += Number(guest)
    count(categories, categoryLabel(ticket.category))
    count(periods, reportPeriodKey(ticket.createdAt, filters.period))
    for (const reply of operators) count(staff, reply.actor + ' · Public replies')
    for (const event of history) if (event.operator) count(staff, event.actor + ' · Status actions')
    if (rating) {
      ratings.push(rating.rating)
      const month = reportPeriodKey(rating.at, 'monthly')
      months.set(month, [...(months.get(month) ?? []), rating.rating])
    }
  }
  add('Filters', 'As of (Manila)', manilaDay(now))
  add('Filters', 'Received from', filters.from || 'Any date')
  add('Filters', 'Received through', filters.to || 'Any date')
  add('Filters', 'Branch / queue', filters.queue || 'All queues')
  add('Filters', 'Category', filters.category ? categoryLabel(filters.category as SupportTicket['category']) : 'All categories')
  add('Filters', 'Status', filters.status ? supportStatuses[filters.status as SupportTicket['status']] : 'All statuses')
  add('Filters', 'Report period', filters.period)
  for (const [measure, value] of [
    ['Total tickets', selected.length], ['Guest inquiries', guests], ['Registered inquiries', selected.length - guests],
    ['Average first response (hours)', mean(responses)], ['First response sample', responses.length],
    ['Average first resolution (hours)', mean(resolutions)], ['First resolution sample', resolutions.length],
    ['Tickets ever reopened', reopened], ['Tickets ever escalated', escalated], ['Unattended tickets', unattendedCount],
    ['Average satisfaction (out of 5)', mean(ratings)], ['Rated tickets', ratings.length],
  ] as const) add('Overview', measure, value)
  for (const [status, label] of Object.entries(supportStatuses)) add('Status breakdown', label, selected.filter(fact => fact.ticket.status === status).length)
  for (const queue of supportQueues) add('Branch / queue', queue, selected.filter(fact => fact.ticket.queue === queue).length)
  for (const [key, value] of [...categories].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) add('Common concerns by category', key, value)
  for (const [key, value] of [...periods].sort()) add('Tickets received by period', key, value)
  for (const [key, value] of [...staff].sort()) add('Staff and Admin activity', key, value)
  for (const [key, values] of [...months].sort()) add('Monthly satisfaction trend', key, `${mean(values)} / 5 (${values.length} rated)`)
  return { rows, total: selected.length }
}
