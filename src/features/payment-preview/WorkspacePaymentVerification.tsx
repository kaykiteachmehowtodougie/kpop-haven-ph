import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useAdmin } from '../../admin/context'
import { branches } from '../../admin/model'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useSupportRead } from '../support/SupportComponents'
import { ticketDate } from '../support/tickets.ts'
import { PaymentReadFeedback, ProofDetails } from './PaymentPreviewParts'
import DiscrepancyPreview from './DiscrepancyPreview'
import { discrepancyLabels } from './discrepancy.ts'
import { electronicMethods, paymentLabel, pesos, rejectionReasons, statusLabels, type AccountVersion, type Viewer } from './model.ts'
import {
  emptyQueueFilters, filterQueue, paymentAdmin, paymentPreview,
  type QueueFilters, type ReviewAction, type ReviewCase,
} from './service.ts'

function AccountEditor({ account, saved }: { account: AccountVersion; saved: () => void }) {
  const [draft, setDraft] = useState(account)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <form aria-label={paymentLabel(account.method) + ' fictional receiving account'} onSubmit={async event => {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      await paymentPreview.saveAccount(paymentAdmin, account.method, draft)
      setNotice('Fictional configuration saved.')
      saved()
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save the sample account.') }
    finally { setBusy(false) }
  }}>
    <fieldset className="support-fields" disabled={busy}>
      <legend>{paymentLabel(account.method)}</legend>
      <label><input type="checkbox" checked={draft.enabled} onChange={event => setDraft({ ...draft, enabled: event.target.checked })} /> Available in the preview</label>
      <label className="support-field">Fictional receiving label
        <input required maxLength={50} value={draft.label} onChange={event => setDraft({ ...draft, label: event.target.value })} />
      </label>
      <label className="support-field">Fictional destination code
        <input required maxLength={37} value={draft.destination} onChange={event => setDraft({ ...draft, destination: event.target.value })} />
      </label>
      <label className="support-field">Sample instructions
        <textarea required rows={3} maxLength={220} value={draft.instructions} onChange={event => setDraft({ ...draft, instructions: event.target.value })} />
      </label>
      <div><button type="submit" className="row-action">Save fictional account</button></div>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  </form>
}

const readAccounts = () => paymentPreview.configuration(paymentAdmin)
function Accounts() {
  const { state, refresh } = useSupportRead(readAccounts, true)
  if (state.status !== 'ready') return <PaymentReadFeedback status={state.status} retry={refresh} />
  return <section className="support-card panel">
    <h2>Fictional receiving accounts</h2>
    <p>Use sample labels, destination codes and instructions. These settings apply only to this payment verification preview.</p>
    {state.data.map(entry => <div className="support-card" key={entry.method}>
      <AccountEditor account={entry.versions.at(-1)!} saved={refresh} />
      <details>
        <summary>{paymentLabel(entry.method)} configuration history ({entry.versions.length})</summary>
        <ul className="support-list">{[...entry.versions].reverse().map(row => <li key={row.version}>
          <div><strong>Version {row.version} · {row.enabled ? 'Available' : 'Paused'}</strong>
            <p>{row.label} · {row.destination}</p><p>{row.instructions}</p>
            <p>{row.author} · {ticketDate(row.at)} (Manila)</p></div>
        </li>)}</ul>
      </details>
    </div>)}
  </section>
}

