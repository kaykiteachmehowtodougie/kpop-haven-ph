import { useState, type FormEvent } from 'react'
import { DataTable, PageHeading, PanelHead } from '../components/Workspace'
import { useAdmin } from '../context'
import { branches } from '../model'
import { PreviewDenied } from './BranchWorkspace'
import type { Employee } from './preview'
import { IncidentPanel } from '../mfa-preview/AccountLifecycle'

const roles = { admin: 'Organization Administrator', manager: 'Branch Manager', staff: 'Staff' }
const summarize = ({ role, branch, active }: Pick<Employee, 'role' | 'branch' | 'active'>) =>
  `${roles[role]} · ${branch ?? 'Organization-wide'} · ${active ? 'Active' : 'Inactive'}`

export default function EmployeeManagement() {
  const { preview } = useAdmin()
  const [selected, select] = useState('')
  if (!preview?.management) return <PreviewDenied />
  const { employees, history } = preview.management
  const edited = employees.find(employee => employee.id === selected && employee.role !== 'admin')
  const { submit } = preview

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!edited) return
    const fields = new FormData(event.currentTarget)
    submit({ type: 'assign-employee', id: edited.id, role: String(fields.get('role')), branch: String(fields.get('branch')),
      active: fields.get('activation') === 'active', reason: String(fields.get('reason')) })
  }

  return <>
    <PageHeading title="Employee management" description="Manage fictional employee assignments in this local preview." />
    {preview.result && <p role={preview.result.ok ? 'status' : 'alert'}>{preview.result.message}</p>}
    <section className="panel data-panel">
      <PanelHead title="Fictional employee accounts" />
      <DataTable label="Fictional employees" columns={['Employee', 'Role and scope', 'Action']}>
        {employees.map(employee => <tr key={employee.id}><td>{employee.name}</td><td>{summarize(employee)}</td><td>
          {employee.role === 'admin' ? 'Protected account' : <button className="row-action" type="button"
            aria-label={'Edit assignment for ' + employee.name} onClick={() => select(employee.id)}>Edit assignment</button>}
        </td></tr>)}
      </DataTable>
      {edited && <form key={summarize(edited) + edited.id} className="admin-form branch-preview-form" onSubmit={save} aria-label="Edit fictional assignment">
        <h3>{edited.name}</h3>
        <label>Employee role<select name="role" defaultValue={edited.role}><option value="staff">Staff</option><option value="manager">Branch Manager</option></select></label>
        <label>Assigned branch<select name="branch" required defaultValue={edited.branch ?? ''}>
          <option value="" disabled>Choose one branch</option>{branches.map(branch => <option key={branch}>{branch}</option>)}
        </select></label>
        <label>Activation<select name="activation" defaultValue={edited.active ? 'active' : 'inactive'}>
          <option value="active">Active</option><option value="inactive">Inactive</option>
        </select></label>
        <label>Change reason<input name="reason" required maxLength={180} /></label>
        <button className="primary" type="submit">Save assignment</button>
      </form>}
    </section>
    <section className="panel data-panel">
      <PanelHead title="Permission summary" />
      <ul>
        <li>Organization Administrator has organization-wide scope and retains employee assignments and privileged approvals.</li>
        <li>Branch Manager receives one branch and its delegated operational actions.</li>
        <li>Staff retains the existing workplace permissions. The fictional assignment is recorded for review.</li>
      </ul>
    </section>
    <section className="panel data-panel">
      <PanelHead title="Assignment history" />
      <DataTable label="Assignment history" columns={['Employee', 'Actor', 'Manila time', 'Previous assignment', 'New assignment', 'Reason']}
        empty={history.length ? undefined : 'No fictional changes yet.'}>
        {[...history].reverse().map((entry, index) => <tr key={index}>
          <td>{entry.employee}</td><td>{entry.actor}</td><td>{new Date(entry.at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}</td>
          <td>{summarize(entry.before)}</td><td>{summarize(entry.after)}</td><td>{entry.reason}</td>
        </tr>)}
      </DataTable>
    </section>
    <IncidentPanel employees={employees} security={preview.security} />
  </>
}
