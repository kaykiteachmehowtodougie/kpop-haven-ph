import { useState } from 'react'
import { Outlet } from 'react-router'
import { useCatalogWorkspace } from './catalog/useCatalogWorkspace'
import { adminContext } from './context'
import { createDemoOrders, demoCustomers, demoProducts, demoStock, demoVouchers } from './demo'
import { branches, type Role } from './model'
import { useAuth } from '../services/auth-context'

function AdminStateProvider({ workspaceRole, scope, loadCatalog = false }: { workspaceRole?: Role; scope?: string[]; loadCatalog?: boolean }) {
  const [demoRole, setRole] = useState<Role>('admin')
  const role = workspaceRole ?? demoRole
  const connected = workspaceRole != null
  const catalogState = useCatalogWorkspace(loadCatalog, role === 'admin')
  const locations = scope ? branches.filter((name) => scope.includes(name.toLowerCase())) : branches
  const availableBranches = catalogState.catalog ? locations.filter((name) => catalogState.catalog?.branchIds[name]) : locations
  const [products, setProducts] = useState(demoProducts)
  const [stock, setInventory] = useState(demoStock)
  const [orders, setOrders] = useState(createDemoOrders)
  const [customers, setCustomers] = useState(demoCustomers)
  const [vouchers, setVouchers] = useState(demoVouchers)
  const visibleOrders = scope ? orders.filter((row) => row.branch && availableBranches.includes(row.branch)) : orders

  return <adminContext.Provider value={{
    ...catalogState, connected, role, setRole, availableBranches,
    products: connected ? catalogState.catalog?.products.filter((product) => !product.archived) ?? [] : products, setProducts,
    stock: connected ? catalogState.catalog?.stock ?? [] : stock, setInventory,
    orders: visibleOrders, setOrders,
    customers: scope ? customers.filter(({ id }) => visibleOrders.some((order) => order.customerId === id)) : customers,
    setCustomers, vouchers, setVouchers,
  }}><Outlet /></adminContext.Provider>
}

export default function AdminProvider() {
  const auth = useAuth()
  if (auth.mode === 'demo') return <AdminStateProvider />
  const access = auth.access ?? auth.previousAccess
  const role = access?.role === 'admin' ? 'admin' : 'staff'
  const scope = role === 'admin' ? undefined : access?.branchCodes ?? []
  const permitted = Boolean(auth.session && (access?.role === 'admin' || access?.role === 'staff'))
  return <AdminStateProvider key={auth.session?.user.id + ':' + role + ':' + scope?.join(',')}
    workspaceRole={role} scope={scope} loadCatalog={permitted} />
}
