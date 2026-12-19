import { useCallback, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import { previewCustomer, supportPreview } from './preview-service.ts'
import { SupportReadFeedback, TicketActivity, TicketStatus, TicketStatusActions, TicketSummary, useSupportRead } from './SupportComponents'
import { SupportOrderPicker } from './SupportOrderPicker'
import TicketConversation from './TicketConversation'
import { CustomerFeedback, StatusHistory } from './SupportLifecycle'
import {
  categoriesFor, categoryLabel, emptyTicketDraft, supportQueues, ticketDate, ticketLimits, validateTicket,
  type TicketDraft, type TicketIssues,
} from './tickets.ts'

const fixtureNotice = 'Local preview with fictional data. Use sample details only. Changes are cleared when you reload.'
const readHistory = () => supportPreview.list(previewCustomer)

export function TicketForm({ guest = false }: { guest?: boolean }) {
  const [draft, setDraft] = useState(emptyTicketDraft)
  const [issues, setIssues] = useState<TicketIssues>({})
  const [failure, setFailure] = useState(false)
  const [pending, setPending] = useState(false)
  const [receipt, setReceipt] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const navigate = useNavigate()
  const submitter = guest ? { role: 'guest' } as const : previewCustomer

  function field(key: keyof TicketDraft, value: string) {
    setDraft(previous => ({ ...previous, [key]: value }))
    if (issues[key]) setIssues(previous => ({ ...previous, [key]: undefined }))
  }
  const control = (key: keyof TicketDraft) => ({
    id: 'support-' + key,
    name: key,
    value: draft[key],
    required: true,
    'aria-invalid': issues[key] ? true : undefined,
    'aria-describedby': issues[key] ? 'support-' + key + '-error' : undefined,
  })
  const feedback = (key: keyof TicketDraft) => issues[key] && <small className="support-field-error" id={'support-' + key + '-error'}>{issues[key]}</small>

  if (receipt) return <section className="support-card" aria-labelledby="inquiry-receipt">
    <h2 id="inquiry-receipt">Preview inquiry received</h2>
    <p role="status">Your sample reference is <strong>{receipt}</strong>. No message was sent.</p>
    <Link to="/help" className="btn btn-secondary">Back to Help</Link>
  </section>

  return <form ref={form} noValidate className="support-form" aria-label={guest ? 'Guest inquiry form' : 'Support ticket form'}
    onSubmit={async event => {
      event.preventDefault()
      if (pending) return
      const validation = validateTicket(draft, submitter.role)
      setIssues(validation)
      setFailure(false)
      const first = Object.keys(validation)[0]
      if (first) {
        form.current?.querySelector<HTMLElement>('[name="' + first + '"]')?.focus()
        return
      }
      setPending(true)
      try {
        const { id } = await supportPreview.submit(submitter, draft)
        if (guest) setReceipt(id)
        else navigate('/account/support/' + id)
      } catch {
        setFailure(true)
      } finally {
        setPending(false)
      }
    }}>
    <fieldset disabled={pending} className="support-fields">
      <div className="support-field">
        <label htmlFor="support-category">Category</label>
        <select {...control('category')} onChange={event => field('category', event.target.value)}>
          <option value="">Select a category</option>
          {categoriesFor(submitter.role).map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        {feedback('category')}
      </div>
      {!guest && <div className="support-field">
        <label htmlFor="support-queue">Support queue</label>
        <select {...control('queue')} onChange={event => field('queue', event.target.value)}>
          {supportQueues.map(queue => <option key={queue} value={queue}>{queue === 'Central' ? 'Central support' : queue}</option>)}
        </select>
        {feedback('queue')}
      </div>}
      {!guest && <SupportOrderPicker rows={supportPreview.ordersFor(previewCustomer)} value={draft.orderReference ?? ''} onChange={value => field('orderReference', value)} />}
      <div className="support-field">
        <label htmlFor="support-subject">Subject</label>
        <input {...control('subject')} maxLength={ticketLimits.subjectMax} onChange={event => field('subject', event.target.value)} />
        {feedback('subject')}
      </div>
      <div className="support-field">
        <label htmlFor="support-description">Describe your inquiry</label>
        <textarea {...control('description')} maxLength={ticketLimits.descriptionMax} rows={5}
          onChange={event => field('description', event.target.value)} />
        {feedback('description')}
      </div>
      {Object.values(issues).some(Boolean) && <p role="alert">Review the highlighted fields before continuing.</p>}
      {failure && <p role="alert">The inquiry could not be saved. Your entries are still here. Try again.</p>}
      <div className="support-actions">
        <button className="btn btn-primary" type="submit">{guest ? 'Submit preview inquiry' : 'Create preview ticket'}</button>
        {pending && <p role="status">Saving preview inquiry…</p>}
      </div>
    </fieldset>
  </form>
}

export function GuestInquiryPage() {
  usePageTitle('Guest inquiry')
  return <div className="content-section support-page">
    <div className="shop-heading">
      <Link to="/help">Back to Help</Link>
      <h1>Guest inquiry</h1>
      <p>{fixtureNotice}</p>
    </div>
    <section className="support-card">
      <h2>General questions</h2>
      <p>For an order or payment issue, use the verified customer preview. Guest inquiries go to central support.</p>
      <Link to="/account/support">Open customer preview</Link>
      <TicketForm guest />
    </section>
  </div>
}

export function CustomerTicketHistory() {
  usePageTitle('My support tickets')
  const { state, refresh } = useSupportRead(readHistory)
  return <section className="account-section support-page">
    <div className="support-heading">
      <h2>My support tickets</h2>
      <Link className="btn btn-primary" to="/account/support/new">New ticket</Link>
    </div>
    <p>Verified customer preview. {fixtureNotice}</p>
    {state.status !== 'ready' ? <SupportReadFeedback status={state.status} retry={refresh} />
      : !state.data.length ? <p>You have no support tickets in this preview.</p>
        : <ul className="support-list" aria-label="My tickets">
          {state.data.map(ticket => <li key={ticket.id}>
            <div><Link to={'/account/support/' + ticket.id}>{ticket.subject}</Link>
              <p>{ticket.id} · {categoryLabel(ticket.category)} · {ticketDate(ticket.createdAt)}</p></div>
            <div className="support-activity"><TicketStatus status={ticket.status} />
              {ticket.statusUpdates > 0 && <span>{ticket.statusUpdates} status {ticket.statusUpdates === 1 ? 'update' : 'updates'}</span>}
              <TicketActivity unread={ticket.unread} latestActivity={ticket.latestActivity} /></div>
          </li>)}
        </ul>}
  </section>
}

export function NewCustomerTicket() {
  usePageTitle('New support ticket')
  return <section className="account-section support-page">
    <Link to="/account/support">Back to my tickets</Link>
    <h2>New support ticket</h2>
    <p>Verified customer preview. {fixtureNotice} Leave out contact details, payment references and private order information.</p>
    <TicketForm />
  </section>
}

export function CustomerTicketDetail() {
  usePageTitle('Support ticket')
  const { ticketId } = useParams()
  const load = useCallback(() => supportPreview.get(previewCustomer, ticketId ?? ''), [ticketId])
  const { state, refresh } = useSupportRead(load,true)
  return <section className="account-section support-page">
    <Link to="/account/support">Back to my tickets</Link>
    {state.status !== 'ready' ? <SupportReadFeedback status={state.status} retry={refresh} />
      : !state.data ? <><h2>Ticket unavailable</h2><p role="status">This ticket is unavailable in your preview.</p></>
        : <>
          <div className="support-heading"><h2>{state.data.subject}</h2><TicketStatus status={state.data.status} /></div>
          <p>Fictional ticket details</p>
          <TicketSummary ticket={state.data} />
          <TicketStatusActions key={state.data.id} ticket={state.data} viewer={previewCustomer} onChange={refresh} />
          <StatusHistory ticket={state.data} />
          <CustomerFeedback key={'feedback-'+state.data.id} ticket={state.data} viewer={previewCustomer} onChange={refresh} />
          <TicketConversation key={state.data.id} ticket={state.data} viewer={previewCustomer} onActivity={refresh} />
        </>}
  </section>
}
