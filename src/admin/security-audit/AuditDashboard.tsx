import { useState, useSyncExternalStore } from 'react'
import { PageHeading, PanelHead, DataTable } from '../components/Workspace'
import { useAdmin } from '../context'
import { demoCsv } from '../csv'
import { branches } from '../model'
import { manilaDay } from '../../features/support/calendar'
import { permitsFixture } from './authorization'
import { auditActions, auditFixtureAction, auditSnapshot, orderedAudit, subscribeAudit } from './events'
import { useAuditEntry } from './useAuditEntry'

const categories = [...new Set(Object.values(auditActions))]
const manilaTime = (at: number) => new Date(at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })
const columns = ['Reference', 'Manila time', 'Category', 'Actor', 'Role', 'Branch', 'Action', 'Outcome']

export default function AuditDashboard() {
  const { preview } = useAdmin()
  const actor = preview?.actor
  const allowed = !!actor && !!preview && permitsFixture({ ...actor, verified: preview.security.entryAllowed }, 'audit')
  useAuditEntry('Audit access', allowed)
  const events = useSyncExternalStore(subscribeAudit, auditSnapshot)
  const [filters, setFilters] = useState({ query: '', from: '', through: '', category: '', actor: '', branch: '', outcome: '' })
  const [selected, select] = useState('')
  const [exportText, setExportText] = useState('')
  const [reviewed, setReviewed] = useState('')
  if (!allowed) return <p role="status">Administrator access is required for security audit history.</p>

  function filter(key: keyof typeof filters, value: string) {
    setFilters(current => ({ ...current, [key]: value }))
    setExportText('')
  }
  const invalid = Boolean(filters.from && filters.through && filters.from > filters.through)
  const filtered = invalid ? [] : orderedAudit(events).filter(event => {
    const day = manilaDay(new Date(event.at).toISOString())
    return (!filters.from || day >= filters.from) && (!filters.through || day <= filters.through) &&
      (!filters.category || event.category === filters.category) && (!filters.actor || event.actor.id === filters.actor) &&
      (!filters.branch || event.actor.branch === filters.branch) && (!filters.outcome || (filters.outcome === 'success') === event.ok) &&
      [event.reference, event.action, event.category, event.target, event.actor.id].join(' ').toLowerCase().includes(filters.query.trim().toLowerCase())
  })
  const detail = filtered.find(event => event.reference === selected)
  const cellValues = (event: typeof events[number]) => [event.reference, manilaTime(event.at), event.category, event.actor.id, event.actor.role,
    event.actor.branch ?? '—', event.action, event.ok ? 'Success' : 'Denied or rejected']
  return <>
    <PageHeading title="Security audit" description="Fictional organization history. Dates use Asia/Manila." />
    <section className="panel data-panel">
      <PanelHead title="Find events" />
      <div className="admin-form branch-preview-form">
        <label>Search audit events<input type="search" value={filters.query} onChange={event => filter('query', event.target.value)} /></label>
        <label>From<input type="date" value={filters.from} onChange={event => filter('from', event.target.value)} /></label>
        <label>Through<input type="date" value={filters.through} onChange={event => filter('through', event.target.value)} /></label>
        <label>Category<select value={filters.category} onChange={event => filter('category', event.target.value)}><option value="">All categories</option>{categories.map(item => <option key={item}>{item}</option>)}</select></label>
        <label>Actor<select value={filters.actor} onChange={event => filter('actor', event.target.value)}><option value="">All actors</option>{[...new Set(events.map(event => event.actor.id))].sort().map(item => <option key={item}>{item}</option>)}</select></label>
        <label>Branch<select value={filters.branch} onChange={event => filter('branch', event.target.value)}><option value="">All branches</option>{branches.map(item => <option key={item}>{item}</option>)}</select></label>
        <label>Outcome<select value={filters.outcome} onChange={event => filter('outcome', event.target.value)}><option value="">All outcomes</option><option value="success">Success</option><option value="failure">Denied or rejected</option></select></label>
      </div>
      {invalid && <p role="alert">The start date must be on or before the end date.</p>}
      <button className="row-action" type="button" disabled={!filtered.length} onClick={() => {
        setExportText(demoCsv(columns, filtered.map(cellValues), 'Fictional security audit'))
        auditFixtureAction('Report export', true)
      }}>Preview filtered export</button>
      {exportText && <label className="admin-form">Redacted CSV preview<textarea readOnly rows={5} value={exportText} /></label>}
    </section>
    <section className="panel data-panel">
      <PanelHead title="Event history" description="Newest events first. The preview retains the latest 500 events in this tab." />
      <DataTable label="Security audit events" columns={[...columns, 'Details']} empty={filtered.length ? undefined : 'No events match these filters.'}>
        {filtered.map(event => <tr key={event.reference}>{cellValues(event).map((value, index) => <td key={index}>{value}</td>)}
          <td><button type="button" className="row-action" onClick={() => select(event.reference)} aria-label={`Inspect ${event.reference}`}>Inspect</button></td></tr>)}
      </DataTable>
    </section>
    {detail && <section className="panel data-panel" aria-label="Audit event details"><PanelHead title={`Event ${detail.reference}`} />
      <dl><dt>Correlation</dt><dd>{detail.correlation}</dd><dt>Target</dt><dd>{detail.target ?? 'Withheld or unavailable'}</dd>
        <dt>Previous value</dt><dd>{detail.before?.join(' · ') || '—'}</dd><dt>New value</dt><dd>{detail.after?.join(' · ') || '—'}</dd>
        <dt>Reason</dt><dd>{detail.reason === 'scope' ? 'Outside stated scope' : detail.reason === 'precondition' ? 'Required checks were not met' : detail.reason === 'fixture-review' ? 'Fictional workflow' : '—'}</dd></dl>
    </section>}
    <section className="panel data-panel"><PanelHead title="Review-only security procedures" description="These acknowledgments record a review. They do not change settings or grant access." />
      <button type="button" className="row-action" onClick={() => { auditFixtureAction('Security configuration', true, undefined, 'fixture-review'); setReviewed('Security configuration review recorded.') }}>Record security configuration review</button>{' '}
      <button type="button" className="row-action" onClick={() => { auditFixtureAction('Emergency access review', true, undefined, 'fixture-review'); setReviewed('Emergency access procedure review recorded.') }}>Record emergency procedure review</button>
      {reviewed && <p role="status">{reviewed}</p>}
    </section>
  </>
}
