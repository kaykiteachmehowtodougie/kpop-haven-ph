import { Outlet } from 'react-router'
import { useCatalogWorkspace } from './catalog/useCatalogWorkspace'
import { adminContext } from './context'
import { branches, type Role } from './model'
import { useAuth } from '../services/auth-context'

function AdminStateProvider({ role, scope, loadCatalog }: { role: Role; scope?: string[]; loadCatalog: boolean }) {
  const catalogState = useCatalogWorkspace(loadCatalog, role === 'admin')
  const locations = scope ? branches.filter((name) => scope.includes(name.toLowerCase())) : branches
  const availableBranches = catalogState.catalog ? locations.filter((name) => catalogState.catalog?.branchIds[name]) : locations

  return <adminContext.Provider value={{
    ...catalogState, role, availableBranches,
    products: catalogState.catalog?.products.filter((product) => !product.archived) ?? [],
    stock: catalogState.catalog?.stock ?? [],
  }}><Outlet /></adminContext.Provider>
}

export default function AdminProvider() {
  const auth = useAuth()
  const access = auth.access ?? auth.previousAccess
  const role = access?.role === 'admin' ? 'admin' : 'staff'
  const scope = role === 'admin' ? undefined : access?.branchCodes ?? []
  const permitted = Boolean(auth.session && (access?.role === 'admin' || access?.role === 'staff'))
  return <AdminStateProvider key={auth.session?.user.id + ':' + role + ':' + scope?.join(',')}
    role={role} scope={scope} loadCatalog={permitted} />
}
