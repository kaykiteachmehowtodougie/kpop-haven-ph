import Skeleton from '../components/Skeleton'
import { useCallback, useState, type FormEvent } from 'react'
import PasswordInput from '../../components/PasswordInput'
import { passwordIssue, validEmail } from '../../services/auth-rules'
import { supabase } from '../../services/supabase'
import { DataTable, Dialog, Notice, PageHeading, Status } from '../components/Workspace'
import { useReport } from '../reports/report-api'

type Employee = { user_id: string; name: string; email: string; active: boolean; branches: string[] }
type Directory = { branches: { code: string; name: string }[]; staff: Employee[] }

async function readStaff(signal: AbortSignal) {
  const { data, error } = await supabase!.rpc('read_staff_accounts').abortSignal(signal)
  if (error) throw error
  return data as Directory
}

export default function ConnectedStaffPage() {
  const load = useCallback((signal: AbortSignal) => readStaff(signal), [])
  const report = useReport(load, true, 'staff')
  const { data } = report
  const [editor, setEditor] = useState<Employee | 'new'>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [resetting, setResetting] = useState<Employee>()
  const [notice, setNotice] = useState('')
  async function save(work: () => Promise<void>, message: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await work()
      setEditor(undefined)
      setResetting(undefined)
      setNotice(message)
      report.retry()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the employee.')
    } finally { setBusy(false) }
  }

  async function update(employee: Employee, active: boolean, branches: string[]) {
    const { error: failure } = await supabase!.rpc('update_staff_account',
      { p_user: employee.user_id, p_active: active, p_branches: branches })
    if (failure) throw new Error('Could not save the employee. Try again.')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor) return
    const fields = new FormData(event.currentTarget)
    const branches = fields.getAll('branch').map(String)
    if (!branches.length) return setError('Choose at least one branch.')
    if (editor !== 'new') return void save(() => update(editor, editor.active, branches), 'Branches saved.')
    const name = String(fields.get('name')).trim()
    const email = String(fields.get('email')).trim().toLowerCase()
    const password = String(fields.get('password'))
    const issue = !name ? 'Enter the employee’s name.' : !validEmail(email) ? 'Enter a valid email address.'
      : passwordIssue(password, password)
    if (issue) return setError(issue)
    void save(async () => {
      const { error: failure } = await supabase!.rpc('create_employee',
        { p_email: email, p_password: password, p_name: name, p_branches: branches })
      if (failure) throw new Error(failure.code === '23505' ? 'This email already has an account.'
        : failure.code === 'PGRST202' ? 'Run the latest staff SQL in Supabase, then try again.'
          : 'Could not create the employee: ' + failure.message)
    }, name + ' can now sign in as an employee.')
  }

  function open(next?: Employee | 'new') {
    if (busy) return
    setError('')
    setEditor(next)
    setResetting(undefined)
  }

  function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!resetting) return
    const password = String(new FormData(event.currentTarget).get('password'))
    const issue = passwordIssue(password, password)
    if (issue) return setError(issue)
    void save(async () => {
      const { error: failure } = await supabase!.rpc('reset_staff_password',
        { p_user: resetting.user_id, p_password: password })
      if (failure) throw new Error('Could not reset the password. Try again.')
    }, resetting.name + ' has a new password.')
  }

  return <>
    <PageHeading title="Staff" description="Create employee sign-ins and choose their branches." />
    <section className="workspace-tools">
      <span />
      <button type="button" className="primary" disabled={!data} onClick={() => open('new')}>+ Add employee</button>
    </section>
    <Notice text={notice} dismiss={() => setNotice('')} />
    {!editor && !resetting && error && <p role="alert">{error}</p>}
    {report.error && <p role="alert">Could not load staff. <button type="button" onClick={report.retry}>Retry</button></p>}
    {!data && !report.error && <Skeleton label="Loading staff…" />}
    {data && <section className="panel data-panel">
      <DataTable label="Staff" columns={['Name', 'Email', 'Branches', 'Status', 'Actions']}
        empty={!data.staff.length ? 'No employees yet.' : undefined}>
        {data.staff.map((employee) => <tr key={employee.user_id}>
          <td><strong>{employee.name}</strong></td><td>{employee.email}</td>
          <td>{employee.branches.map((code) => data.branches.find((branch) => branch.code === code)?.name ?? code).join(', ')}</td>
          <td><Status value={employee.active ? 'active' : 'inactive'} /></td>
          <td><div className="table-actions">
            <button type="button" className="row-action" disabled={busy} aria-label={'Edit ' + employee.email}
              onClick={() => open(employee)}>Edit</button>
            <button type="button" className="row-action" disabled={busy} aria-label={'Reset password for ' + employee.email}
              onClick={() => { setError(''); setResetting(employee) }}>Reset password</button>
            <button type="button" className="row-action" disabled={busy}
              aria-label={(employee.active ? 'Deactivate ' : 'Activate ') + employee.email}
              onClick={() => void save(() => update(employee, !employee.active, employee.branches),
                employee.name + (employee.active ? ' can no longer sign in to the workspace.' : ' is active again.'))}>
              {employee.active ? 'Deactivate' : 'Activate'}</button>
          </div></td>
        </tr>)}
      </DataTable>
    </section>}
    {data && editor && <Dialog title={editor === 'new' ? 'Add employee' : 'Edit ' + editor.name} close={() => open()}>
      <form className="admin-form" onSubmit={submit} noValidate>
        {editor === 'new' && <>
          <label>Full name<input name="name" maxLength={100} disabled={busy} /></label>
          <label>Email<input name="email" type="email" autoComplete="off" disabled={busy} /></label>
          <label>Temporary password<PasswordInput name="password" aria-label="Temporary password" autoComplete="new-password" disabled={busy} /></label>
        </>}
        <fieldset className="voucher-category-options" disabled={busy}>
          <legend>Branches</legend>
          {data.branches.map((branch) => <label key={branch.code}>
            <input type="checkbox" name="branch" value={branch.code}
              defaultChecked={editor !== 'new' && editor.branches.includes(branch.code)} />{branch.name}
          </label>)}
        </fieldset>
        {error && <p role="alert" className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="row-action" disabled={busy} onClick={() => open()}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save employee'}</button>
        </div>
      </form>
    </Dialog>}
    {resetting && <Dialog title={'Reset password for ' + resetting.name} close={() => open()}>
      <form className="admin-form" onSubmit={resetPassword} noValidate>
        <label>New password<PasswordInput name="password" aria-label="New password" autoComplete="new-password" disabled={busy} /></label>
        {error && <p role="alert" className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="row-action" disabled={busy} onClick={() => open()}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Set password'}</button>
        </div>
      </form>
    </Dialog>}
  </>
}
