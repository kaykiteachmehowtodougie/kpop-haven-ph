import { useEffect, useId, useRef, type ReactNode } from 'react'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useAuth } from '../../services/auth-context'
import { useAdmin } from '../context'

export function PageHeading({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  usePageTitle(title)
  const { role } = useAdmin()
  const { mode } = useAuth()
  const roleLabel = role === 'admin' ? 'Administrator' : 'Staff'
  return (
    <section className="page-heading">
      <div>
        <p className="eyebrow">{role === 'admin' ? 'ADMIN CONSOLE' : 'STAFF WORKSPACE'}</p>
        <h1>{title}</h1><p>{description}</p>
      </div>
      <div className="heading-actions">
        {children}
        <span className={'role-pill ' + role}>{roleLabel}{mode === 'demo' ? ' preview' : ''}</span>
      </div>
    </section>
  )
}

export function PanelHead({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <div className="panel-head"><div><h3>{title}</h3>{description && <p>{description}</p>}</div>{children}</div>
}

export function DataTable({ label, columns, children, empty }: {
  label: string; columns: string[]; children: ReactNode; empty?: string
}) {
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label={label}>
      <table aria-label={label}>
        <thead><tr>{columns.map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
        <tbody>{children}{empty && <tr><td className="empty" colSpan={columns.length}>{empty}</td></tr>}</tbody>
      </table>
    </div>
  )
}

export function Status({ value }: { value: string }) {
  const color = value === 'Cancelled' ? 'expired' : value.toLowerCase().replaceAll(' ', '-')
  return <span className={'status ' + color}>{value}</span>
}

export function Notice({ text, dismiss }: { text: string; dismiss: () => void }) {
  return text && <div className="notice" role="status">{text}<button type="button" onClick={dismiss}>Dismiss</button></div>
}

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const heading = useId()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current
    node?.showModal()
    return () => node?.close()
  }, [])
  return <dialog className="admin-dialog" ref={ref} aria-labelledby={heading}
    onCancel={(event) => { event.preventDefault(); close() }}>
    <h2 id={heading}>{title}</h2>{children}
  </dialog>
}

export function Confirm({ title, message, close, accept }: {
  title: string; message: string; close: () => void; accept: () => void
}) {
  return <Dialog title={title} close={close}>
    <p>{message}</p>
    <div className="dialog-actions">
      <button className="row-action" type="button" onClick={close} autoFocus>Keep record</button>
      <button className="danger-action" type="button" onClick={accept}>Confirm</button>
    </div>
  </Dialog>
}
