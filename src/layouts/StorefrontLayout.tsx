import { useEffect, Suspense } from 'react'
import { Check } from 'lucide-react'
import { Outlet, useLocation } from 'react-router'
import Skeleton from '../admin/components/Skeleton'
import StorefrontHeader from '../storefront/components/StorefrontHeader'
import StorefrontFooter from '../storefront/components/StorefrontFooter'
import { StorefrontProvider } from '../storefront/StorefrontProvider'
import { useStorefront } from '../storefront/StorefrontContext'
import { useAuth } from '../services/auth-context'
import '../styles/storefront.css'

function StorefrontShell() {
  const { pathname } = useLocation()
  const { toast } = useStorefront()
  const page = pathname.replace(/\/+$/, '')
  const standalone = ['/login', '/register', '/order-confirmation'].includes(page)
  const inCheckout = ['/checkout', '/payment'].includes(page)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <div className="storefront">
      <a className="skip-link" href="#main-content">Skip to content</a>
      {!standalone && <StorefrontHeader key={pathname} />}
      <main id="main-content" tabIndex={-1}>
        <Suspense fallback={<div className="content-section"><Skeleton label="Loading page…" /></div>}><Outlet /></Suspense>
      </main>
      {!standalone && !inCheckout && <StorefrontFooter />}
      <div role="status" aria-live="polite">
        {toast && <div className="toast"><Check size={16} aria-hidden="true" />{toast}</div>}
      </div>
    </div>
  )
}

export default function StorefrontLayout() {
  const { session, access, previousAccess } = useAuth()
  return <StorefrontProvider identity={session?.user.id ?? 'guest'} customer={(access ?? previousAccess)?.role === 'customer'}><StorefrontShell /></StorefrontProvider>
}
