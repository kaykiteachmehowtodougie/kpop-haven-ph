import { useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router'
import { useAdmin } from '../context'
import { adminNavigation } from '../routes'
import Icon from './Icon'
import { useAuth } from '../../services/auth-context'
import { workspaceIdentity } from '../workspace-identity'

export default function AdminNavigation({ onNavigate }: { onNavigate: () => void }) {
  const { role } = useAdmin()
  const identity = workspaceIdentity({ role })
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const [signOutError, setSignOutError] = useState(false)
  const items = adminNavigation.filter((item) => role === 'admin' || (!item.adminOnly && item.path !== 'customers'))
  return <>
    <Link to="/admin" className="brand" onClick={onNavigate}>
      <span className="brand-mark" aria-hidden="true">K</span><span>K-POP HAVEN <small>PH</small></span>
    </Link>
    <nav aria-label="Administration">
      <p className="nav-label">Workspace</p>
      {items.map(({ path, label, icon }) => <NavLink end key={path}
        to={path ? '/admin/' + path : '/admin'} className="nav-item"
        data-group-start={path === 'reports/sales' || undefined} onClick={onNavigate}>
        <Icon name={icon} /><span className="nav-item-label">{label}</span>
      </NavLink>)}
    </nav>
    <div className="sidebar-bottom">
      <div className="store-status"><span aria-hidden="true" /><div>
        <strong>Connected catalog</strong>
        <small>Connected orders and payments</small>
      </div></div>
      <div className="signed-in-card">
        <div className="admin-card"><span className="avatar" aria-hidden="true">{identity.initials}</span>
          <span className="session-identity">
            <strong>{identity.name}</strong>
            <small>Supabase sign-in</small>
          </span>
        </div>
        <button type="button" className="sign-out" onClick={async () => {
          if (await signOut()) { onNavigate(); navigate('/admin/login', { replace: true }) }
          else setSignOutError(true)
        }}>Sign out</button>
        {signOutError && <small role="alert">Sign-out failed. Try again.</small>}
      </div>
    </div>
  </>
}
