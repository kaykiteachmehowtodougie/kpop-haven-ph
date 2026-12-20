import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useAdmin } from '../context'
import { PageHeading } from './Workspace'

export default function AdminOnly({ title, children }: { title: string; children: ReactNode }) {
  const { role } = useAdmin()
  if (role === 'admin') return children
  return <>
    <PageHeading title={title} description="Administrator access required." />
    <div className="panel">
      <p>Your staff role does not have access to this page.</p>
      <Link className="row-action" to="/admin">Back to Overview</Link>
    </div>
  </>
}
