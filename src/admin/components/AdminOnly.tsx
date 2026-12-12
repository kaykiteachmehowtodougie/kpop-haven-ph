import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useAdmin } from '../context'
import { PageHeading } from './Workspace'
import { useAuth } from '../../services/auth-context'

export default function AdminOnly({ title, children }: { title: string; children: ReactNode }) {
  const { role } = useAdmin()
  const { mode } = useAuth()
  if (role === 'admin') return children
  return <>
    <PageHeading title={title} description={mode === 'demo' ? 'This page is available in the administrator preview.' : 'Administrator access required.'} />
    <div className="panel">
      <p>{mode === 'demo' ? 'The original staff workspace hides this page. Use the role selector to review the administrator layout.'
        : 'Your staff role does not have access to this page.'}</p>
      <Link className="row-action" to="/admin">Back to Overview</Link>
    </div>
  </>
}