type ReviewProof = ReviewCase['submissions'][number]
function DecisionForm({ orderId, proof, saved }: { orderId: string; proof: ReviewProof; saved: () => void }) {
  const [mode, setMode] = useState<'receipt' | 'reject'>('receipt')
  const [confirmed, setConfirmed] = useState(false)
  const [confirmedAmount, setAmount] = useState('')
  const [reviewedRisk, setRisk] = useState(false)
  const [reason, setReason] = useState('')
  const [explanation, setExplanation] = useState('')
  const [staffRemark, setRemark] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <form aria-label="Simulated payment decision" onSubmit={async event => {
    event.preventDefault()
    setBusy(true); setError('')
    const action: ReviewAction = mode === 'receipt'
      ? { kind: 'receipt', confirmed, confirmedAmount, reviewedRisk }
      : { kind: 'reject', reason, explanation, staffRemark }
    try { await paymentPreview.decide(paymentAdmin, orderId, proof.id, action); saved() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'The simulated decision could not be saved.') }
    finally { setBusy(false) }
  }}>
    <fieldset className="support-fields" disabled={busy}>
      <legend>Administrator decision preview</legend>
      <label className="support-field">Decision type
        <select value={mode} onChange={event => { setMode(event.target.value === 'reject' ? 'reject' : 'receipt'); setError('') }}>
          <option value="receipt">Confirm receipt</option><option value="reject">Reject evidence</option>
        </select>
      </label>
      {mode === 'receipt' ? <>
        <p>A screenshot or reference number alone does not establish receipt.</p>
        <label><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
          {' '}I manually confirmed actual receipt in the fictional receiving account.</label>
        <label className="support-field">Independently confirmed amount (PHP)
          <input inputMode="decimal" value={confirmedAmount} onChange={event => setAmount(event.target.value)} />
        </label>
        {proof.risk === 'possible-reuse' && <label><input type="checkbox" checked={reviewedRisk} onChange={event => setRisk(event.target.checked)} />
          {' '}I reviewed the possible reference reuse.</label>}
        <div><button type="submit" className="primary">Record simulated receipt</button></div>
      </> : <>
        <label className="support-field">Rejection reason
          <select value={reason} onChange={event => setReason(event.target.value)}>
            <option value="">Choose a reason</option>{rejectionReasons.map(item => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="support-field">{reason === 'Other' ? 'Customer-visible explanation (required)' : 'Customer-visible explanation (optional)'}
          <textarea rows={2} maxLength={300} value={explanation} onChange={event => setExplanation(event.target.value)} />
        </label>
        <label className="support-field">Internal reviewer remarks (optional)
          <textarea rows={2} maxLength={300} value={staffRemark} onChange={event => setRemark(event.target.value)} />
        </label>
        <div><button type="submit" className="row-action">Record simulated rejection</button></div>
      </>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  </form>
}

function RemarkForm({ viewer, orderId, proofId, saved }: { viewer: Viewer; orderId: string; proofId: string; saved: () => void }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <form aria-label="Internal payment remarks" onSubmit={async event => {
    event.preventDefault()
    setBusy(true); setError('')
    try { await paymentPreview.addRemark(viewer, orderId, proofId, value); setValue(''); saved() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save the internal remark.') }
    finally { setBusy(false) }
  }}>
    <fieldset className="support-fields" disabled={busy}>
      <label className="support-field">Internal staff remark
        <textarea rows={2} maxLength={300} value={value} onChange={event => setValue(event.target.value)} />
      </label>
      <div><button type="submit" className="row-action">Save internal remark</button></div>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  </form>
}

function ReviewDetails({ id, viewer, changed }: { id: string; viewer: Viewer; changed: () => void }) {
  const load = useCallback(() => paymentPreview.reviewCase(viewer, id), [viewer, id])
  const { state, refresh } = useSupportRead(load, true)
  const [notice, setNotice] = useState('')
  const saved = (message: string) => { setNotice(message); refresh(); changed() }
  if (state.status !== 'ready') return <PaymentReadFeedback status={state.status} retry={refresh} />
  if (!state.data) return <p role="status">Payment evidence is unavailable.</p>
  const { submissions, branch, payment, events } = state.data
  const latest = submissions.at(-1)
  return <section className="support-card panel" aria-label="Payment review details">
    <h2>{id} · {branch}</h2>
    <DiscrepancyPreview viewer={viewer} order={id} payment={payment} events={events} refresh={() => { refresh(); changed() }} />
    {notice && <p role="status">{notice}</p>}
    {latest && <>
      {latest.risk === 'possible-reuse' && <p className="support-private">Possible reference reuse across fictional orders. Administrator review required.</p>}
      {latest.risk === 'resubmission' && <p>Reference repeated on this payment. Review it as a resubmission.</p>}
      {!latest.decision && viewer.role === 'admin' && <DecisionForm key={latest.id} orderId={id} proof={latest}
        saved={() => saved('Simulated decision recorded.')} />}
      <RemarkForm key={latest.id} orderId={id} proofId={latest.id} viewer={viewer} saved={() => saved('Internal remark saved.')} />
    </>}
    <h3>Submission and verification history</h3>
    {[...submissions].reverse().map(proof => <details key={proof.id} className="support-card" open={proof.id === latest?.id}>
      <summary>{proof.id} · {statusLabels[proof.status]}</summary>
      <ProofDetails viewer={viewer} order={id} proof={proof} />
      {proof.decision && <p>Reviewed by {proof.decision.reviewer}.</p>}
      {proof.staffRemarks.length > 0 && <ul className="support-list" aria-label="Internal remarks">
        {proof.staffRemarks.map((remark, index) => <li key={index}>
          <div><strong>{remark.author}</strong> · {ticketDate(remark.at)} (Manila)<p>{remark.text}</p></div>
        </li>)}
      </ul>}
    </details>)}
  </section>
}

function ReviewQueue({ viewer }: { viewer: Viewer }) {
  const load = useCallback(() => paymentPreview.queue(viewer), [viewer])
  const { state, refresh } = useSupportRead(load, true)
  const [filters, setFilters] = useState(emptyQueueFilters)
  const [selected, setSelected] = useState('')
  const field = (key: keyof QueueFilters, value: string) => setFilters(prior => ({ ...prior, [key]: value }))
  const rows = state.status === 'ready' ? filterQueue(state.data, filters) : []
  return <>
    <section className="support-card panel">
      <h2>Payment review queue</h2>
      <p>One current submission per fictional order. Older evidence stays in its submission history.</p>
      <div className="support-filters" role="group" aria-label="Payment review filters">
        <label className="support-field">Search payments<input type="search" value={filters.search} onChange={event => field('search', event.target.value)} placeholder="Order or reference" /></label>
        <label className="support-field">Submission date (Manila)<input type="date" value={filters.date} onChange={event => field('date', event.target.value)} /></label>
        <label className="support-field">Branch<select value={filters.branch} onChange={event => field('branch', event.target.value)}>
          <option value="">All visible branches</option>{(viewer.role === 'staff' ? [viewer.branch] : branches).map(branch => <option key={branch}>{branch}</option>)}
        </select></label>
        <label className="support-field">Payment method<select value={filters.method} onChange={event => field('method', event.target.value)}>
          <option value="">All methods</option>{electronicMethods.map(method => <option key={method} value={method}>{paymentLabel(method)}</option>)}
        </select></label>
        <label className="support-field">Verification status<select value={filters.status} onChange={event => field('status', event.target.value)}>
          <option value="">All statuses</option>{Object.entries(statusLabels).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
        </select></label>
        <label className="support-field">Discrepancy<select value={filters.discrepancy} onChange={event => field('discrepancy', event.target.value)}>
          <option value="">All payments</option><option value="all">All discrepancies</option>
          {Object.entries(discrepancyLabels).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
        </select></label>
        <div><button type="button" className="row-action" onClick={() => setFilters(emptyQueueFilters)}>Clear payment filters</button></div>
        <div><button type="button" className="row-action" onClick={refresh}>Refresh queue</button></div>
      </div>
      {state.status !== 'ready' ? <PaymentReadFeedback status={state.status} retry={refresh} />
        : !rows.length ? <p role="status">No payment submissions match these filters.</p>
          : <ul className="support-list" aria-label="Fictional payment submissions">{rows.map(row => <li key={row.orderId} data-payment-order={row.orderId}>
            <div>
              <button type="button" className="support-ticket-link" aria-expanded={selected === row.orderId}
                onClick={() => setSelected(selected === row.orderId ? '' : row.orderId)}>{row.orderId}</button>
              <p>{row.branch} · {paymentLabel(row.method)} · {row.reference}</p>
              <p>Expected {pesos(row.expected)} · Submitted {pesos(row.amount)}</p>
              {row.payment.status && <p>{discrepancyLabels[row.payment.status]} · Verified {pesos(row.payment.verified)}</p>}
              {row.risk === 'possible-reuse' && <p>Possible reference reuse · Admin review</p>}
              {row.risk === 'resubmission' && <p>Same-payment resubmission</p>}
            </div>
            <span className="support-status">{statusLabels[row.status]}</span>
          </li>)}</ul>}
    </section>
    {selected && <ReviewDetails key={selected} id={selected} viewer={viewer} changed={refresh} />}
  </>
}

export default function WorkspacePaymentVerification() {
  usePageTitle('Payment verification preview')
  const { role, preview } = useAdmin()
  const branch = preview?.actor?.branch ?? 'Talisay'
  const [tab, setTab] = useState<'queue' | 'accounts'>('queue')
  const admin = role === 'admin'
  const viewer = useMemo<Viewer>(() => admin ? paymentAdmin : { role: 'staff', branch }, [admin, branch])
  return <div className="support-page">
    <div className="page-heading"><div>
      <h1>Payment verification</h1>
      <p>{admin ? 'Administrator preview · all fictional branches' : `${branch} Staff preview`}</p>
    </div></div>
    <p>Local, fictional evidence and decisions. This workspace does not settle payments or update orders.</p>
    {admin && <div className="support-actions" role="group" aria-label="Payment verification workspace">
      <button type="button" className="row-action" aria-pressed={tab === 'queue'} onClick={() => setTab('queue')}>Review queue</button>
      <button type="button" className="row-action" aria-pressed={tab === 'accounts'} onClick={() => setTab('accounts')}>Receiving accounts</button>
      <Link className="row-action" to="/account/payment-verification">Switch to customer preview</Link>
    </div>}
    {admin && tab === 'accounts' ? <Accounts /> : <ReviewQueue key={admin ? role : branch} viewer={viewer} />}
  </div>
}
