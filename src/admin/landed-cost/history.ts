import type { PoActor } from '../purchase-orders/model.ts'
import type { ChangeIdentity } from '../shipments/model.ts'
import { canManageSuppliers } from '../suppliers/model.ts'
import { calculate, expenseKey, methods, bases, treatments, type Calculation, type Options, type ShipmentCosts } from './calculation.ts'

export type CostVersion = Readonly<ChangeIdentity & { shipmentId: string; reference: string; revision: number; reason: string;
  options: Options; source: ShipmentCosts; calculation: Calculation; explanations: Record<string, string> }>
type Event = ChangeIdentity & { subject: string; action: string; reason: string }
export type History = { versions: readonly CostVersion[]; events: readonly Event[] }
export const emptyHistory: History = { versions: [], events: [] }
export const costApproval = (history: History, id: string) => history.events.find(item => item.subject === id && item.action === 'Calculation approved')
export const activeVersions = (history: History) => [...new Map(history.versions.filter(row => costApproval(history, row.id))
  .map(row => [row.shipmentId, row])).values()]
export const latestVersion = (history: History, shipmentId: string) => history.versions.filter(item => item.shipmentId === shipmentId).at(-1)
export const canUseCosts = (actor?: PoActor): actor is PoActor => canManageSuppliers(actor) === true
type Command = { type: 'save'; options: Options; explanations: Record<string, string>; reason: string } |
  { type: 'approve'; versionId: string; checks: boolean; reason: string } | { type: 'export'; format: string }
const equivalent = (value: unknown) => JSON.stringify(value, (_key, member: unknown) => typeof member === 'bigint' ? String(member) : member)
const err = (error: string) => ({ error })

export function updateHistory(history: History, command: Command, actor: PoActor | undefined, context: { at: string; key: string; source?: ShipmentCosts; expected: number }) {
  if (!canUseCosts(actor)) return err('Verified Administrator access is required for procurement costs.')
  if (history.events.length !== context.expected || history.events.some(item => item.id === context.key)) return err('Cost history changed. Review the current record.')
  const change = { id: context.key, at: context.at, actor: actor.id, actorName: actor.name }
  const event = (subject: string, action: string, reason: string): Event => ({ ...change, subject, action, reason })
  if (command.type === 'export') return { history: { ...history, events: [...history.events, event('Cost reports', 'Report exported', command.format)] } }
  const { source } = context
  if (!source || !command.reason.trim()) return err('Select current shipment evidence and provide a reason.')
  const previous = latestVersion(history, source.shipment.id)
  if (command.type === 'save') {
    const { options } = command
    if (!methods.includes(options.method) || !bases.includes(options.basis) || !treatments.includes(options.treatment)) return err('Select a valid allocation method and basis.')
    const calculation = calculate(source, options)
    const version = structuredClone({ ...change, shipmentId: source.shipment.id, reference: 'LC-' + source.shipment.reference,
      revision: (previous?.revision ?? 0) + 1, reason: command.reason.trim(), options, source, calculation, explanations: command.explanations })
    const actions = [event(version.id, previous ? 'Cost revised' : 'Cost calculated', version.reason),
      event(version.id, 'FX snapshots captured', [...new Set(calculation.rows.flatMap(row => [row.estimate?.fx?.id, ...row.invoice.map(item => item.origin.fx?.id)])
        .concat(calculation.allocations.map(row => row.expense.fx?.id)).filter(Boolean))].join(', ') || 'No applicable snapshots'),
      ...calculation.allocations.map(item => event(version.id, 'Expense allocated', item.expense.reference + ' · ' + item.method)),
      ...calculation.issues.filter(item => command.explanations[item.key]?.trim()).map(item => event(version.id, 'Discrepancy reviewed', item.key))]
    return { history: { versions: [...history.versions, version], events: [...history.events, ...actions.map((item, index) =>
      index ? { ...item, id: change.id + ':' + index } : item)] } }
  }
  if (!previous || previous.id !== command.versionId || costApproval(history, previous.id)) return err('Approve the latest unapproved calculation version.')
  if (!command.checks || previous.calculation.issues.some(item => item.blocking || !previous.explanations[item.key]?.trim()) ||
    previous.calculation.allocations.some(item => item.difference !== 0n)) {
    return err('Resolve blocking findings, explain open discrepancies and confirm expense, FX, quantity and rounding checks.')
  }
  if (equivalent(previous.source) !== equivalent(source)) return err('Underlying procurement evidence changed. Save a new calculation version for review.')
  const keys = new Set(activeVersions(history).filter(row => row.shipmentId !== previous.shipmentId).flatMap(row =>
    row.calculation.allocations.map(allocation => expenseKey(row.source.shipment.supplierId, allocation.expense))))
  if (previous.calculation.allocations.some(row => keys.has(expenseKey(source.shipment.supplierId, row.expense)))) {
    return err('An expense reference is already allocated in another approved shipment calculation.')
  }
  return { history: { ...history, events: [...history.events, event(previous.id, 'Calculation approved', command.reason.trim())] } }
}
