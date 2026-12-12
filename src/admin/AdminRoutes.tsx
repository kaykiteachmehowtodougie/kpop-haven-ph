import { Route, Routes } from 'react-router'
import NotFoundPage from '../components/NotFoundPage'
import AdminLayout from '../layouts/AdminLayout'
import { RouteAccess } from '../services/RouteAccess'
import { appMode } from '../services/supabase'
import AdminProvider from './AdminProvider'
import AdminOnly from './components/AdminOnly'
import AdminLoginPage from './pages/AdminLoginPage'
import CatalogPage from './pages/CatalogPage'
import ConnectedInventoryReport from './pages/ConnectedInventoryReport'
import ConnectedOrdersPage from './pages/ConnectedOrdersPage'
import ConnectedOverviewPage from './pages/ConnectedOverviewPage'
import ConnectedReportsPage from './pages/ConnectedReportsPage'
import CustomersPage from './pages/CustomersPage'
import OrdersPage from './pages/OrdersPage'
import OverviewPage from './pages/OverviewPage'
import ReportsPage, { InventoryReport } from './pages/ReportsPage'
import VouchersPage from './pages/VouchersPage'

export default function AdminRoutes() {
  return <Routes>
    <Route element={<AdminProvider />}>
      <Route path="login" element={<AdminLoginPage />} />
      <Route element={<RouteAccess workspace />}>
        <Route element={<AdminLayout />}>
          <Route index element={appMode === 'connected' ? <ConnectedOverviewPage /> : <OverviewPage />} />
          <Route path="orders" element={appMode === 'connected' ? <ConnectedOrdersPage /> : <OrdersPage />} />
          <Route path="products" element={<CatalogPage key="products" />} />
          <Route path="inventory" element={<CatalogPage key="inventory" inventory />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="vouchers" element={<AdminOnly title="Vouchers"><VouchersPage /></AdminOnly>} />
          <Route path="reports/sales" element={<AdminOnly title="Sales report">{appMode === 'connected' ? <ConnectedReportsPage key="sales" kind="sales" /> : <ReportsPage key="sales" kind="sales" />}</AdminOnly>} />
          <Route path="reports/best-sellers" element={<AdminOnly title="Best sellers">{appMode === 'connected' ? <ConnectedReportsPage key="best" kind="best" /> : <ReportsPage key="best" kind="best" />}</AdminOnly>} />
          <Route path="reports/inventory" element={<AdminOnly title="Inventory report">{appMode === 'connected' ? <ConnectedInventoryReport /> : <InventoryReport />}</AdminOnly>} />
          <Route path="reports/customers" element={<AdminOnly title="Customer report">{appMode === 'connected' ? <ConnectedReportsPage key="customers" kind="customers" /> : <ReportsPage key="customers" kind="customers" />}</AdminOnly>} />
          <Route path="*" element={<NotFoundPage admin />} />
        </Route>
      </Route>
    </Route>
  </Routes>
}
