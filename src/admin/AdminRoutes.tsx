import { lazy, Suspense } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router'
import NotFoundPage from '../components/NotFoundPage'
import AdminLayout from '../layouts/AdminLayout'
import { RouteAccess } from '../services/RouteAccess'
import { appMode } from '../services/supabase'
import AdminProvider from './AdminProvider'
import AdminOnly from './components/AdminOnly'
import AdminLoginPage from './pages/AdminLoginPage'
import ConnectedCustomersPage from './pages/ConnectedCustomersPage'
import ConnectedOrdersPage from './pages/ConnectedOrdersPage'
import ConnectedVouchersPage from './pages/ConnectedVouchersPage'
import ConnectedOverviewPage from './pages/ConnectedOverviewPage'
import CustomersPage from './pages/CustomersPage'
import OrdersPage from './pages/OrdersPage'
import OverviewPage from './pages/OverviewPage'
import ReportsPage, { InventoryReport } from './pages/ReportsPage'
import VouchersPage from './pages/VouchersPage'
import BranchWorkspace, { LegacyWorkspaceAccess, PreviewDenied } from './branch-preview/BranchWorkspace'
import EmployeeManagement from './branch-preview/EmployeeManagement'
import { branchPages } from './branch-preview/preview'
import SecurityPreview, { PreviewMfaGate } from './mfa-preview/SecurityPreview'
import { PasswordRecoveryPreview } from './mfa-preview/AccountLifecycle'
import AuditDashboard from './security-audit/AuditDashboard'
import { useAdmin } from './context'

function PreviewWorkspaceAccess() {
  const { preview } = useAdmin()
  const { pathname, search } = useLocation()
  if (!preview || preview.actor?.active) return <Outlet />
  return <Navigate to={'/admin/login?' + new URLSearchParams({ next: pathname + search })} replace />
}

const CatalogPage = lazy(() => import('./pages/CatalogPage'))
const SupplierWorkspace = lazy(() => import('./suppliers/SupplierWorkspace'))
const PurchaseOrderWorkspace = lazy(() => import('./purchase-orders/PurchaseOrderWorkspace'))
const ShipmentWorkspace = lazy(() => import('./shipments/ShipmentWorkspace'))
const ReceivingWorkspace = lazy(() => import('./receiving/ReceivingWorkspace'))
const PayablesWorkspace = lazy(() => import('./payables/PayablesWorkspace'))
const PerformanceWorkspace = lazy(() => import('./supplier-performance/PerformanceWorkspace'))
const LandedCostWorkspace = lazy(() => import('./landed-cost/LandedCostWorkspace'))
const AdminPreorders = lazy(() => import('../features/preorders/AdminPreorders'))
const ConnectedInventoryReport = lazy(() => import('./pages/ConnectedInventoryReport'))
const ConnectedReportsPage = lazy(() => import('./pages/ConnectedReportsPage'))
const WorkspaceSupport = lazy(() => import('../features/support/WorkspaceSupport'))
const WorkspacePaymentVerification = lazy(() => import('../features/payment-preview/WorkspacePaymentVerification'))
const AdminWallet = lazy(() => import('../features/wallet-preview/WalletPreview').then(module => ({ default: module.AdminWallet })))
const ReconciliationWorkspace = lazy(() => import('../features/reconciliation/ReconciliationWorkspace'))
const DeliveryWorkspace = lazy(() => import('../features/delivery/DeliveryWorkspace'))
const ReservationWorkspace = lazy(() => import('../features/reservations/ReservationPreview').then(module => ({ default: module.ReservationWorkspace })))
const DeliveryExceptionWorkspace = lazy(() => import('../features/delivery-exceptions/DeliveryExceptions').then(module => ({ default: module.DeliveryExceptionWorkspace })))

