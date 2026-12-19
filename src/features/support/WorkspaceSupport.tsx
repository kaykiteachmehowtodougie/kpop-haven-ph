import { useCallback, useMemo, useState } from 'react'
import { useAdmin } from '../../admin/context'
import { usePageTitle } from '../../hooks/usePageTitle'
import { previewAdmin, supportPreview } from './preview-service.ts'
import { SupportReadFeedback, TicketActivity, TicketStatus, TicketStatusActions, TicketSummary, useSupportRead } from './SupportComponents'
import TicketConversation from './TicketConversation'
import { WorkspaceLifecycle } from './SupportLifecycle'
import { SupportOrderPicker } from './SupportOrderPicker'
import { eligibleOperators } from './operators.ts'
import { StaffReminders, SupportAnalytics, SupportAutomation } from './SupportDesk'
import {
  categoryLabel, emptyTicketFilters, filterTickets, supportCategories, supportQueues, supportStatuses, ticketDate,
  type SupportQueue, type SupportTicket, type TicketFilters,
} from './tickets.ts'

type WorkspaceViewer = Extract<import('./tickets.ts').TicketViewer, { role: 'admin' | 'staff' }>

function ReassignTicket({ ticket, onChange }: { ticket: SupportTicket; onChange: () => void }) {
  const [queue, setQueue] = useState(ticket.queue)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <form className="support-actions" onSubmit={async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await supportPreview.reassign(previewAdmin, ticket.id, queue, reason)
      onChange()
    } catch {
      setError('The queue could not be updated. Try again.')
    } finally {
      setBusy(false)
    }
  }}>
    <label className="support-field">Reassign queue
      <select disabled={busy} value={queue} onChange={event => {
        const selected = supportQueues.find(value => value === event.target.value)
        if (selected) setQueue(selected)
      }}>
        {supportQueues.map(value => <option key={value}>{value}</option>)}
      </select>
    </label>
    <label className="support-field">Queue reassignment reason<input required maxLength={300} value={reason} onChange={event => setReason(event.target.value)} /></label>
    <button type="submit" className="row-action" disabled={busy || queue === ticket.queue}>Move ticket</button>
    {busy && <p role="status">Moving ticket…</p>}
    {error && <p role="alert">{error}</p>}
  </form>
}

function AssignmentDetails({ viewer, ticket, refresh }: { viewer: WorkspaceViewer; ticket: SupportTicket; refresh: () => void }) {
  const load = useCallback(() => supportPreview.get(viewer, ticket.id), [viewer, ticket.id])
  const { state } = useSupportRead(load)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [reference, setReference] = useState('')
  const orders = supportPreview.ordersFor(viewer, ticket.id)
  const linked = orders.find(order => order.reference === ticket.orderReference)

  async function save(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await action(); refresh() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'The ticket could not be updated.') }
    finally { setBusy(false) }
  }

  return <section aria-label="Operator assignment and related order">
    {ticket.status !== 'closed' && (ticket.status !== 'escalated' || viewer.role === 'admin') && <form className="support-actions" onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      void save(() => supportPreview.assignOperator(viewer, ticket.id, String(data.get('operator')), String(data.get('reason'))))
    }}>
      <label className="support-field">Support operator
        <select name="operator" required defaultValue=""><option value="">Choose an operator</option>
          {eligibleOperators(ticket.queue).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </label>
      <label className="support-field">Assignment reason<input name="reason" required maxLength={300} /></label>
      <button type="submit" className="row-action" disabled={busy}>Save operator assignment</button>
    </form>}
    {state.status === 'ready' && !!state.data?.assignments?.length && <details>
      <summary>Assignment history</summary>
      <ol>{state.data.assignments.map((item, index) => <li key={index}>
        {ticketDate(item.at)} · {item.actor} · {item.from ?? 'Unassigned'} ({item.fromQueue}) → {item.to} ({item.queue}) · {item.reason}
      </li>)}</ol>
    </details>}
    {linked && <p>{linked.reference} · {ticketDate(linked.date)} · {linked.status} · {linked.products}</p>}
    {ticket.customerId && !ticket.orderReference && ticket.status !== 'closed' && <form className="support-actions" onSubmit={event => {
      event.preventDefault()
      void save(() => supportPreview.linkOrder(viewer, ticket.id, reference))
    }}>
      <SupportOrderPicker rows={orders} value={reference} onChange={setReference} />
      <button type="submit" className="row-action" disabled={busy || !reference}>Link order</button>
    </form>}
    {error && <p role="alert">{error}</p>}
  </section>
}

const queueOptions = (queues: readonly SupportQueue[]) => queues.map(queue => <option key={queue} value={queue}>{queue}</option>)

