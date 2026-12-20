import { useEffect, useRef, useState, Suspense } from 'react'
import { Outlet, useLocation, useSearchParams } from 'react-router'
import AdminNavigation from '../admin/components/AdminNavigation'
import Skeleton from '../admin/components/Skeleton'
import Icon from '../admin/components/Icon'
import { useAdmin } from '../admin/context'
import '../styles/admin.css'

export default function AdminLayout() {
  const [menuOpen, setMenuOpen] = useState(false)
  const sidebar = useRef<HTMLElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const { role } = useAdmin()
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
            <span>{role === 'admin' ? 'Administrator' : 'Staff'}</span>
          </div>
        </header>
        <div className="content">
          <Suspense fallback={<Skeleton label="Loading workspace page…" />}><Outlet /></Suspense>
          <p className="demo-note">{role === 'admin' ? 'Connected catalog, inventory, orders, customers, vouchers and reports.'
            : 'Connected inventory and orders for your assigned branches.'}</p>
        </div>
      </main>
    </div>
  )
}
