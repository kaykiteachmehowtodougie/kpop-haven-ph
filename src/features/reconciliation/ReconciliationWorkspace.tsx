import { ConsolidatedLedger } from './ConsolidatedLedger'
import { useState, type ReactNode } from 'react'
import { useAdmin } from '../../admin/context'
import { branches } from '../../admin/model'
import { auditFixtureAction } from '../../admin/security-audit/events'
import { useAuditEntry } from '../../admin/security-audit/useAuditEntry'
import { usePageTitle } from '../../hooks/usePageTitle'
import { electronicMethods, isMethod, paymentLabel, pesos, positiveAmount, transactionInstant } from '../payment-preview/model'
import { paymentAdmin, paymentStaff } from '../payment-preview/service'
import { ticketDate } from '../support/tickets'
import '../support/support.css'
import './reconciliation.css'
import { accountKey, dayStates, discrepancyTypes, emptyFilters, filteredSlices, registerStates, totals, type Audit, type Filters } from './model'
import { reconciliationDataset, reconciliationExport, reconciliationReport } from './reports'
import { reconciliation } from './service'

type View = ReturnType<typeof reconciliation.read>
type WorkspaceViewer = typeof paymentAdmin | typeof paymentStaff
const value = (data: FormData, key: string) => String(data.get(key) ?? '')
const details = (data: FormData) => ({ note:value(data,'note'), evidence:value(data,'evidence') })
const methodLabel = (method: string) => isMethod(method) ? paymentLabel(method) : 'Wallet ledger'
const manila = (at: string) => ticketDate(at) + ' (Manila)'
const options = (items: readonly string[]) => items.map(item => <option key={item}>{item}</option>)
const methodOptions = electronicMethods.map(item => <option key={item} value={item}>{paymentLabel(item)}</option>)

function EvidenceFields() {
  return <>
    <label className="support-field">Investigation notes<textarea name="note" required rows={2} maxLength={400} /></label>
    <label className="support-field">Fictional evidence reference<input name="evidence" required placeholder="DEMO-STATEMENT-ABC" maxLength={65} /></label>
  </>
}

