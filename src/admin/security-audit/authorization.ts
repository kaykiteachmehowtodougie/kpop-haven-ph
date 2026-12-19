import type { Branch } from '../model.ts'

export type FixturePrincipal = { role: 'guest' | 'customer' | 'staff' | 'manager' | 'admin' | 'omnispace';
  active: boolean; verified: boolean; branch: Branch | null; owner?: string }
export const branchPermissions = ['dashboard', 'orders', 'payment-evidence', 'inventory', 'reservations', 'transfers',
  'delivery', 'returns', 'support', 'branch-reports'] as const
export const administrativePermissions = ['refund', 'store-credit', 'transfer-approval', 'purchase-approval', 'employee-role',
  'employee-branch', 'shipping', 'financial-reports', 'reconciliation-approval', 'restock', 'organization-security', 'audit', 'export'] as const
type Permission = typeof branchPermissions[number] | typeof administrativePermissions[number] | 'purchase-draft' | 'customer-account' | 'customer-order' | 'customer-evidence'

export function permitsFixture(actor: FixturePrincipal, permission: Permission, target: { branch?: Branch; owner?: string } = {}) {
  if (!actor.active || actor.role === 'guest' || actor.role === 'omnispace') return false
  if (permission === 'customer-account' || permission === 'customer-order' || permission === 'customer-evidence') {
    return actor.role === 'customer' && !!actor.owner && actor.owner === target.owner
  }
  if (actor.role === 'customer') return false
  if (actor.role === 'admin') return actor.verified
  if (!actor.branch || actor.branch !== target.branch || (actor.role === 'manager' && !actor.verified)) return false
  if (permission === 'purchase-draft') return actor.role === 'manager'
  return branchPermissions.some(value => value === permission)
}

export function mergeScopedRows<T>(all: T[], inScope: (row: T) => boolean, update: (rows: T[]) => T[], key?: (row: T) => string) {
  const visible = all.filter(inScope)
  const outside = all.filter(row => !inScope(row))
  const changed = update(visible)
  const reserved = key ? new Set(outside.map(key)) : undefined
  if (changed.some(row => !inScope(row) || (key && reserved?.has(key(row))))) return all
  return [...outside, ...changed]
}
