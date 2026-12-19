import { useCallback, useState } from 'react'
import { supportPreview, type TicketRecord } from './preview-service.ts'
import { SupportReadFeedback, useSupportRead } from './SupportComponents'
import { supportStatuses, ticketDate, type TicketViewer } from './tickets.ts'
import { feedbackIssue } from './lifecycle.ts'

export function StatusHistory({ ticket }: { ticket: TicketRecord }) {
  return <section className="support-conversation" aria-label="Status updates">
    <h3>Status updates</h3>
    {ticket.statusUpdates > 0 && <p role="status">{ticket.statusUpdates} new status {ticket.statusUpdates === 1 ? 'update' : 'updates'}</p>}
    <p role="status">Latest status · {supportStatuses[ticket.status]}</p>
    <ol className="support-thread">
      {ticket.history.map((event,index) => <li className="support-message" key={index}>
        <strong>{supportStatuses[event.status]}</strong> · {event.actor} · <time dateTime={event.at}>{ticketDate(event.at)}</time>
        {event.reason && <p>{event.reason}</p>}
      </li>)}
    </ol>
  </section>
}

function DisputeProtection({ ticket, viewer, refresh }: { ticket: TicketRecord; viewer: TicketViewer; refresh: () => void }) {
  const [reason,setReason] = useState(ticket.protection?.reason ?? '')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  async function save(value: string) {
    setBusy(true); setError('')
    try { await supportPreview.protect(viewer,ticket.id,value); setReason(value); refresh() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Protection could not be saved.') }
    finally { setBusy(false) }
  }
  return <form className="support-fields" onSubmit={event => {
    event.preventDefault()
    if (!reason.trim()) { setError('Enter a protection reason.'); return }
    void save(reason)
  }}>
    <h3>Dispute and investigation protection</h3>
    <p>{ticket.protection?.reason ? 'Protected from automatic closure and attachment deletion.'
      : ticket.protection?.retentionEligible ? 'Attachments are eligible after 90 calendar days. The preview does not delete files.'
        : 'No active protection. Attachments are not currently eligible for deletion.'}</p>
    <label className="support-field">Protection reason
      <input value={reason} maxLength={300} onChange={event => setReason(event.target.value)} />
    </label>
    <div className="support-actions">
      <button className="row-action" type="submit" disabled={busy}>Save protection</button>
      {ticket.protection?.reason && <button className="row-action" type="button" disabled={busy} onClick={() => void save('')}>Release protection</button>}
    </div>
    {error && <p role="alert">{error}</p>}
  </form>
}

export function WorkspaceLifecycle({ id, viewer }: { id: string; viewer: TicketViewer }) {
  const load = useCallback(() => supportPreview.get(viewer,id),[viewer,id])
  const { state,refresh } = useSupportRead(load,true)
  if (state.status !== 'ready') return <SupportReadFeedback status={state.status} retry={refresh} />
  if (!state.data) return <p role="status">Status history is unavailable.</p>
  return <>
    <StatusHistory ticket={state.data} />
    {viewer.role === 'admin' && <DisputeProtection ticket={state.data} viewer={viewer} refresh={refresh} />}
  </>
}

export function CustomerFeedback({ ticket, viewer, onChange }: { ticket: TicketRecord; viewer: TicketViewer; onChange: () => void }) {
  const [rating,setRating] = useState(0)
  const [comment,setComment] = useState('')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  if (ticket.feedback) return <p role="status">Thank you. Your support rating of {ticket.feedback.rating} out of 5 was saved.</p>
  if (ticket.status !== 'closed') return null
  return <form className="support-conversation" noValidate onSubmit={async event => {
    event.preventDefault()
    const issue = feedbackIssue(rating,comment)
    setError(issue)
    if (issue || busy) return
    setBusy(true)
    try { await supportPreview.rate(viewer,ticket.id,rating,comment); onChange() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Feedback could not be saved.') }
    finally { setBusy(false) }
  }}>
    <h3>Rate your support experience</h3>
    <p>Optional feedback for the support team.</p>
    <fieldset className="support-fields" disabled={busy}>
      <legend>Stars</legend>
      <div className="support-audience">
        {[1,2,3,4,5].map(value => <label key={value}>
          <input type="radio" name="support-rating" value={value} checked={rating === value} onChange={() => setRating(value)} />
          {value} {value === 1 ? 'star' : 'stars'}
        </label>)}
      </div>
    </fieldset>
    <label className="support-field">Written feedback (optional)
      <textarea rows={3} maxLength={500} value={comment} onChange={event => setComment(event.target.value)} />
    </label>
    <button className="support-thread-button" type="submit" disabled={busy}>Submit support feedback</button>
    {error && <p role="alert">{error}</p>}
  </form>
}
