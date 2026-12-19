import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import LocalMediaPreview from '../support/LocalMediaPreview'
import { useSupportRead } from '../support/SupportComponents'
import { PaymentReadFeedback, ProofDetails } from './PaymentPreviewParts'
import DiscrepancyPreview from './DiscrepancyPreview'
import {
  blankProof, evidenceAccept, inspectPaymentEvidence, paymentLabel, proofIssues,
  type AccountDraft, type ElectronicMethod, type ProofForm,
} from './model.ts'
import { paymentCustomer, paymentPreview, type CustomerCase } from './service.ts'

const ownCases = async () => ({
  cases: await paymentPreview.customerCases(paymentCustomer),
  accounts: await paymentPreview.paymentOptions(paymentCustomer),
})
type Option = AccountDraft & { method: ElectronicMethod }
type DraftErrors = ReturnType<typeof proofIssues>

function ProofFormView({ order, options, saved }: { order: CustomerCase; options: Option[]; saved: (id: string) => void }) {
  const [draft, setDraft] = useState(blankProof)
  const [issues, setIssues] = useState<DraftErrors>({})
  const [preview, setPreview] = useState<{ kind: 'image' | 'pdf'; file: File }>()
  const [fileBusy, setFileBusy] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const selected = options.find(option => option.method === draft.method)

  function field(name: keyof ProofForm, value: string | File | null) {
    setDraft(previous => ({ ...previous, [name]: value }))
    setIssues(previous => ({ ...previous, [name]: undefined }))
  }
  const attrs = (name: keyof ProofForm) => ({
    name, id: 'payment-proof-' + name,
    'aria-invalid': issues[name] ? true : undefined,
    'aria-describedby': issues[name] ? 'payment-proof-error-' + name : undefined,
  })
  const hint = (name: keyof ProofForm) => issues[name] && <small id={'payment-proof-error-' + name} className="support-field-error">{issues[name]}</small>

  return <form ref={form} aria-label="Fictional payment proof" noValidate onSubmit={async event => {
    event.preventDefault()
    if (working || fileBusy) return
    const result = proofIssues(draft, order, options.map(option => option.method), new Date())
    setIssues(result)
    setError('')
    const first = Object.keys(result)[0]
    if (first) { form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus(); return }
    setWorking(true)
    try { saved((await paymentPreview.submit(paymentCustomer, order.id, draft)).id) }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'The sample proof could not be saved. Try again.') }
    finally { setWorking(false) }
  }}>
    <fieldset className="support-fields" disabled={working}>
      <label className="support-field">Payment method
        <select {...attrs('method')} required value={draft.method} onChange={event => field('method', event.target.value)}>
          <option value="">Select a method</option>
          {options.map(option => <option key={option.method} value={option.method}>{paymentLabel(option.method)}</option>)}
        </select>
        {hint('method')}
      </label>
      {selected && <aside className="support-card" aria-label="Fictional payment instructions">
        <strong>{selected.label} · {selected.destination}</strong>
        <p>Fictional instructions only. Do not send money. {selected.instructions}</p>
      </aside>}
      <label className="support-field">Transaction reference
        <input {...attrs('reference')} required maxLength={64} value={draft.reference} onChange={event => field('reference', event.target.value)} />
        {hint('reference')}
      </label>
      <label className="support-field">Sender account name
        <input {...attrs('sender')} required maxLength={80} value={draft.sender} onChange={event => field('sender', event.target.value)} />
        {hint('sender')}
      </label>
      <label className="support-field">Amount transferred (PHP)
        <input {...attrs('amount')} required inputMode="decimal" value={draft.amount} onChange={event => field('amount', event.target.value)} />
        {hint('amount')}
      </label>
      <label className="support-field">Transaction date and time (Manila)
        <input {...attrs('transferredAt')} required type="datetime-local" value={draft.transferredAt}
          onChange={event => field('transferredAt', event.target.value)} />
        {hint('transferredAt')}
      </label>
      <label className="support-field">Remarks (optional)
        <textarea {...attrs('remarks')} rows={3} maxLength={300} value={draft.remarks} onChange={event => field('remarks', event.target.value)} />
        {hint('remarks')}
      </label>
      <label className="support-field">Sample receipt or screenshot
        <input {...attrs('file')} type="file" accept={evidenceAccept} required disabled={fileBusy} onChange={async event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          setPreview(undefined)
          field('file', null)
          setFileBusy(true)
          try {
            const { kind } = await inspectPaymentEvidence(file)
            if (kind === 'video') throw new Error('Video is unavailable for payment proof.')
            setPreview({ kind, file })
            field('file', file)
          } catch (problem) {
            setIssues(previous => ({ ...previous, file: problem instanceof Error ? problem.message : 'The file could not be read.' }))
          } finally { setFileBusy(false) }
        }} />
        <small>JPEG, PNG or PDF, up to 5 MB. Use fictional evidence only.</small>
        {hint('file')}
      </label>
      {fileBusy && <p role="status">Checking evidence…</p>}
      {preview && <div>
        <LocalMediaPreview key={preview.file.name + preview.file.lastModified} file={preview.file} kind={preview.kind} />
        <button type="button" className="btn btn-secondary" onClick={() => { setPreview(undefined); field('file', null) }}>Remove evidence</button>
      </div>}
      {Object.values(issues).some(Boolean) && <p role="alert">Review the highlighted proof fields.</p>}
      {error && <p role="alert">{error}</p>}
      <div><button className="btn btn-primary" type="submit" disabled={fileBusy}>
        {working ? 'Saving preview…' : order.payment.verified ? 'Submit supplementary evidence' : 'Submit fictional payment proof'}
      </button></div>
    </fieldset>
  </form>
}

