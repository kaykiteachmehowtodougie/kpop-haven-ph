import { useEffect, useRef, useState, Suspense } from 'react'
import { Link, Outlet, useLocation, useSearchParams } from 'react-router'
import AdminNavigation from '../admin/components/AdminNavigation'
import Icon from '../admin/components/Icon'
import { useAdmin } from '../admin/context'
import { useAuth } from '../services/auth-context'
import { workspaceIdentity } from '../admin/workspace-identity'
import '../styles/admin.css'
import '../styles/admin-preview.css'

export default function AdminLayout() {
  const [menuOpen, setMenuOpen] = useState(false)
  const sidebar = useRef<HTMLElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const workspace = useAdmin()
  const { role } = workspace
  const identity = workspaceIdentity(workspace)
  const { mode } = useAuth()
  const { pathname } = useLocation()
  const [params, setParams] = useSearchParams()
  const fixtureScope = identity.kind === 'manager' || identity.kind === 'unavailable'
  const canSearch = !fixtureScope && /^\/admin(?:\/orders)?\/?$/.test(pathname)
  const query = params.get('q') ?? ''

  useEffect(() => {
    if (menuOpen) sidebar.current?.querySelector('a')?.focus()
  }, [menuOpen])

  return (
    <div className={'admin app-shell' + (mode === 'demo' ? ' offline-preview' : '')} onKeyDown={(event) => {
      if (event.key === 'Escape' && menuOpen) { setMenuOpen(false); menuButton.current?.focus() }
    }}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <aside ref={sidebar} id="admin-sidebar" className={'admin-sidebar sidebar' + (menuOpen ? ' open' : '')}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== menuButton.current) setMenuOpen(false)
        }}>
        <AdminNavigation onNavigate={() => {
          if (menuOpen) menuButton.current?.focus()
          setMenuOpen(false)
        }} />
      </aside>
      <main id="main-content" tabIndex={-1}>
        <header>
          <button className="mobile-menu" type="button" ref={menuButton}
            aria-label={menuOpen ? 'Close admin menu' : 'Open admin menu'} aria-controls="admin-sidebar"
            aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
            <Icon name="menu" />
          </button>
          <span className="scope-tag">{identity.kind === 'manager' ? 'Branch workspace'
            : identity.kind === 'unavailable' ? 'Local preview' : mode === 'demo' && identity.kind === 'staff' ? 'Staff workspace' : 'Administrative Dashboard'}</span>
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
            {mode === 'demo' ? <span className="workspace-branch">{identity.label}
              {workspace.preview?.actor?.branch ? ' · ' + workspace.preview.actor.branch + ' Branch' : ''}</span>
              : <span>{role === 'admin' ? 'Administrator' : 'Staff'}</span>}
            <Link to="/">Storefront</Link>
          </div>
        </header>
        <div className="content">
          <Suspense fallback={<p role="status">Loading workspace page…</p>}><Outlet /></Suspense>
          <p className="demo-note">{mode === 'demo'
            ? 'Demonstration data · Preview permissions only.'
            : role === 'admin' ? 'Connected catalog, inventory, orders, customers, vouchers and reports.'
              : 'Connected inventory and orders for your assigned branches.'}</p>
        </div>
      </main>
    </div>
  )
}
