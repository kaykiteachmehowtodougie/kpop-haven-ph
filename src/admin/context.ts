import { createContext, useContext } from 'react'
import type { CatalogWorkspace } from './catalog/catalog-api'
import type { AdminProduct, Branch, Role, StockRow } from './model'

export type AdminState = {
  catalog?: CatalogWorkspace
  catalogError: string
  refreshCatalog: () => void
  role: Role
  availableBranches: readonly Branch[]
  products: AdminProduct[]
  stock: StockRow[]
}

export const adminContext = createContext<AdminState | null>(null)

export function useAdmin() {
  const value = useContext(adminContext)
  if (!value) throw new Error('Admin context is unavailable')
  return value
}
