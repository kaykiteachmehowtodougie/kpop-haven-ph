import { useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router'
import { useAdmin } from '../context'
import { needsAction } from '../metrics'
import { adminNavigation } from '../routes'
import Icon from './Icon'
import { useAuth } from '../../services/auth-context'

export default function AdminNavigation({ onNavigate }: { onNavigate: () => void }) {
  const { role, orders } = useAdmin()
  const { mode, signOut } = useAuth()
  const demo = mode === 'demo'
  const administrator = role === 'admin'
  const workspaceRole = administrator ? 'Administrator' : 'Store staff'
  const navigate = useNavigate()
  const [signOutError, setSignOutError] = useState(false)
  const items = adminNavigation.filter((item) => administrator || (!item.adminOnly && (demo || item.path !== 'customers')))
  return <>
    <Link to="/admin" className="brand" onClick={onNavigate}>
      <span className="brand-mark" aria-hidden="true">K</span><span>K-POP HAVEN <small>PH</small></span>
    </Link>
    <nav aria-label="Administration">
      <p className="nav-label">WORKSPACE</p>
      {items.map(({ path, label, icon }) => <NavLink end key={path}
        to={path ? '/admin/' + path : '/admin'} className="nav-item" onClick={onNavigate}>
        <Icon name={icon} /><span>{label}</span>
        {demo && path === 'orders' && <b aria-label="Orders needing action">{orders.filter(needsAction).length}</b>}
      </NavLink>)}
    </nav>
    <div className="sidebar-bottom">
      <div className="store-status"><span aria-hidden="true" /><div>
        <strong>{demo ? 'Local demonstration' : 'Connected catalog'}</strong>
        <small>{demo ? 'Changes reset on refresh' : 'Connected orders and payments'}</small>
      </div></div>
      <div className="signed-in-card">
        <div className="admin-card"><span className="avatar" aria-hidden="true">
          {demo ? (administrator ? 'DA' : 'DS') : (administrator ? 'AD' : 'ST')}
        </span>
          <span>
            <strong>{demo ? (administrator ? 'Demo Admin' : 'Demo Staff') : workspaceRole}</strong>
            <small>{demo ? workspaceRole + ' preview' : 'Supabase sign-in'}</small>
          </span>
        </div>
        {demo ? <Link to="/admin/login" className="sign-out" onClick={onNavigate}>Login preview</Link>
          : <button type="button" className="sign-out" onClick={async () => {
            if (await signOut()) { onNavigate(); navigate('/admin/login', { replace: true }) }
            else setSignOutError(true)
          }}>Sign out</button>}
        {signOutError && <small role="alert">Sign-out failed. Try again.</small>}
      </div>
    </div>
  </>
}
