import type { Role } from './model'

export function workspaceIdentity({ role }: { role: Role }) {
  const label = role === 'admin' ? 'Administrator' : 'Staff'
  return { kind: role, label, badge: label, name: role === 'admin' ? label : 'Store staff', initials: role === 'admin' ? 'AD' : 'ST' }
}
