import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useAdmin } from '../context'
import { workspaceIdentity } from '../workspace-identity'

export function PageHeading({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  usePageTitle(title)
  const identity = workspaceIdentity(useAdmin())
  return (
    <section className="page-heading">
      <div>
        <p className="eyebrow">{identity.kind === 'admin' ? 'ADMIN CONSOLE' : 'STAFF WORKSPACE'}</p>
        <h1>{title}</h1><p>{description}</p>
      </div>
      <div className="heading-actions">
        {children}
        <span className={'role-pill ' + identity.kind}>{identity.badge}</span>
      </div>
    </section>
  )
}

export function PanelHead({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <div className="panel-head"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{children}</div>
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
  return <div role="status">{text && <div className="notice">{text}<button type="button" onClick={dismiss}>Dismiss</button></div>}</div>
}

export function Dialog({ title, close, children, describedBy }: { title: string; close: () => void; children: ReactNode; describedBy?: string }) {
  const heading = useId()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current
    const opener = document.activeElement
    node?.showModal()
    return () => {
      node?.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])
  return <dialog className="admin-dialog" ref={ref} aria-labelledby={heading} aria-describedby={describedBy}
    onCancel={(event) => { event.preventDefault(); close() }}>
    <button type="button" className="dialog-x" aria-label="Close dialog" onClick={close}><X size={18} aria-hidden="true" /></button>
    <h2 id={heading}>{title}</h2>{children}
  </dialog>
}

export function Confirm({ title, message, close, accept }: {
  title: string; message: string; close: () => void; accept: () => void
}) {
  const description = useId()
  return <Dialog title={title} close={close} describedBy={description}>
    <p id={description}>{message}</p>
    <div className="dialog-actions">
      <button className="row-action" type="button" onClick={close} autoFocus>Keep record</button>
      <button className="danger-action" type="button" onClick={accept}>Confirm</button>
    </div>
  </Dialog>
}
