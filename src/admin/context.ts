import { createContext, useContext, type Dispatch, type SetStateAction } from 'react'
import type { CatalogWorkspace } from './catalog/catalog-api'
import type { AdminProduct, Branch, Customer, Order, Role, StockRow, Voucher } from './model'

type Setter<T> = Dispatch<SetStateAction<T>>
export type AdminState = {
  connected: boolean
  catalog?: CatalogWorkspace
  catalogError: string
  refreshCatalog: () => void
  role: Role; setRole: Setter<Role>
  availableBranches: readonly Branch[]
  products: AdminProduct[]; setProducts: Setter<AdminProduct[]>
  stock: StockRow[]; setInventory: Setter<StockRow[]>
  orders: Order[]; setOrders: Setter<Order[]>
  customers: Customer[]; setCustomers: Setter<Customer[]>
  vouchers: Voucher[]; setVouchers: Setter<Voucher[]>
}

export const adminContext = createContext<AdminState | null>(null)

export function useAdmin() {
  const value = useContext(adminContext)
  if (!value) throw new Error('Admin preview context is unavailable')
  return value
}