export default function CustomerPaymentVerification() {
  usePageTitle('Payment verification preview')
  const { state, refresh } = useSupportRead(ownCases, true)
  const [selection, setSelection] = useState('')
  const [receipt, setReceipt] = useState('')
  const order = state.status === 'ready' ? state.data.cases.find(row => row.id === selection) ?? state.data.cases[0] : undefined
  const latest = order?.submissions.at(-1)
  return <section className="account-section support-page">
    <h2>Payment verification preview</h2>
    <p>Use fictional details and evidence only. This workspace records no real payments.</p>
    <Link className="btn btn-secondary" to="/admin/payment-verification">Switch to staff workspace preview</Link>
    {state.status !== 'ready' ? <PaymentReadFeedback status={state.status} retry={refresh} />
      : !order ? <p>No fictional payment orders are available.</p> : <>
        <label className="support-field">Sample order
          <select value={order.id} onChange={event => { setSelection(event.target.value); setReceipt('') }}>
            {state.data.cases.map(row => <option key={row.id} value={row.id}>{row.id} · {row.branch}</option>)}
          </select>
        </label>
        <DiscrepancyPreview key={order.id} viewer={paymentCustomer} order={order.id} payment={order.payment} events={order.events} refresh={refresh} />
        {receipt && <p role="status">Fictional proof saved as {receipt}. Receipt confirmation is still required.</p>}
        {!order.payment.canSubmit ? null
          : state.data.accounts.length === 0 ? <p>No fictional receiving methods are available.</p>
            : <ProofFormView key={order.id + (latest?.id ?? '')} order={order} options={state.data.accounts}
              saved={id => { setReceipt(id); refresh() }} />}
        <h3>Submission history</h3>
        {!latest && <p>No proof has been submitted for this sample order.</p>}
        {[...order.submissions].reverse().map(proof => <details className="support-card" key={proof.id} open={proof.id === latest?.id}>
          <summary>{proof.id} · {paymentLabel(proof.method)} · {proof.id === latest?.id ? 'Latest submission' : 'Earlier submission'}</summary>
          <ProofDetails viewer={paymentCustomer} order={order.id} proof={proof} />
        </details>)}
      </>}
  </section>
}
