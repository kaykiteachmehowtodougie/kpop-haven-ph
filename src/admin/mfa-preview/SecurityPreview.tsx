import { useId, type FormEvent } from 'react'
import { Link, Navigate, Outlet } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useAdmin } from '../context'
import Icon from '../components/Icon'
import { workspaceIdentity } from '../workspace-identity'
import { fixtureCode } from './state'
import { SessionDetails } from './AccountLifecycle'
import { useAuditEntry } from '../security-audit/useAuditEntry'
import './security-preview.css'

const factorLabels = {
  unenrolled: 'Setup required',
  enrolled: 'Authenticator enrolled',
  'recovery-pending': 'Recovery pending',
  'replacement-required': 'Replacement setup required',
} as const

export function PreviewMfaGate() {
  const { preview } = useAdmin()
  useAuditEntry('Unauthorized operation', false, !!preview && !preview.security.entryAllowed)
  if (!preview || preview.security.entryAllowed) return <Outlet />
  if (!preview.actor?.active || (!preview.security.required && !preview.security.incident)) return <Navigate to="/admin/login" replace />
  return <SecurityPreview embedded />
}

export default function SecurityPreview({ embedded = false }: { embedded?: boolean }) {
  const workspace = useAdmin()
  const { preview } = workspace
  const account = preview?.actor
  const security = preview?.security
  const codeId = useId()
  const helpId = useId()
  const identity = workspaceIdentity(workspace)
  usePageTitle('Account security preview')

  if (!account?.active) return <Navigate to="/admin/login" replace />
  if (!security) return <Navigate to="/admin/login" replace />

  const { status, entryAllowed, result } = security
  const recoveryPending = status === 'recovery-pending'
  const setup = status !== 'enrolled' && !recoveryPending
  const incident = security.incident
  const awaitingIncidentReview = incident && (!incident.mfaRequired || incident.mfaVerified)
  const landing = account.role === 'manager' ? '/admin/branch' : '/admin'

  function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    security?.submit({ type: 'verify', code: String(new FormData(form).get('code') ?? '') })
    form.reset()
  }

  return <div className="admin">
    <main className="security-preview" id="main-content">
      <div className="security-preview-top">
        <Link className="brand" to="/admin/login"><span className="brand-mark" aria-hidden="true">K</span><span>K-POP HAVEN <small>PH</small></span></Link>
        <span>Local security preview</span>
      </div>
      <header className="security-heading">
        <div><h1>{entryAllowed ? 'Account security' : security.required ? 'Two-step verification' : 'Account access suspended'}</h1>
          <p>{identity.label}{identity.branch ? ` · ${identity.branch} Branch` : ''}</p></div>
        <span className="security-badge">{entryAllowed ? security.required ? 'Fictional session verified' : 'Fictional staff session active' : 'Workspace locked'}</span>
      </header>
      {result?.message && <p className={result.ok ? 'security-notice' : 'security-notice security-error'} id={helpId}
        role={result.ok ? 'status' : 'alert'}>{result.message}</p>}
      {incident && <section className="security-card" aria-label="Incident access state"><h2>Workspace suspended</h2>
        <p>{incident.passwordReset ? 'Fictional password reset recorded.' : 'Fictional password reset required.'}{' '}
          {awaitingIncidentReview ? 'An Administrator must complete the post-incident review.' : 'An authorized replacement authenticator is required.'}</p>
        {!incident.passwordReset && <Link to="/admin/password-preview" className="row-action">Open fictional password recovery</Link>}
      </section>}
      {security.required && <div className="security-columns">
        <section className="security-card" aria-labelledby="authenticator-heading">
          <div className="security-card-heading"><span className="security-icon"><Icon name="ticket" /></span><div>
            <h2 id="authenticator-heading">Authenticator app</h2><p>{factorLabels[status]}</p></div></div>
          {awaitingIncidentReview ? <p>Recovery progress is recorded. This workspace remains locked until independent post-incident review.</p>
            : recoveryPending ? <p>An independent recovery review is required before a replacement can be set up. Your preview workspace remains locked.</p>
            : entryAllowed ? <p>This fictional session has completed two-step verification.</p>
              : !security.challengeActive ? <>
                <p>{setup ? 'Set up a fictional authenticator to continue.' : 'Verify with the enrolled fictional authenticator to continue.'}</p>
                <button type="button" className="primary" onClick={() => security.submit({ type: 'start' })}>{setup ? 'Start authenticator setup' : 'Start verification'}</button>
              </> : <>
                {setup && <figure className="security-qr"><div className="security-qr-pattern" role="img" aria-label="Illustrative QR code, for display only"><strong>DEMO</strong></div>
                  <figcaption>Illustrative QR code. Use the fictional code below.</figcaption></figure>}
                <form className="security-code-form" onSubmit={verify} noValidate>
                  <label htmlFor={codeId}>Six-digit verification code</label>
                  <p id={`${codeId}-fixture`}>Fictional test code <strong>{fixtureCode}</strong></p>
                  <input autoComplete="off" id={codeId} name="code" inputMode="numeric" type="text" spellCheck={false}
                    aria-describedby={`${codeId}-fixture${result && !result.ok ? ` ${helpId}` : ''}`} />
                  <div className="security-actions"><button type="submit" className="primary">Verify code</button>
                    <button type="button" className="row-action" onClick={() => security.submit({ type: 'start' })}>Restart challenge</button></div>
                </form>
              </>}
        </section>
        <section className="security-card" aria-labelledby="recovery-heading">
          <h2 id="recovery-heading">Lost authenticator</h2>
          <p>A recovery request suspends workspace access. An authorized reviewer must approve a replacement before you can enroll and verify again.</p>
          {status === 'enrolled' && <details><summary>Report a lost authenticator</summary>
            <p>Confirm only to exercise the fictional recovery workflow.</p>
            <button type="button" className="row-action" onClick={() => security.submit({ type: 'report-loss' })}>Confirm fictional loss</button>
          </details>}
          {recoveryPending && account.role === 'admin' && <p>Administrator recovery requires separate operator approval. This preview has no Administrator recovery override.</p>}
        </section>
      </div>}
      {security.pendingRecovery.length > 0 && <section className="security-card" aria-labelledby="review-heading">
        <h2 id="review-heading">Manager recovery review</h2>
        <p>Simulate an independently confirmed recovery for a Manager. This allows replacement setup and leaves verification mandatory.</p>
        <ul className="security-reviews">{security.pendingRecovery.map(manager => <li key={manager.id}>
          <span>{manager.name} · Assigned to {manager.branch}</span>
          <button type="button" className="row-action" onClick={() => security.submit({ type: 'authorize-replacement', accountId: manager.id })}>Authorize replacement</button>
          <button type="button" className="row-action" onClick={() => security.submit({ type: 'deny-replacement', accountId: manager.id })}>Deny replacement</button>
        </li>)}</ul>
      </section>}
      <section className="security-card" aria-labelledby="activity-heading">
        <h2 id="activity-heading">Security activity</h2>
        {security.events.length === 0 ? <p>No fictional security activity yet.</p> : <ol className="security-events">
          {[...security.events].reverse().map((event, index) => <li key={`${event.at}-${index}`}>
            <strong>{event.activity}</strong><span>{event.actor}</span>
            <time dateTime={new Date(event.at).toISOString()}>{new Date(event.at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', timeZoneName: 'short' })}</time>
          </li>)}
        </ol>}
      </section>
      {entryAllowed && <SessionDetails security={security} />}
      <div className="security-actions">
        {!embedded && entryAllowed && <Link to={landing} className="row-action">Continue to workspace</Link>}
        <Link to="/admin/login" className="row-action" onClick={() => security.submit({ type: 'end-session' })}>End session and choose another fixture</Link>
      </div>
      <p className="security-disclosure">This simulation does not enroll a Supabase factor or grant server-side AAL2.</p>
    </main>
  </div>
}
