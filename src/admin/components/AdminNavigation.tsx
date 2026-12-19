import { useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router'
import { useAdmin } from '../context'
import { needsAction } from '../metrics'
import { adminNavigation } from '../routes'
import Icon from './Icon'
import { useAuth } from '../../services/auth-context'
import { branchPages } from '../branch-preview/preview'
import { workspaceIdentity } from '../workspace-identity'

export default function AdminNavigation({ onNavigate }: { onNavigate: () => void }) {
  const workspace = useAdmin()
  const { role, orders, preview } = workspace
  const identity = workspaceIdentity(workspace)
  const { mode, signOut } = useAuth()
  const demo = mode === 'demo'
  const administrator = role === 'admin'
  const manager = preview?.actor?.role === 'manager'
  const unresolved = preview && !preview.actor?.active
  const navigate = useNavigate()
  const [signOutError, setSignOutError] = useState(false)
  const items = unresolved ? [] : manager ? [
    ...branchPages.map(item => ({ ...item, path: item.path ? 'branch/' + item.path : 'branch' })),
    { path: 'purchase-orders', label: 'Purchase orders', icon: 'bag' },
    { path: 'shipments', label: 'International shipments', icon: 'box' },
    { path: 'receiving', label: 'Goods receiving', icon: 'box' },
    { path: 'preorder-fulfillment', label: 'Pre-order fulfillment', icon: 'box' },
  ]
    : adminNavigation.filter((item) => (demo || !item.demoOnly)
      && (administrator || (!item.adminOnly && (demo || item.path !== 'customers'))))
  return <>
    <Link to={manager ? '/admin/branch' : '/admin'} className="brand" onClick={onNavigate}>
      <span className="brand-mark" aria-hidden="true">K</span><span>K-POP HAVEN <small>PH</small></span>
    </Link>
    <nav aria-label="Administration" tabIndex={demo ? 0 : undefined}>
      <p className="nav-label">{manager ? 'Branch operations' : 'Workspace'}</p>
      {items.map(({ path, label, icon }) => <NavLink end key={path}
        to={path ? '/admin/' + path : '/admin'} className="nav-item"
        data-group-start={path === 'branch/staff' || path === 'reports/sales' || undefined} onClick={onNavigate}>
        <Icon name={icon} /><span className="nav-item-label">{label}</span>
        {demo && path === 'orders' && <b aria-label="Orders needing action">{orders.filter(needsAction).length}</b>}
      </NavLink>)}
    </nav>
    <div className="sidebar-bottom">
      <div className="store-status"><span aria-hidden="true" /><div>
        <strong>{demo ? 'Local demonstration' : 'Connected catalog'}</strong>
        <small>{demo ? 'Changes reset on refresh' : 'Connected orders and payments'}</small>
      </div></div>
      <div className="signed-in-card">
        <div className="admin-card"><span className="avatar" aria-hidden="true">{identity.initials}</span>
          <span className="session-identity">
            <strong>{!demo && role === 'staff' ? 'Store staff' : identity.name}</strong>
            <small>{demo ? identity.badge : 'Supabase sign-in'}</small>
          </span>
        </div>
        {demo && <Link to="/admin/security" className="sign-out" onClick={onNavigate}>Account security</Link>}
        {demo ? <Link to="/admin/login" className="sign-out" onClick={() => {
          preview?.security.submit({ type: 'end-session' })
          onNavigate()
        }}>Sign out</Link>
          : <button type="button" className="sign-out" onClick={async () => {
            if (await signOut()) { onNavigate(); navigate('/admin/login', { replace: true }) }
            else setSignOutError(true)
          }}>Sign out</button>}
        {signOutError && <small role="alert">Sign-out failed. Try again.</small>}
      </div>
    </div>
  </>
}
