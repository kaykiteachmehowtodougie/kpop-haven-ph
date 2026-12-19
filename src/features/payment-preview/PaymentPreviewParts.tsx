import { useCallback, useState } from 'react'
import { attachmentSize } from '../support/attachments.ts'
import LocalMediaPreview from '../support/LocalMediaPreview'
import { useSupportRead } from '../support/SupportComponents'
import { ticketDate } from '../support/tickets.ts'
import { paymentLabel, pesos, statusLabels, type Viewer } from './model.ts'
import { paymentPreview, type CustomerCase } from './service.ts'

type Submission = CustomerCase['submissions'][number]

export function PaymentReadFeedback({ status, retry }: { status: 'loading' | 'error'; retry: () => void }) {
  if (status === 'loading') return <p role="status">Loading fictional payments…</p>
  return <div className="support-actions">
    <p role="alert">Fictional payment data could not load.</p>
    <button className="btn btn-secondary row-action" type="button" onClick={retry}>Try again</button>
  </div>
}

function EvidenceContent({ viewer, order, proof }: { viewer: Viewer; order: string; proof: Submission }) {
  const load = useCallback(() => paymentPreview.evidence(viewer, order, proof.id), [viewer, order, proof.id])
  const { state, refresh } = useSupportRead(load)
  if (state.status !== 'ready') return <PaymentReadFeedback status={state.status} retry={refresh} />
  return state.data ? <LocalMediaPreview file={state.data} kind={proof.evidence.kind} /> : <p role="status">Evidence is unavailable.</p>
}

export function ProofDetails({ viewer, order, proof }: { viewer: Viewer; order: string; proof: Submission }) {
  const [open, setOpen] = useState(false)
  return <div className="support-fields">
    <dl className="support-meta">
      <div><dt>Submission</dt><dd>{proof.id}{proof.supplementary && ' · Supplementary evidence'}</dd></div>
      <div><dt>Method</dt><dd>{paymentLabel(proof.method)}</dd></div>
      <div><dt>Reference</dt><dd>{proof.reference}</dd></div>
      <div><dt>Sender</dt><dd>{proof.sender}</dd></div>
      <div><dt>Submitted amount</dt><dd>{pesos(proof.amount)}</dd></div>
      <div><dt>Transfer (Manila)</dt><dd>{ticketDate(proof.transferredAt)}</dd></div>
      <div><dt>Submitted (Manila)</dt><dd>{ticketDate(proof.submittedAt)}</dd></div>
      <div><dt>Destination at submission</dt><dd>{proof.destination} · version {proof.accountVersion}</dd></div>
    </dl>
    {proof.remarks && <p className="support-description">Sender remarks: {proof.remarks}</p>}
    <p className="support-status">{statusLabels[proof.status]}</p>
    {proof.decision && <p>Reviewed {ticketDate(proof.decision.at)} (Manila). {proof.decision.status === 'rejected'
      ? [proof.decision.reason, proof.decision.explanation].filter(Boolean).join(' · ')
      : 'Confirmed fictional receipt: ' + pesos(proof.decision.received)}</p>}
    <div className="support-actions">
      <span>{proof.evidence.name} · {attachmentSize(proof.evidence.size)}</span>
      <button className="support-thread-button" type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        {open ? 'Hide evidence' : 'Preview evidence'}
      </button>
    </div>
    {open && <EvidenceContent viewer={viewer} order={order} proof={proof} />}
  </div>
}