function WorkspaceQueue({ viewer }: { viewer: WorkspaceViewer }) {
  const admin = viewer.role === 'admin'
  const queues = admin ? supportQueues : viewer.branches
  const load = useCallback(() => supportPreview.list(viewer), [viewer])
  const { state, refresh } = useSupportRead(load, true)
  const [filters, setFilters] = useState(emptyTicketFilters)
  const [selected, setSelected] = useState('')
  const [assignment, setAssignment] = useState('')
  const visible = state.status === 'ready' ? state.data : []
  const assignees = [...new Set(visible.flatMap(ticket => ticket.assignedTo ? [ticket.assignedTo] : []))].sort()
  const rows = filterTickets(visible, filters).filter(ticket => !assignment ||
    (assignment === 'unassigned' ? !ticket.assignedTo : ticket.assignedTo === assignment))
  const detail = state.status === 'ready' ? state.data.find(ticket => ticket.id === selected) : undefined

  function field(name: keyof TicketFilters, value: string) {
    setFilters(previous => ({ ...previous, [name]: value }))
  }
  return <>
    <section className="panel support-card" aria-labelledby="support-queue-title">
      <div className="support-heading">
        <div><h2 id="support-queue-title">{admin ? 'Organization queue' : 'Assigned branch queue'}</h2>
          <p>Oldest received first · Manila time</p></div>
        <button className="row-action" type="button" onClick={refresh}>Refresh tickets</button>
      </div>
      <div className="support-filters" role="group" aria-label="Ticket filters">
        <label className="support-field">Search tickets
          <input type="search" value={filters.search} placeholder="Reference or subject"
            onChange={event => field('search', event.target.value)} />
        </label>
        <label className="support-field">Branch / queue
          <select value={filters.queue} onChange={event => field('queue', event.target.value)}>
            <option value="">{admin ? 'All queues' : 'All assigned branches'}</option>
            {queueOptions(queues)}
          </select>
        </label>
        <label className="support-field">Category
          <select value={filters.category} onChange={event => field('category', event.target.value)}>
            <option value="">All categories</option>
            {supportCategories.map(category => <option key={category.id} value={category.id}>{category.label}</option>)}
          </select>
        </label>
        <label className="support-field">Status
          <select value={filters.status} onChange={event => field('status', event.target.value)}>
            <option value="">All statuses</option>
            {Object.entries(supportStatuses).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
          </select>
        </label>
        <label className="support-field">Assignment<select value={assignment} onChange={event => setAssignment(event.target.value)}>
          <option value="">All assignments</option><option value="unassigned">Unassigned queue</option>
          {assignees.map(name => <option key={name}>{name}</option>)}
        </select></label>
        <div className="support-actions"><button type="button" className="row-action" onClick={() => { setFilters(emptyTicketFilters); setAssignment('') }}>Clear filters</button></div>
      </div>
      {state.status !== 'ready' ? <SupportReadFeedback status={state.status} retry={refresh} />
        : !rows.length ? <p role="status">{state.data.length ? 'No tickets match these filters.' : 'No tickets in your queue.'}</p>
          : <ul className="support-list support-queue" aria-label="Support queue">
            {rows.map(ticket => <li key={ticket.id} data-ticket-id={ticket.id}>
              <div>
                <button className="support-ticket-link" type="button" onClick={() => setSelected(ticket.id)}
                  aria-expanded={selected === ticket.id && Boolean(detail)}>{ticket.subject}</button>
                <p>{ticket.id} · {categoryLabel(ticket.category)} · {ticket.queue}</p>
              </div>
              <div className="support-queue-status"><TicketStatus status={ticket.status} />
                <span>{ticket.assignedTo ?? 'Unassigned'}</span>
                {ticket.latestAssignment && <span>Assignment updated {ticketDate(ticket.latestAssignment)}</span>}
                <time dateTime={ticket.createdAt}>{ticketDate(ticket.createdAt)}</time>
                <TicketActivity unread={ticket.unread} latestActivity={ticket.latestActivity} /></div>
            </li>)}
          </ul>}
    </section>
    {detail && <section className="panel support-card support-detail" aria-labelledby="workspace-ticket-title">
      <div className="support-heading">
        <h2 id="workspace-ticket-title">{detail.subject}</h2>
        <button className="row-action" type="button" onClick={() => setSelected('')}>Close details</button>
      </div>
      <TicketStatus status={detail.status} />
      <TicketSummary ticket={detail} />
      <TicketStatusActions key={detail.id} viewer={viewer} ticket={detail} onChange={refresh} />
      {admin && detail.status !== 'closed'
        && <ReassignTicket key={detail.id + detail.queue} ticket={detail} onChange={refresh} />}
      <AssignmentDetails key={detail.id + detail.updatedAt + (detail.assignedTo ?? '')} viewer={viewer} ticket={detail} refresh={refresh} />
      <WorkspaceLifecycle key={detail.id + detail.status + detail.updatedAt} id={detail.id} viewer={viewer} />
      <TicketConversation key={'thread-' + detail.id} ticket={detail} viewer={viewer} onActivity={refresh} />
    </section>}
  </>
}

export default function WorkspaceSupport() {
  usePageTitle('Support tickets')
  const { role, preview } = useAdmin()
  const branch = preview?.actor?.branch ?? 'Talisay'
  const viewer = useMemo<WorkspaceViewer>(() => role === 'admin' ? previewAdmin : { role: 'staff', branches: [branch] }, [role, branch])
  const [view,setView] = useState<'queue'|'automation'|'analytics'>('queue')
  const current = role === 'admin' ? view : 'queue'
  return <div className="support-page">
    <div className="page-heading">
      <div><h1>Support tickets</h1>
        <p>{role === 'admin' ? 'Administrator preview · all fictional support queues'
          : `Staff preview · assigned to ${branch}`}.</p></div>
    </div>
    <p>Local preview with fictional data. Changes are cleared when you reload.</p>
    {role === 'admin' && <div className="support-actions" role="group" aria-label="Support workspace">
      <button className="row-action" aria-pressed={current === 'queue'} onClick={() => setView('queue')}>Ticket queue</button>
      <button className="row-action" aria-pressed={current === 'automation'} onClick={() => setView('automation')}>Automation preview</button>
      <button className="row-action" aria-pressed={current === 'analytics'} onClick={() => setView('analytics')}>Support analytics</button>
    </div>}
    {viewer.role === 'staff' && <StaffReminders viewer={viewer} />}
    {current === 'queue' && <WorkspaceQueue key={role === 'admin' ? role : branch} viewer={viewer} />}
    {current === 'automation' && <SupportAutomation />}
    {current === 'analytics' && <SupportAnalytics />}
  </div>
}
