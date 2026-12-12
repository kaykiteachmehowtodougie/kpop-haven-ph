import { useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useSearchParams } from 'react-router'
import AdminNavigation from '../admin/components/AdminNavigation'
import Icon from '../admin/components/Icon'
import { useAdmin } from '../admin/context'
import { useAuth } from '../services/auth-context'
import '../styles/admin.css'

export default function AdminLayout() {
  const [menuOpen, setMenuOpen] = useState(false)
  const sidebar = useRef<HTMLElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const { role, setRole } = useAdmin()
  const { mode } = useAuth()
  const { pathname } = useLocation()
  const [params, setParams] = useSearchParams()
  const canSearch = /^\/admin(?:\/orders)?\/?$/.test(pathname)
  const query = params.get('q') ?? ''

  useEffect(() => {
    if (menuOpen) sidebar.current?.querySelector('a')?.focus()
  }, [menuOpen])

  return (
    <div className="admin app-shell" onKeyDown={(event) => {
      if (event.key === 'Escape' && menuOpen) { setMenuOpen(false); menuButton.current?.focus() }
    }}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <aside ref={sidebar} id="admin-sidebar" className={'admin-sidebar sidebar' + (menuOpen ? ' open' : '')}>
        <AdminNavigation onNavigate={() => setMenuOpen(false)} />
      </aside>
      <main id="main-content" tabIndex={-1}>
        <header>
          <button className="mobile-menu" type="button" ref={menuButton}
            aria-label={menuOpen ? 'Close admin menu' : 'Open admin menu'} aria-controls="admin-sidebar"
            aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
            <Icon name="menu" />
          </button>
          <span className="scope-tag">Administrative Dashboard</span>
          <div className="header-actions">
            {canSearch && <label className="search">
              <Icon name="search" size={16} />
              <input value={query} aria-label="Search orders" placeholder="Search orders…" onChange={(event) => {
                const next = new URLSearchParams(params)
                if (event.target.value) next.set('q', event.target.value)
                else next.delete('q')
                setParams(next, { replace: true })
              }} />
            </label>}
            {mode === 'demo' ? <select aria-label="Preview role" value={role} onChange={(event) => setRole(event.target.value === 'staff' ? 'staff' : 'admin')}>
              <option value="admin">Admin preview</option><option value="staff">Staff preview</option>
            </select> : <span>{role === 'admin' ? 'Administrator' : 'Staff'}</span>}
            <Link to="/">Storefront</Link>
          </div>
        </header>
        <div className="content">
          <Outlet />
          <p className="demo-note">{mode === 'demo'
            ? 'Demonstration data · Preview permissions only.'
            : 'Connected catalog, inventory, orders and reports · Customer and voucher management use sample data.'}</p>
        </div>
      </main>
    </div>
  )
}
