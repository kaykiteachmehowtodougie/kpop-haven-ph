import { useCallback, useState, type FormEvent } from 'react'
import { auditFixtureAction } from '../../admin/security-audit/events'
import { useAuditEntry } from '../../admin/security-audit/useAuditEntry'
import { demoCsv } from '../../admin/csv'
import { defaultAnalyticsFilters, analyticsIssue, type AnalyticsFilters, type ReportRow, type SupportReport } from './analytics.ts'
import { manilaDay, type ReportPeriod } from './calendar.ts'
import type { AutomationSummary } from './lifecycle.ts'
import { previewAdmin, supportPreview } from './preview-service.ts'
import { reportCells, reportColumns, reportDataset, supportPdf, supportXlsx } from './report-exports.ts'
import { SupportReadFeedback, useSupportRead } from './SupportComponents'
import { supportCategories, supportQueues, supportStatuses } from './tickets.ts'

export function SupportAutomation() {
  const [day,setDay] = useState(() => manilaDay(supportPreview.currentTime()))
  const [result,setResult] = useState<AutomationSummary>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  return <section className="panel support-card" aria-labelledby="support-automation-title">
    <h2 id="support-automation-title">Daily support simulation</h2>
    <p>Run one fictional Manila day at a time. Running a later day advances the preview clock. Repeating a day returns its saved summary and creates no extra reminders.</p>
    <form className="support-actions" onSubmit={async event => {
      event.preventDefault()
      setBusy(true); setError('')
      try { setResult(await supportPreview.runDay(previewAdmin,day)) }
      catch (failure) { setError(failure instanceof Error ? failure.message : 'The day could not be simulated.') }
      finally { setBusy(false) }
    }}>
      <label className="support-field">Manila date
        <input type="date" required value={day} onChange={event => setDay(event.target.value)} />
      </label>
      <button className="row-action" type="submit" disabled={busy}>{busy ? 'Simulating…' : 'Simulate day'}</button>
      {error && <p role="alert">{error}</p>}
    </form>
    {result && <section className="support-conversation" aria-label="Organization daily summary">
      <h3>Organization daily summary · {result.day}</h3>
      <p role="status">{result.total} tickets · {result.unresolved} unresolved · {result.closed.length} closed by simulation · {result.eligibleAttachments} attachments eligible</p>
      <h4>Unattended for Admin review</h4>
      <p>{result.unattended.join(', ') || 'No unattended tickets for this day.'}</p>
      <h4>Assigned staff reminders</h4>
      {result.reminders.length
        ? <ul>{result.reminders.map(item => <li key={item.ticket}>{item.ticket} · {item.assignee}</li>)}</ul>
        : <p>No assigned reminders for this day.</p>}
    </section>}
  </section>
}

export function StaffReminders({ viewer }: { viewer: Extract<import('./tickets.ts').TicketViewer, { role: 'staff' }> }) {
  const readStaffReminders = useCallback(() => supportPreview.reminders(viewer), [viewer])
  const {state,refresh} = useSupportRead(readStaffReminders)
  return <section className="panel support-card" aria-labelledby="my-reminders">
    <h2 id="my-reminders">Assigned ticket reminders</h2>
    {state.status !== 'ready' ? <SupportReadFeedback status={state.status} retry={refresh} />
      : state.data.length ? <ul>{state.data.map(item=><li key={item.ticket}>{item.ticket} · Unresolved</li>)}</ul>
        : <p>No reminders for your branch on this preview day.</p>}
  </section>
}

function download(file: string, source: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([source],{type}))
  try {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = file
    anchor.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url),1000)
  }
}

function ReportView({ report }: { report: SupportReport }) {
  const sections = new Map<string,ReportRow[]>()
  for (const row of report.rows) sections.set(row.section,[...(sections.get(row.section) ?? []),row])
  return <div id="support-report" className="support-page">
    <h2>Support report</h2>
    <p>{reportDataset}</p>
    {!report.total && <p role="status">No tickets match the selected report filters.</p>}
    {[...sections].map(([section,rows]) => <table className="support-report-table" key={section}>
      <caption>{section}</caption>
      <thead><tr><th scope="col">Measure</th><th scope="col">Value</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.measure}><th scope="row">{row.measure}</th><td>{row.value}</td></tr>)}</tbody>
    </table>)}
  </div>
}

export function SupportAnalytics() {
  useAuditEntry('Sensitive report access', true)
  const [draft,setDraft] = useState(defaultAnalyticsFilters)
  const [applied,setApplied] = useState(defaultAnalyticsFilters)
  const [error,setError] = useState('')
  const [exportError,setExportError] = useState('')
  const load = useCallback(() => supportPreview.report(previewAdmin,applied),[applied])
  const {state,refresh} = useSupportRead(load)
  const set = (key: keyof AnalyticsFilters,value: string) => setDraft(previous=>({...previous,[key]:value}))
  function apply(event: FormEvent) {
    event.preventDefault()
    const issue=analyticsIssue(draft)
    setError(issue)
    if (!issue) setApplied({...draft})
  }
  const report = state.status === 'ready' ? state.data : null
  function runExport(action: () => void) {
    setExportError('')
    try { action(); auditFixtureAction('Report export', true) }
    catch { auditFixtureAction('Report export', false, undefined, 'precondition'); setExportError('The report could not be exported. Try again.') }
  }
  const periods: ReportPeriod[] = ['daily','weekly','monthly','yearly']
  return <section className="panel support-card support-analytics" aria-label="Support analytics">
    <form className="support-filters" aria-label="Support report filters" onSubmit={apply} noValidate>
      <label className="support-field">Received from<input type="date" value={draft.from} onChange={event=>set('from',event.target.value)} /></label>
      <label className="support-field">Received through<input type="date" value={draft.to} onChange={event=>set('to',event.target.value)} /></label>
      <label className="support-field">Report branch<select value={draft.queue} onChange={event=>set('queue',event.target.value)}>
        <option value="">All queues</option>{supportQueues.map(queue=><option key={queue}>{queue}</option>)}</select></label>
      <label className="support-field">Report category<select value={draft.category} onChange={event=>set('category',event.target.value)}>
        <option value="">All categories</option>{supportCategories.map(category=><option key={category.id} value={category.id}>{category.label}</option>)}</select></label>
      <label className="support-field">Report status<select value={draft.status} onChange={event=>set('status',event.target.value)}>
        <option value="">All statuses</option>{Object.entries(supportStatuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label className="support-field">Report period<select value={draft.period} onChange={event=>set('period',event.target.value)}>
        {periods.map(period=><option key={period} value={period}>{period[0].toUpperCase()+period.slice(1)}</option>)}</select></label>
      <button className="row-action" type="submit">Apply report filters</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {state.status !== 'ready' && <SupportReadFeedback status={state.status} retry={refresh} />}
    {report && <>
      <div className="support-actions" aria-label="Report exports">
        <button className="row-action" type="button" onClick={() => runExport(() => download('support-report.csv','\uFEFF' + demoCsv(reportColumns,reportCells(report),reportDataset),'text/csv;charset=utf-8'))}>Download CSV</button>
        <button className="row-action" type="button" onClick={() => runExport(() => download('support-report.xlsx',supportXlsx(report),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))}>Download Excel</button>
        <button className="row-action" type="button" onClick={() => runExport(() => download('support-report.pdf',supportPdf(report),'application/pdf'))}>Download PDF</button>
        <button className="row-action" type="button" onClick={() => runExport(() => window.print())}>Print report</button>
      </div>
      {exportError && <p role="alert">{exportError}</p>}
      <ReportView report={report} />
    </>}
  </section>
}
