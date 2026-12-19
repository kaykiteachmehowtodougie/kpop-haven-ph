import { useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useAdmin, type AdminState } from '../context'
import { DataTable, PanelHead } from '../components/Workspace'
import type { Employee } from '../branch-preview/preview'

type Security = NonNullable<AdminState['preview']>['security']
const manila = (at: number) => new Date(at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', timeZoneName: 'short' })

export function SessionDetails({ security }: { security: Security }) {
  const [confirmAll, setConfirmAll] = useState(false)
  return <>
    <section className="security-card" aria-labelledby="devices-heading">
      <h2 id="devices-heading">Fictional device sessions</h2>
      <div className="security-table"><DataTable label="Fictional device sessions" columns={['Device', 'Browser', 'Approximate location', 'Created', 'Last activity', 'State']}>
        {[...security.sessions].reverse().map(row => <tr key={row.id}>
          <td>{row.device}{row.id === security.currentSession ? ' · Current' : ''}</td><td>{row.browser}</td>
          <td>{row.location}</td><td>{manila(row.createdAt)}</td><td>{manila(row.lastActiveAt)}</td><td>{row.status}</td>
        </tr>)}
      </DataTable></div>
      <div className="security-actions">
        <Link to="/admin/login" className="row-action" onClick={() => security.submit({ type: 'end-session' })}>Sign out current session</Link>
        <button type="button" className="row-action" onClick={() => setConfirmAll(!confirmAll)}>Sign out all devices</button>
        <Link to="/admin/login" className="row-action" onClick={() => security.accountAction({ type: 'expire-session' })}>Simulate session expiry</Link>
      </div>
      {confirmAll && <div className="security-actions" role="group" aria-label="Confirm all-device sign-out">
        <p>End access on this device and every other fictional device for this account.</p>
        <Link to="/admin/login" className="row-action" onClick={() => security.accountAction({ type: 'sign-out-all' })}>Confirm all-device sign-out</Link>
        <button type="button" className="row-action" onClick={() => setConfirmAll(false)}>Cancel</button>
      </div>}
    </section>
    <section className="security-card" aria-labelledby="notifications-heading">
      <h2 id="notifications-heading">Security notification previews</h2>
      <p>Fictional activity only. Email and SMS delivery are disabled.</p>
      <ol className="security-events">{[...security.notifications].reverse().map((item, index) => <li key={`${item.at}-${index}`}>
        <strong>{item.kind}</strong><span>{item.detail}</span><time dateTime={new Date(item.at).toISOString()}>{manila(item.at)}</time>
      </li>)}</ol>
    </section>
  </>
}

export function PasswordRecoveryPreview() {
  const { preview } = useAdmin()
  const [selected, select] = useState('')
  usePageTitle('Fictional password recovery')
  if (!preview) return <Navigate to="/admin/login" replace />
  const { security } = preview
  const account = selected || (security.recoveryAccounts.some(item => item.id === security.password?.accountId) ? security.password?.accountId : '') || ''
  const flow = security.password?.accountId === account ? security.password : undefined
  return <div className="admin"><main className="security-preview">
    <div className="security-preview-top"><Link className="row-action" to="/admin/login">Back to preview login</Link><span>Local security preview</span></div>
    <header className="security-heading"><div><h1>Fictional password recovery</h1><p>Review email verification and reset without sending mail or entering a password.</p></div></header>
    {security.result?.message && <p className="security-notice" role={security.result.ok ? 'status' : 'alert'}>{security.result.message}</p>}
    <section className="security-card" aria-label="Fictional password recovery steps">
      <label>Fictional account <select name="recovery-account" value={account} onChange={event => select(event.target.value)}>
        <option value="">Choose a fixture</option>{security.recoveryAccounts.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
      </select></label>
      <button className="primary" type="button" disabled={!account} onClick={() => security.accountAction({ type: 'request-reset', accountId: account })}>Prepare fictional verification</button>
      {flow?.step === 'email-pending' && <><p>Waiting for verification in the fictional inbox.</p><button className="row-action" type="button"
        onClick={() => security.accountAction({ type: 'verify-email', accountId: account })}>Simulate verified email</button></>}
      {flow?.step === 'verified' && <><p>Fictional email verified. The simulated reset is ready.</p><button type="button" className="row-action"
        onClick={() => security.accountAction({ type: 'complete-reset', accountId: account })}>Complete simulated reset</button></>}
      {flow?.step === 'reset' && <p>Reset recorded. Sign in again and complete any required MFA. An open incident still requires review.</p>}
    </section>
  </main></div>
}

export function IncidentPanel({ employees, security }: { employees: Employee[]; security: Security }) {
  function submit(event: FormEvent<HTMLFormElement>, mode: 'record-incident' | 'review-incident', target?: string) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    security.accountAction({ type: mode, accountId: target ?? String(form.get('employee')), reason: String(form.get('reason')) })
  }
  return <section className="panel data-panel">
    <PanelHead title="Compromised-account response" description="Record and contain a fictional incident, then review recovery before restoring workspace access." />
    {security.result?.message && <p role={security.result.ok ? 'status' : 'alert'}>{security.result.message}</p>}
    <form className="admin-form branch-preview-form" aria-label="Record fictional incident" onSubmit={event => submit(event, 'record-incident')}>
      <label>Affected employee<select name="employee" required defaultValue=""><option value="" disabled>Choose an employee</option>
        {employees.filter(account => account.active && account.role !== 'admin').map(account => <option value={account.id} key={account.id}>{account.name}</option>)}
      </select></label>
      <label>Incident reason<input name="reason" required maxLength={180} /></label>
      <button className="primary" type="submit">Record incident and contain access</button>
    </form>
    {[...security.incidents].reverse().map((incident, index) => <details key={`${incident.at}-${index}`} className="branch-preview-form">
      <summary>{incident.account} · {incident.review ? 'Reviewed' : 'Workspace suspended'}</summary>
      <p>Recorded by the Organization Administrator at {manila(incident.at)}. {incident.reason}</p>
      <p>Affected branch {incident.branch}. Accessible scope at report time: {incident.scope}.</p>
      <p>Password reset {incident.passwordReset ? 'completed' : 'required'}. {incident.mfaRequired ? `MFA replacement ${incident.mfaVerified ? 'verified' : 'required'}.` : 'Staff has no privileged MFA requirement.'}</p>
      {incident.review ? <p>Post-incident review by {incident.reviewer} at {manila(incident.review.at)}. {incident.review.reason}</p>
        : <form className="admin-form branch-preview-form" aria-label="Review fictional incident" onSubmit={event => submit(event, 'review-incident', incident.accountId)}>
          <label>Post-incident review note<input name="reason" required maxLength={180} /></label>
          <button type="submit" className="row-action" disabled={!incident.passwordReset || (incident.mfaRequired && !incident.mfaVerified)}>Complete post-incident review</button>
        </form>}
    </details>)}
    {security.deactivationNotices.length > 0 && <details className="branch-preview-form">
      <summary>Fictional deactivation notifications</summary>
      <ul>{[...security.deactivationNotices].reverse().map((notice, index) => <li key={`${notice.at}-${index}`}>
        {notice.account} · {manila(notice.at)} · {notice.detail}
      </li>)}</ul>
    </details>}
  </section>
}
