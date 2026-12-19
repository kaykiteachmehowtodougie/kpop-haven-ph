import type { Branch } from '../../admin/model.ts'
import { stockKey, type Line } from './model.ts'

export const branchPriority: readonly Branch[] = ['Bacolod', 'Talisay', 'Silay']
export type BranchPolicy = Readonly<{ active: boolean; delivery: boolean; pickup: boolean; inbound: boolean; outbound: boolean }>
export type BranchPolicies = Readonly<Record<Branch, BranchPolicy>>
export const branchPolicies: BranchPolicies = {
  Bacolod: { active: true, delivery: true, pickup: true, inbound: true, outbound: true },
  Talisay: { active: true, delivery: true, pickup: true, inbound: true, outbound: true },
  Silay: { active: true, delivery: false, pickup: true, inbound: true, outbound: true },
}

export type Allocation = Line & { branch: Branch }
export type FulfillmentPlan = Readonly<{
  destination: Branch; allocations: readonly Allocation[]; transferRequests: number; transferredUnits: number
}>
type Availability = (branch: Branch, line: Line) => number
type Selection = { kind: 'pickup' | 'delivery'; destination?: Branch; postal?: string; policies?: BranchPolicies }

// Fictional location preferences only. Unlisted postcodes give all destinations equal rank.
const proximity: Readonly<Record<string, readonly Branch[]>> = {
  '6100': ['Bacolod', 'Talisay', 'Silay'], '6115': ['Talisay', 'Bacolod', 'Silay'],
  '6116': ['Silay', 'Talisay', 'Bacolod'], '6119': ['Silay', 'Talisay', 'Bacolod'],
}

export function planAllocation(lines: readonly Line[], available: Availability, selection: Selection) {
  const policies = selection.policies ?? branchPolicies
  const nearby = selection.kind === 'delivery' ? proximity[selection.postal?.trim() ?? ''] : undefined
  const valid = lines.length > 0 && lines.every(line => Number.isSafeInteger(line.quantity) && line.quantity > 0)
    && new Set(lines.map(line => stockKey('Bacolod', line))).size === lines.length
  if (!valid) throw new Error('Choose distinct variants with positive whole quantities.')

  const plans = branchPriority.flatMap(destination => {
    const policy = policies[destination]
    if (!policy.active || !policy[selection.kind]) return []
    const donors = branchPriority.filter(branch => branch !== destination && policies[branch].active && policies[branch].outbound)
    // With three branches there are at most four subsets to evaluate per destination.
    const subsets = policy.inbound ? 2 ** donors.length : 1
    const candidates: FulfillmentPlan[] = []
    for (let mask = 0; mask < subsets; mask++) {
      const sources = [destination, ...donors.filter((_, index) => mask & (1 << index))]
      const allocations: Allocation[] = []
      for (const line of lines) {
        let remaining = line.quantity
        for (const branch of sources) {
          const quantity = Math.min(remaining, available(branch, line))
          if (quantity > 0) allocations.push({ ...line, branch, quantity })
          remaining -= quantity
          if (!remaining) break
        }
      }
      if (allocations.reduce((sum, row) => sum + row.quantity, 0) !== lines.reduce((sum, row) => sum + row.quantity, 0)) continue
      const remote = allocations.filter(row => row.branch !== destination)
      candidates.push({ destination, allocations, transferRequests: new Set(remote.map(row => row.branch)).size,
        transferredUnits: remote.reduce((sum, row) => sum + row.quantity, 0) })
    }
    return candidates
  })
  plans.sort((a, b) => a.transferRequests - b.transferRequests || a.transferredUnits - b.transferredUnits ||
    (nearby ? nearby.indexOf(a.destination) - nearby.indexOf(b.destination) : 0) ||
    branchPriority.indexOf(a.destination) - branchPriority.indexOf(b.destination))
  return {
    plan: selection.destination ? plans.find(plan => plan.destination === selection.destination) : plans[0],
    alternatives: [...new Set(plans.map(plan => plan.destination))].filter(branch => branch !== selection.destination),
  }
}
