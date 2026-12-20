import { lazy } from 'react'
import { Route, Routes } from 'react-router'
import NotFoundPage from '../components/NotFoundPage'
import AdminLayout from '../layouts/AdminLayout'
import { RouteAccess } from '../services/RouteAccess'
import AdminProvider from './AdminProvider'
import AdminOnly from './components/AdminOnly'
import AdminLoginPage from './pages/AdminLoginPage'
import ConnectedCustomersPage from './pages/ConnectedCustomersPage'
import ConnectedOrdersPage from './pages/ConnectedOrdersPage'
import ConnectedStaffPage from './pages/ConnectedStaffPage'
import ConnectedVouchersPage from './pages/ConnectedVouchersPage'
import ConnectedOverviewPage from './pages/ConnectedOverviewPage'

const loadCatalogPage = () => import('./pages/CatalogPage')
const CatalogPage = lazy(loadCatalogPage)
const loadConnectedInventoryReport = () => import('./pages/ConnectedInventoryReport')
const ConnectedInventoryReport = lazy(loadConnectedInventoryReport)
const loadConnectedReportsPage = () => import('./pages/ConnectedReportsPage')
const ConnectedReportsPage = lazy(loadConnectedReportsPage)

window.setTimeout(() => { for (const load of [loadCatalogPage, loadConnectedInventoryReport, loadConnectedReportsPage]) void load().catch(() => {}) }, 2000)

export default function AdminRoutes() {
  return <Routes>
    <Route element={<AdminProvider />}>
      <Route path="login" element={<AdminLoginPage />} />
      <Route element={<RouteAccess workspace />}>
        <Route element={<AdminLayout />}>
          <Route index element={<ConnectedOverviewPage />} />
          <Route path="orders" element={<ConnectedOrdersPage />} />
          <Route path="products" element={<AdminOnly title="Products"><CatalogPage key="products" /></AdminOnly>} />
          <Route path="inventory" element={<CatalogPage key="inventory" inventory />} />
          <Route path="customers" element={<AdminOnly title="Customers"><ConnectedCustomersPage /></AdminOnly>} />
          <Route path="vouchers" element={<AdminOnly title="Vouchers"><ConnectedVouchersPage /></AdminOnly>} />
          <Route path="staff" element={<AdminOnly title="Staff"><ConnectedStaffPage /></AdminOnly>} />
          <Route path="reports/sales" element={<AdminOnly title="Sales report"><ConnectedReportsPage key="sales" kind="sales" /></AdminOnly>} />
          <Route path="reports/best-sellers" element={<AdminOnly title="Best sellers"><ConnectedReportsPage key="best" kind="best" /></AdminOnly>} />
          <Route path="reports/inventory" element={<AdminOnly title="Inventory report"><ConnectedInventoryReport /></AdminOnly>} />
          <Route path="reports/customers" element={<AdminOnly title="Customer report"><ConnectedReportsPage key="customers" kind="customers" /></AdminOnly>} />
          <Route path="*" element={<NotFoundPage admin />} />
        </Route>
      </Route>
    </Route>
  </Routes>
}
