import { Component, lazy, Suspense, type ReactNode } from 'react'
import { Route, Routes } from 'react-router'
import { internalDemoBuild } from './services/supabase'

const StorefrontRoutes = lazy(() => import('./storefront/StorefrontRoutes'))
const AdminRoutes = lazy(() => import('./admin/AdminRoutes'))
const InternalDemoRoutes = lazy(() => import('./internal-demo/InternalDemoRoutes'))

class RouteBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? (
      <main className="route-message">
        <h1>Page unavailable</h1>
        <p role="alert">The page could not load. Reload to try again.</p>
        <button type="button" onClick={() => window.location.reload()}>Reload page</button>
      </main>
    ) : (
      <Suspense fallback={<div className="route-message" role="status">Loading page…</div>}>
        {this.props.children}
      </Suspense>
    )
  }
}

export default function App() {
  if (internalDemoBuild) return <RouteBoundary><InternalDemoRoutes /></RouteBoundary>
  return <Routes>
    <Route path="admin/*" element={<RouteBoundary key="workspace"><AdminRoutes /></RouteBoundary>} />
    <Route path="*" element={<RouteBoundary key="storefront"><StorefrontRoutes /></RouteBoundary>} />
  </Routes>
}