function Form({ label, children, save, refresh }: {
  label: string; children: ReactNode; save: (data: FormData) => void; refresh: () => void
}) {
  const [feedback,setFeedback] = useState<{ text:string; error:boolean }>()
  return <form aria-label={label} onSubmit={event => {
    event.preventDefault()
    try { save(new FormData(event.currentTarget)); setFeedback({text:'Fictional record saved.',error:false}) }
    catch (problem) { setFeedback({text:problem instanceof Error ? problem.message : 'The fictional record could not be saved.',error:true}) }
    finally { refresh() }
  }}>
    <fieldset className="support-fields">
      {children}
      <div><button type="submit" className="btn btn-secondary row-action">{label}</button></div>
      {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
    </fieldset>
  </form>
}

function AuditHistory({ entries }: { entries: (Audit & { status?:string; state?:string; result?:string })[] }) {
  if (!entries.length) return <p>No review history yet.</p>
  return <ul className="support-list">{entries.map((entry,index) => <li key={index}>
    <div><strong>{entry.status ?? entry.state ?? entry.result ?? entry.actor}</strong><p>{entry.note}</p>
      <p>{entry.evidence} · {entry.actor} · {manila(entry.at)}</p></div>
  </li>)}</ul>
}

function ProviderEntry({ viewer,data,refresh }: { viewer:WorkspaceViewer; data:View; refresh:() => void }) {
  const [method,setMethod] = useState('gcash')
  const [kind,setKind] = useState<'receipt'|'refund'>('receipt')
  const [account,setAccount] = useState('')
  const accountOptions = data.accounts.filter(row => row.method === method).map(row => accountKey(row.code,row.version))
  return <section className="support-card panel">
    <h2>Record provider transaction</h2>
    <p>Record an independently observed fictional statement entry. Customer proof alone does not confirm cash.</p>
    <Form label="Record fictional provider transaction" refresh={refresh} save={values => {
      const time = transactionInstant(value(values,'at'))
      const amount = positiveAmount(value(values,'amount'))
      if (!time || !amount || !isMethod(method)) throw new Error('Enter a valid Manila date and time and a positive PHP amount.')
      reconciliation.record(viewer,{ kind,method,account,amount,at:time.toISOString(),reference:value(values,'reference'),
        order:value(values,'order'),notes:value(values,'note'),evidence:value(values,'evidence'),refund:value(values,'refund') })
    }}>
      <div className="support-filters">
        {viewer.role === 'admin' && <label className="support-field">Direction<select name="kind" value={kind} onChange={event => setKind(event.target.value === 'refund' ? 'refund' : 'receipt')}>
          <option value="receipt">Incoming receipt</option><option value="refund">External refund</option>
        </select></label>}
        <label className="support-field">Payment method<select name="method" value={method} onChange={event => {setMethod(event.target.value);setAccount('')}}>{methodOptions}</select></label>
        <label className="support-field">Receiving account version<select name="account" value={account} required onChange={event => setAccount(event.target.value)}>
          <option value="">Choose a receiving account</option>{options(accountOptions)}
        </select></label>
        <label className="support-field">Fictional provider reference<input name="reference" required maxLength={60} placeholder="DEMO-RECEIPT-ABC" /></label>
        <label className="support-field">Actual amount (PHP)<input name="amount" required inputMode="decimal" /></label>
        <label className="support-field">Transaction date and time (Manila)<input name="at" type="datetime-local" required /></label>
        <label className="support-field">Related order<select name="order" required={viewer.role === 'staff'}>
          <option value="">{viewer.role === 'admin' ? 'Unknown or not yet attributed' : 'Choose an assigned order'}</option>
          {data.orders.map(row => <option key={row.id} value={row.id}>{row.id} · {row.branch}</option>)}
        </select></label>
        {kind === 'refund' && <label className="support-field">Recorded refund<select name="refund">
          <option value="">Unlinked outflow</option>{data.refunds.filter(row => row.account === account).map(row =>
            <option key={row.id} value={row.id}>{row.id} · {pesos(row.amount)}</option>)}
        </select></label>}
      </div>
      <EvidenceFields />
    </Form>
    {viewer.role === 'admin' && <details className="support-card">
      <summary>Recorded external outflows ({data.providerRefunds.length})</summary>
      <ul className="support-list">{data.providerRefunds.map(row => <li key={row.id}><div>
        <strong>{row.id} · {pesos(row.amount)} · {row.reference}</strong>
        <p>{methodLabel(row.method)} · {row.account} · {manila(row.at)}</p>
        <p>{row.notes} · {row.evidence} · {row.actor} · {manila(row.recordedAt)}</p>
      </div></li>)}</ul>
    </details>}
  </section>
}

function Register({ viewer,data,refresh }: { viewer:WorkspaceViewer; data:View; refresh:() => void }) {
  const [filter,setFilter] = useState('')
  const rows = data.register.filter(row => !filter || row.status === filter)
  return <section className="support-card panel">
    <h2>Unmatched payment register</h2>
    <label className="support-field">Receipt status<select value={filter} onChange={event => setFilter(event.target.value)}>
      <option value="">All receipt statuses</option>{options(registerStates)}
    </select></label>
    {!rows.length && <p role="status">No receipts match this view.</p>}
    {rows.map(row => <details key={row.receipt.id} className="support-card" data-receipt={row.receipt.id}>
      <summary>{row.receipt.id} · {row.status} · {pesos(row.receipt.amount)}</summary>
      <p>{methodLabel(row.receipt.method)} · {row.receipt.account} · {row.match?.branch ?? 'Unattributed'}</p>
      <p>{row.receipt.reference} · {manila(row.receipt.at)}</p>
      <p>{row.receipt.evidence} · Recorded by {row.receipt.actor} at {manila(row.receipt.recordedAt)}</p>
      <p>{row.receipt.notes}</p>
      {row.receipt.order && <p>Reported order: {row.receipt.order}</p>}
      {row.match && <p>Allocated to {row.match.order}.</p>}
      {row.refundedBy && <p>External refund evidence linked: {row.refundedBy}.</p>}
      <p>Assigned reviewer: {row.reviewer ?? 'Unassigned'}</p>
      <h3>Matching suggestions</h3>
      {row.suggestions.length ? <ul>{row.suggestions.map(item => <li key={item.target || item.order}>
        {item.strength} · {item.order} · {pesos(item.amount)}{item.target && ' · ' + item.target}
      </li>)}</ul> : <p>No eligible suggestions. An Administrator can leave this receipt unresolved.</p>}
      <p>Suggestions are advisory and never allocate a receipt.</p>
      <AuditHistory entries={row.audit} />
      {row.status !== 'Matched' && row.status !== 'Refunded' && <>
        <Form label="Save receipt investigation" refresh={refresh}
          save={values => reconciliation.investigate(viewer,row.receipt.id,{ kind:value(values,'action') === 'assign' ? 'assign' : 'note',...details(values) })}>
          <label className="support-field">Investigation action<select name="action"><option value="note">Add investigation note</option><option value="assign">Assign to me</option></select></label>
          <EvidenceFields />
        </Form>
        {viewer.role === 'admin' && <>
          <Form label="Approve receipt allocation" refresh={refresh} save={values => {
            const order = value(values,'order')
            const target = row.suggestions.find(item => item.order === order && item.target)?.target
            reconciliation.investigate(viewer,row.receipt.id,{kind:'match',order,target,confirmed:values.has('confirm'),...details(values)})
          }}>
            <label className="support-field">Order to allocate<select name="order" required defaultValue="">
              <option value="">Choose an order</option>{data.orders.map(item => <option key={item.id} value={item.id}>{item.id} · {item.branch}</option>)}
            </select></label>
            <label><input type="checkbox" name="confirm" required /> I independently confirmed this fictional allocation.</label>
            <EvidenceFields />
          </Form>
          <Form label="Link confirmed external refund" refresh={refresh} save={values =>
            reconciliation.investigate(viewer,row.receipt.id,{kind:'refund',target:value(values,'outflow'),confirmed:values.has('confirm'),...details(values)})}>
            <label className="support-field">Recorded provider outflow<select name="outflow" required defaultValue="">
              <option value="">Choose an external outflow</option>
              {data.providerRefunds.filter(item => !item.refund && item.account === row.receipt.account).map(item =>
                <option key={item.id} value={item.id}>{item.id} · {pesos(item.amount)}</option>)}
            </select></label>
            <label><input type="checkbox" name="confirm" required /> I confirmed the fictional provider outflow.</label>
            <EvidenceFields />
          </Form>
        </>}
      </>}
    </details>)}
  </section>
}

function Daily({ data,viewer,refresh }: { data:View; viewer:WorkspaceViewer; refresh:() => void }) {
  const [selected,setSelected] = useState(data.reviewDay)
  const day = data.days.find(row => row.day === selected)
  const summary = totals(day?.slices ?? [])
  const cash = [
    ['Recorded verified receipts',summary.verifiedGross],['Actual provider receipts',summary.actualGross],
    ['Recorded refunds',summary.recordedRefund],['Actual external refunds',summary.actualRefund],
    ['Recorded net external collections',summary.recordedNet],['Actual net external collections',summary.actualNet],
    ['Applied external receipts',summary.applied],['Verified partial payments',summary.partial],
    ['Outstanding excess',summary.outstandingExcess],['Unmatched receipts',summary.unmatched],
    ['Store credit issued',summary.walletIssue],['Store credit consumed',summary.walletUse],
    ['Wallet restorations',summary.walletRestore],['Wallet corrections',summary.adjustment],
    ['Explained difference',summary.explained],['Unexplained difference',summary.unexplained],
  ] as const
  return <section className="support-card panel">
    <h2>{viewer.role === 'admin' ? 'Daily reconciliation' : 'Branch preparation'}</h2>
    <label className="support-field">Manila business date<input type="date" value={selected} onChange={event => setSelected(event.target.value)} /></label>
    {viewer.role === 'staff' ? <>
      <p>Prepare reconciliation information for {viewer.branch}. An Administrator reviews organization-wide totals.</p>
      <Form key={selected} label="Submit branch preparation" refresh={refresh}
        save={values => reconciliation.submitBranch(viewer,selected,details(values))}><EvidenceFields /></Form>
    </> : day ? <>
      <p className="support-status" data-day-status={day.state}>{day.state}</p>
      {day.changesPending && <p role="alert">New source activity awaits a correction. The approved snapshot remains frozen.</p>}
      <dl className="support-meta" aria-label="Organization-wide daily totals">{cash.map(([label,amount]) => <div key={label}><dt>{label}</dt><dd>{pesos(amount)}</dd></div>)}</dl>
      <h3>Branch and receiving account breakdown</h3>
      <ul className="support-list">{day.slices.map(row => <li key={[row.method,row.account,row.branch].join('|')}>
        <div><strong>{row.branch} · {methodLabel(row.method)} · {row.account}</strong>
          <p>Actual receipts {pesos(row.amounts.actualGross)} · Verified receipts {pesos(row.amounts.verifiedGross)} · Refund outflow {pesos(row.amounts.actualRefund)}</p>
          <p>{row.cases.filter(item => item.status !== 'Resolved').length} outstanding discrepancies</p>
        </div>
      </li>)}</ul>
      <h3>Approval history</h3><AuditHistory entries={day.history} />
      {day.state !== 'Approved' && <Form key={selected} label="Record daily review decision" refresh={refresh}
        save={values => reconciliation.reviewDay(viewer,selected,value(values,'decision') === 'approve' ? 'approve' : 'submit',details(values))}>
        <label className="support-field">Decision<select name="decision"><option value="submit">Submit for review</option><option value="approve">Approve balanced reconciliation</option></select></label>
        <EvidenceFields />
      </Form>}
    </> : <p>No activity for this business date.</p>}
    <h3>Branch preparation history</h3>
    <AuditHistory entries={(data.preparation.find(row => row.day === selected)?.notes ?? []).map(row => ({ ...row,state:row.branch }))} />
  </section>
}

function Discrepancies({ data,refresh }: { data:View; refresh:() => void }) {
  const [filter,setFilter] = useState('')
  const items = data.days.flatMap(day => day.slices.flatMap(row => row.cases)).filter(item => !filter || item.type === filter)
  return <section className="support-card panel">
    <h2>Financial discrepancies</h2>
    <label className="support-field">Discrepancy type<select value={filter} onChange={event => setFilter(event.target.value)}>
      <option value="">All discrepancy types</option>{options(discrepancyTypes)}
    </select></label>
    {!items.length && <p>No discrepancies match this view.</p>}
    {items.map(item => <details key={item.id} className="support-card">
      <summary>{item.type} · {item.status}</summary>
      <p>{item.day} · {item.branch} · {methodLabel(item.method)} · {item.account}</p><p>{item.detail}</p>
      <AuditHistory entries={item.audit} />
      {item.status !== 'Resolved' && <Form label="Record discrepancy decision" refresh={refresh} save={values => {
        const decision = value(values,'decision')
        reconciliation.annotate(paymentAdmin,item.id,decision === 'resolve' || decision === 'explain' ? decision : 'investigate',details(values))
      }}>
        <label className="support-field">Case decision<select name="decision">
          <option value="investigate">Continue investigation</option><option value="explain">Explain without resolving</option>
          {item.processOnly && <option value="resolve">Resolve blocked classification or duplicate attempt</option>}
        </select></label>
        <EvidenceFields />
      </Form>}
    </details>)}
  </section>
}

function Reports({ data }: { data:View }) {
  useAuditEntry('Sensitive report access', true)
  const [filters,setFilters] = useState(emptyFilters)
  const [error,setError] = useState('')
  const change = (key: keyof Filters, value: string) => { setFilters(prior => ({ ...prior,[key]:value })); setError('') }
  const invalid = Boolean(filters.from && filters.to && filters.from > filters.to)
  const rows = invalid ? [] : filteredSlices(data.days,filters)
  const report = reconciliationReport(rows)
  const download = (format: 'csv'|'xlsx'|'pdf') => {
    setError('')
    try {
      const content = reconciliationExport(report,format)
      const mime = { csv:'text/csv;charset=utf-8',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',pdf:'application/pdf' }[format]
      const url = URL.createObjectURL(new Blob([content],{ type:mime }))
      try { const link = document.createElement('a'); link.href = url; link.download = 'fictional-reconciliation.' + format; link.click() }
      finally { setTimeout(() => URL.revokeObjectURL(url),1000) }
      auditFixtureAction('Report export', true)
    } catch { auditFixtureAction('Report export', false, undefined, 'precondition'); setError('The report could not be exported. Try again.') }
  }
  return <section className="support-card panel reconciliation-report">
    <h2>Fictional reconciliation reports</h2>
    <div className="support-filters" aria-label="Reconciliation report filters">
      <label className="support-field">From date<input type="date" value={filters.from} onChange={event => change('from',event.target.value)} /></label>
      <label className="support-field">Through date<input type="date" value={filters.to} onChange={event => change('to',event.target.value)} /></label>
      <label className="support-field">Payment method<select value={filters.method} onChange={event => change('method',event.target.value)}>
        <option value="">All payment methods</option>{methodOptions}<option value="wallet">Wallet ledger</option>
      </select></label>
      {([
        ['account','Receiving account',[...data.accounts.map(row => accountKey(row.code,row.version)),'Wallet ledger']],
        ['branch','Branch',[...branches,'Unattributed']],['state','Reconciliation status',dayStates],
        ['discrepancy','Discrepancy type',discrepancyTypes],['register','Unmatched receipt status',registerStates],
      ] as const).map(([key,label,values]) => <label className="support-field" key={key}>{label}
        <select value={filters[key]} onChange={event => change(key,event.target.value)}><option value="">All</option>{options(values)}</select>
      </label>)}
    </div>
    {invalid && <p role="alert">The from date must be on or before the through date.</p>}
    {error && <p role="alert">{error}</p>}
    <div className="support-actions" aria-label="Reconciliation report exports">
      <button type="button" className="row-action" disabled={!rows.length} onClick={() => download('csv')}>Download CSV</button>
      <button type="button" className="row-action" disabled={!rows.length} onClick={() => download('xlsx')}>Download Excel</button>
      <button type="button" className="row-action" disabled={!rows.length} onClick={() => download('pdf')}>Download PDF</button>
      <button type="button" className="row-action" disabled={!rows.length} onClick={() => {
        try { window.print() } catch { setError('The report could not be printed. Try again.') }
      }}>Print summary</button>
    </div>
    {rows.length ? <table id="reconciliation-report" className="support-report-table">
      <caption>{reconciliationDataset}</caption>
      <thead><tr><th scope="col">Section</th><th scope="col">Measure</th><th scope="col">Value</th></tr></thead>
      <tbody>{report.rows.map((row,index) => <tr key={index}><td>{row.section}</td><th scope="row">{row.measure}</th><td>{row.value}</td></tr>)}</tbody>
    </table> : <p role="status">No reconciliation activity matches these filters.</p>}
  </section>
}

export default function ReconciliationWorkspace() {
  usePageTitle('Electronic reconciliation preview')
  const { role, preview } = useAdmin()
  const branch = preview?.actor?.branch ?? 'Talisay'
  const viewer: WorkspaceViewer = role === 'admin' ? paymentAdmin : { role: 'staff', branch }
  const [tab,setTab] = useState('Daily')
  const [,setRevision] = useState(0)
  const refresh = () => setRevision(value => value + 1)
  const tabs = role === 'admin' ? ['Daily','Provider entry','Payment register','Discrepancies','Reports','Consolidated ledger'] : ['Daily','Provider entry','Payment register']
  const selected = tabs.includes(tab) ? tab : 'Daily'
  const data = reconciliation.read(viewer)
  return <div className="support-page reconciliation-workspace">
    <div className="page-heading"><div><h1>Electronic reconciliation</h1>
      <p>Fictional preview · {role === 'admin' ? 'Administrator, all branches' : `${branch} Staff`}</p></div></div>
    <div className="support-actions" role="group" aria-label="Reconciliation workspace">
      {tabs.map(item => <button className="row-action" type="button" key={item} aria-pressed={selected === item} onClick={() => setTab(item)}>{item}</button>)}
    </div>
    {selected === 'Daily' && <Daily key={role} data={data} viewer={viewer} refresh={refresh} />}
    {selected === 'Provider entry' && <ProviderEntry key={role} data={data} viewer={viewer} refresh={refresh} />}
    {selected === 'Payment register' && <Register key={role} data={data} viewer={viewer} refresh={refresh} />}
    {selected === 'Discrepancies' && role === 'admin' && <Discrepancies data={data} refresh={refresh} />}
    {selected === 'Consolidated ledger' && role === 'admin' && <ConsolidatedLedger />}
    {selected === 'Reports' && role === 'admin' && <Reports data={data} />}
  </div>
}
