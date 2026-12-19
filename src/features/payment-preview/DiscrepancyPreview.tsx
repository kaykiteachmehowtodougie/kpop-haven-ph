import { useState, type ReactNode } from 'react'
import { ticketDate } from '../support/tickets.ts'
import { discrepancyLabels, preferenceLabels, type DiscrepancyAction, type DiscrepancyEvent, type PaymentSummary } from './discrepancy.ts'
import { pesos, type Viewer } from './model.ts'
import { paymentPreview } from './service.ts'

function eventLabel(event: DiscrepancyEvent) {
  switch (event.kind) {
    case 'underpayment-notified': return 'Underpayment detected. Fictional customer notice recorded with ' + pesos(event.outstanding) + ' due.'
    case 'overpayment-notified': return 'Overpayment detected. Fictional customer notice recorded for ' + pesos(event.excess) + ' excess.'
    case 'deadline-extended': return 'Deadline extended to ' + ticketDate(event.deadline) + ' (Manila).' + (event.reason ? ' ' + event.reason : '')
    case 'exception-referred': return 'Referred for controlled cancellation and refund review. ' + event.reason
    case 'resolution-requested': return preferenceLabels[event.preference] + ' requested for ' + pesos(event.excess) + '.'
    case 'resolution-approved': return 'Resolution approved in preview.'
    case 'resolution-rejected': return 'Resolution request rejected. ' + event.reason
    case 'resolution-completed': return 'Resolution marked complete in preview.' + (event.refundReference ? ' Fictional evidence: ' + event.refundReference + '.' : '')
  }
}

type Props = { viewer: Viewer; order: string; payment: PaymentSummary; events: DiscrepancyEvent[]; refresh: () => void }
type FormValues = (name: string) => string

function ActionForm({ label, act, fields }: { label: string; act: (read: FormValues) => Promise<void>; fields?: ReactNode }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <form aria-label={label} onSubmit={async event => {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const values = new FormData(form)
    setBusy(true); setError('')
    try { await act(name => String(values.get(name) ?? '')); form.reset() }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'The change could not be recorded. Try again.') }
    finally { setBusy(false) }
  }}>
    <fieldset className="support-fields" disabled={busy}>
      {fields}
      <div><button type="submit" className="row-action btn btn-secondary">{label}</button></div>
      {busy && <p role="status">Saving preview…</p>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  </form>
}

const reasonField = <label className="support-field">Reason<textarea name="reason" required maxLength={300} rows={2} /></label>

export default function DiscrepancyPreview({ viewer, order, payment, events, refresh }: Props) {
  const [notice, setNotice] = useState('')
  const perform = async (action: DiscrepancyAction) => {
    setNotice('')
    await paymentPreview.manageDiscrepancy(viewer, order, action)
    setNotice('Fictional discrepancy action recorded.')
    refresh()
  }
  return <section className="support-card" aria-label="Fictional payment balance">
    <h3>Payment balance</h3>
    <dl className="support-meta">
      <div><dt>Expected payment</dt><dd>{pesos(payment.expected)}</dd></div>
      <div><dt>Cumulative verified</dt><dd>{pesos(payment.verified)}</dd></div>
      <div><dt>Applied in preview</dt><dd>{pesos(payment.applied)}</dd></div>
      <div><dt>Outstanding balance</dt><dd>{pesos(payment.outstanding)}</dd></div>
      <div><dt>Excess funds</dt><dd>{pesos(payment.excess)}</dd></div>
    </dl>
    {payment.status && <p className="support-status" data-discrepancy={payment.status}>{discrepancyLabels[payment.status]}</p>}
    {payment.verified > 0 && <p>{payment.clearanceEligible ? 'Eligible for simulated fulfillment clearance.' : 'Simulated fulfillment clearance is on hold.'}</p>}
    {payment.deadline && payment.outstanding > 0 && <>
      <p>Supplementary deadline: <time dateTime={payment.deadline}>{ticketDate(payment.deadline)} (Manila)</time>.</p>
      {payment.verificationHold && <p>Expiry is suspended while the current evidence is reviewed.</p>}
      {payment.status === 'expired' && <p>Verified funds remain recorded. An Administrator reviews cancellation and refund options.</p>}
      <button type="button" className="row-action btn btn-secondary" onClick={refresh}>Refresh deadline status</button>
    </>}
    {payment.status === 'preference' && viewer.role === 'customer' && <ActionForm label="Request excess resolution"
      act={read => {
        const preference = read('preference')
        if (preference !== 'refund' && preference !== 'credit') throw new Error('Choose a resolution preference.')
        return perform({ kind: 'request', preference })
      }}
      fields={<label className="support-field">Resolution preference
        <select name="preference" required defaultValue=""><option value="">Choose a resolution</option>
          {Object.entries(preferenceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>} />}
    {viewer.role === 'admin' && <>
      {payment.deadline && payment.outstanding > 0 && <ActionForm label="Extend supplementary deadline"
        act={read => perform({ kind: 'extend', deadline: read('deadline'), reason: read('reason') })}
        fields={<><label className="support-field">New deadline (Manila)<input name="deadline" type="datetime-local" required /></label>{reasonField}</>} />}
      {payment.status === 'expired' && <ActionForm label="Refer for cancellation and refund review" fields={reasonField}
        act={read => perform({ kind: 'refer', reason: read('reason') })} />}
      {payment.status === 'approval' && <>
        <ActionForm label="Approve resolution" act={() => perform({ kind: 'approve' })} />
        <ActionForm label="Reject resolution" fields={reasonField} act={read => perform({ kind: 'reject', reason: read('reason') })} />
      </>}
      {payment.status === 'disposition' && <ActionForm label="Mark simulated resolution complete"
        act={read => perform({ kind: 'complete', refundReference: read('reference'), originalMethodConfirmed: read('original') === 'on' })}
        fields={payment.preference === 'refund' ? <>
          <label className="support-field">Fictional refund evidence reference
            <input name="reference" required placeholder="DEMO-REFUND-ABC" maxLength={44} />
          </label>
          <label><input type="checkbox" name="original" required /> I verified the refund evidence for the original payment method in this simulation.</label>
        </> : <p>Completion posts one fictional credit to the customer’s wallet.</p>} />}
    </>}
    {notice && <p role="status">{notice}</p>}
    {events.length > 0 && <details open>
      <summary>Discrepancy history</summary>
      <ul className="support-list">
        {events.map((event, index) => <li key={index}>
          <div><p>{eventLabel(event)}</p><small>{event.actor} · {ticketDate(event.at)} (Manila)</small></div>
        </li>)}
      </ul>
    </details>}
  </section>
}
