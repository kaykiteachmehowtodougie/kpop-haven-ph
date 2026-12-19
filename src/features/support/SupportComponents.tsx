import { useCallback, useEffect, useState } from 'react'
import { supportPreview } from './preview-service.ts'
import {
  categoryLabel, supportStatuses, ticketDate, ticketTransitions,
  type SupportStatus, type SupportTicket, type TicketViewer,
} from './tickets.ts'
import './support.css'

type ReadState<T> = { status: 'loading' | 'error' } | { status: 'ready'; data: T }

export function useSupportRead<T>(load: () => Promise<T>, keepPrevious = false) {
  const [request, setRequest] = useState(0)
  const [result, setResult] = useState<{ load: typeof load; request: number; state: ReadState<T> }>()

  useEffect(() => {
    let current = true
    load().then(
      data => { if (current) setResult({ load, request, state: { status: 'ready', data } }) },
      () => { if (current) setResult({ load, request, state: { status: 'error' } }) },
    )
    return () => { current = false }
  }, [load, request])

  const state: ReadState<T> = result?.load === load
    && (result.request === request || (keepPrevious && result.state.status === 'ready')) ? result.state : { status: 'loading' }
  const refresh = useCallback(() => setRequest(value => value + 1), [])
  return { state, refresh }
}

export function SupportReadFeedback({ status, retry }: { status: 'loading' | 'error'; retry: () => void }) {
  if (status === 'loading') return <p role="status">Loading support tickets…</p>
  return <div className="support-actions">
    <p role="alert">Support tickets could not load.</p>
    <button className="btn btn-secondary row-action" type="button" onClick={retry}>Try again</button>
  </div>
}

export function TicketStatus({ status }: { status: SupportStatus }) {
  return <span className="support-status" data-status={status}>{supportStatuses[status]}</span>
}

export function TicketActivity({ unread, latestActivity }: { unread: number; latestActivity: string }) {
  return <div className="support-activity">
    {unread > 0 && <span className="support-status">{unread} unread</span>}
    <small>Latest activity <time dateTime={latestActivity}>{ticketDate(latestActivity)}</time></small>
  </div>
}

export function TicketSummary({ ticket }: { ticket: SupportTicket }) {
  return <>
    <dl className="support-meta">
      <div><dt>Reference</dt><dd>{ticket.id}</dd></div>
      <div><dt>Category</dt><dd>{categoryLabel(ticket.category)}</dd></div>
      <div><dt>Queue</dt><dd>{ticket.queue}</dd></div>
      <div><dt>Related order</dt><dd>{ticket.orderReference ?? 'None'}</dd></div>
      <div><dt>Assigned to</dt><dd>{ticket.assignedTo ?? 'Unassigned'}</dd></div>
      <div><dt>Submitted (Manila)</dt><dd><time dateTime={ticket.createdAt}>{ticketDate(ticket.createdAt)}</time></dd></div>
    </dl>
    <p className="support-description">{ticket.description}</p>
  </>
}

export function TicketStatusActions({ ticket, viewer, onChange }: {
  ticket: SupportTicket; viewer: TicketViewer; onChange: () => void
}) {
  const [updating, setUpdating] = useState(false)
  const [error, setError] = useState('')
  const [reason, setReason] = useState('')
  const actions = ticketTransitions(viewer, ticket, supportPreview.currentTime())
  if (!actions.length) return null

  const actionLabel: Partial<Record<SupportStatus, string>> = {
    closed: 'Confirm resolution', reopened: ticket.status === 'resolved' ? 'Disagree with resolution' : 'Reopen ticket',
    assigned: 'Assign ticket', escalated:'Escalate to Admin', in_progress: 'Move to in progress',
    awaiting_customer: 'Await customer', resolved: 'Mark resolved',
  }
  return <div className="support-actions">
    {(actions.includes('reopened') || actions.includes('escalated')) && <label className="support-field">
      {actions.includes('escalated') ? 'Escalation reason' : 'Reopening or disagreement reason'}
      <input value={reason} maxLength={300} onChange={event => setReason(event.target.value)} />
    </label>}
    {actions.map(status => <button className={viewer.role === 'customer' ? 'btn btn-secondary' : 'row-action'} disabled={updating} key={status}
      type="button" onClick={async () => {
        setUpdating(true)
        setError('')
        try {
          await supportPreview.changeStatus(viewer, ticket.id, status, status === 'reopened' || status === 'escalated' ? reason : undefined)
          setReason('')
          onChange()
        } catch (error) {
          setError(error instanceof Error ? error.message : 'The status could not be updated. Try again.')
        } finally {
          setUpdating(false)
        }
      }}>{actionLabel[status] ?? supportStatuses[status]}</button>)}
    {updating && <p role="status">Updating status…</p>}
    {error && <p role="alert">{error}</p>}
  </div>
}