export default function AdminRoutes() {
  const demo = appMode === 'demo'
  return <Routes>
    <Route element={<AdminProvider />}>
      <Route path="login" element={<AdminLoginPage />} />
      {demo && <Route path="password-preview" element={<PasswordRecoveryPreview />} />}
      <Route element={demo ? <PreviewWorkspaceAccess /> : <RouteAccess workspace />}>
        {demo && <Route path="security" element={<SecurityPreview />} />}
        <Route element={<PreviewMfaGate />}>
        <Route element={<AdminLayout />}>
          {demo && <Route path="branch">
            <Route index element={<BranchWorkspace key="branch-dashboard" page="" />} />
            {branchPages.filter(item => item.path).map(item => <Route key={item.path} path={item.path}
              element={<BranchWorkspace key={item.path} page={item.path} />} />)}
            <Route path="*" element={<PreviewDenied />} />
          </Route>}
          {demo && <Route path="employees" element={<EmployeeManagement />} />}
          {demo && <Route path="audit" element={<AdminOnly title="Security audit"><AuditDashboard /></AdminOnly>} />}
          {demo && <Route path="suppliers/*" element={<AdminOnly title="Supplier management">
            <Suspense fallback={<p className="panel" role="status">Loading supplier preview…</p>}><SupplierWorkspace /></Suspense>
          </AdminOnly>} />}
          {demo && <Route path="purchase-orders/*" element={<PurchaseOrderWorkspace />} />}
          {demo && <Route path="shipments/*" element={<ShipmentWorkspace />} />}
          {demo && <Route path="receiving/*" element={<ReceivingWorkspace />} />}
          {demo && <Route path="supplier-payments/*" element={<AdminOnly title="Supplier payments"><PayablesWorkspace /></AdminOnly>} />}
          {demo && <Route path="supplier-performance" element={<AdminOnly title="Supplier performance"><PerformanceWorkspace /></AdminOnly>} />}
          {demo && <Route path="landed-cost" element={<AdminOnly title="Landed cost management"><LandedCostWorkspace /></AdminOnly>} />}
          {demo && <Route path="preorders" element={<AdminOnly title="Pre-order management"><AdminPreorders /></AdminOnly>} />}
          {demo && <Route path="preorder-fulfillment" element={<AdminPreorders branchOnly />} />}
          <Route element={<LegacyWorkspaceAccess />}>
          <Route index element={demo ? <OverviewPage /> : <ConnectedOverviewPage />} />
          <Route path="orders" element={demo ? <OrdersPage /> : <ConnectedOrdersPage />} />
          {demo && <Route path="support" element={<WorkspaceSupport />} />}
          {demo && <Route path="payment-verification" element={<WorkspacePaymentVerification />} />}
          {demo && <Route path="wallet" element={<AdminOnly title="Wallet management"><AdminWallet /></AdminOnly>} />}
          {demo && <Route path="reconciliation" element={<ReconciliationWorkspace />} />}
          {demo && <Route path="delivery" element={<AdminOnly title="Delivery management"><DeliveryWorkspace /></AdminOnly>} />}
          {demo && <Route path="reservations" element={<ReservationWorkspace />} />}
          {demo && <Route path="delivery-exceptions" element={<DeliveryExceptionWorkspace />} />}
          <Route path="products" element={<CatalogPage key="products" />} />
          <Route path="inventory" element={<CatalogPage key="inventory" inventory />} />
          <Route path="customers" element={demo ? <CustomersPage />
            : <AdminOnly title="Customers"><ConnectedCustomersPage /></AdminOnly>} />
          <Route path="vouchers" element={<AdminOnly title="Vouchers">{demo ? <VouchersPage /> : <ConnectedVouchersPage />}</AdminOnly>} />
          <Route path="reports/sales" element={<AdminOnly title="Sales report">{demo ? <ReportsPage key="sales" kind="sales" /> : <ConnectedReportsPage key="sales" kind="sales" />}</AdminOnly>} />
          <Route path="reports/best-sellers" element={<AdminOnly title="Best sellers">{demo ? <ReportsPage key="best" kind="best" /> : <ConnectedReportsPage key="best" kind="best" />}</AdminOnly>} />
          <Route path="reports/inventory" element={<AdminOnly title="Inventory report">{demo ? <InventoryReport /> : <ConnectedInventoryReport />}</AdminOnly>} />
          <Route path="reports/customers" element={<AdminOnly title="Customer report">{demo ? <ReportsPage key="customers" kind="customers" /> : <ConnectedReportsPage key="customers" kind="customers" />}</AdminOnly>} />
          <Route path="*" element={<NotFoundPage admin />} />
          </Route>
        </Route>
        </Route>
      </Route>
    </Route>
  </Routes>
}
