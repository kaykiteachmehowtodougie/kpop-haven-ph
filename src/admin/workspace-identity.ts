import type { AdminState } from './context'

const roleLabels = {
  admin: 'Administrator',
  manager: 'Branch Manager',
  staff: 'Staff',
  unavailable: 'Preview unavailable',
} as const

export function workspaceIdentity({ role, preview }: Pick<AdminState, 'role' | 'preview'>) {
  const actor = preview?.actor
  const kind = preview ? actor?.active ? actor.role : 'unavailable' : role
  const label = roleLabels[kind]
  const branch = kind === 'manager' ? actor?.branch : undefined
  return {
    kind,
    label,
    branch,
    badge: preview && kind !== 'unavailable' ? `${label} preview` : label,
    name: branch ? `${branch} Branch` : kind === 'admin' && preview ? 'Organization Administrator' : label,
    initials: { admin: 'AD', manager: 'BM', staff: 'ST', unavailable: '—' }[kind],
  }
}
