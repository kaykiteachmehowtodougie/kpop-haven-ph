import { Component, lazy, Suspense, type ReactNode } from 'react'
import { Route, Routes } from 'react-router'

const StorefrontRoutes = lazy(() => import('./storefront/StorefrontRoutes'))
const AdminRoutes = lazy(() => import('./admin/AdminRoutes'))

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
      <Suspense fallback={<div className="route-message spinner-text" role="status">Loading page…</div>}>
        {this.props.children}
      </Suspense>
    )
  }
}

export default function App() {
  return <Routes>
    <Route path="admin/*" element={<RouteBoundary key="workspace"><AdminRoutes /></RouteBoundary>} />
    <Route path="*" element={<RouteBoundary key="storefront"><StorefrontRoutes /></RouteBoundary>} />
  </Routes>
}
