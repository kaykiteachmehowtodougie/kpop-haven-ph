import { createContext, useContext, type Dispatch, type SetStateAction } from 'react'
import type { CatalogWorkspace } from './catalog/catalog-api'
import type { AdminProduct, Branch, Customer, Order, Role, StockRow, Voucher } from './model'
import type { Employee, PreviewAction, PreviewResult, readBranchWork, readEmployeeManagement, readStaffActivity } from './branch-preview/preview'
import type { factorStatus, MfaCommand, AccountCommand } from './mfa-preview/state'
import type { Incident, Lifecycle } from './mfa-preview/lifecycle'
import type { SupplierProduct } from './suppliers/model'

type Setter<T> = Dispatch<SetStateAction<T>>
export type AdminState = {
  connected: boolean
  catalog?: CatalogWorkspace
  catalogError: string
  refreshCatalog: () => void
  role: Role
  preview?: {
    actor: Employee | undefined
    managers: Employee[]
    staff: Employee[]
    signIn: (id: string) => void
    security: {
      entryAllowed: boolean
      required: boolean
      status: ReturnType<typeof factorStatus>
      challengeActive: boolean
      pendingRecovery: Employee[]
      events: { actor: string; activity: string; at: number }[]
      submit: (command: MfaCommand) => void
      result?: Pick<PreviewResult, 'ok' | 'message'>
      accountAction: (command: AccountCommand) => void
      verified: boolean
      incident?: Incident
      incidents: (Incident & { account: string; reviewer?: string })[]
      sessions: Lifecycle['sessions']
      currentSession: Lifecycle['current']
      notifications: Lifecycle['notifications']
      deactivationNotices: (Lifecycle['notifications'][number] & { account: string })[]
      password: Lifecycle['password']
      recoveryAccounts: Pick<Employee, 'id' | 'name'>[]
    }
    work: ReturnType<typeof readBranchWork>
    staffActivity: (branch: Branch) => ReturnType<typeof readStaffActivity>
    management: ReturnType<typeof readEmployeeManagement>
    submit: (action: PreviewAction) => void
    result?: Pick<PreviewResult, 'ok' | 'message'>
  }
  availableBranches: readonly Branch[]
  procurementCatalog: readonly (SupplierProduct & { description: string })[]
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
