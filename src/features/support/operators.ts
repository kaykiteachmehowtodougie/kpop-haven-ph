import { supportQueues, type SupportQueue } from './tickets.ts'

export type AssignmentEvent = {
  at: string; actor: string; from: string | null; to: string | null
  fromQueue: SupportQueue; queue: SupportQueue; reason: string
}
export type SupportOrder = { owner: string; reference: string; date: string; status: string; products: string }

const operators = [
  { id: 'demo-admin', name: 'Demo Administrator', queue: 'All' },
  { id: 'demo-central', name: 'Demo Central Desk', queue: 'Central' },
  ...supportQueues.filter(queue => queue !== 'Central').flatMap(queue => [
    { id: `demo-${queue}-staff`, name: `Demo ${queue} Staff`, queue },
    { id: `demo-${queue}-relief`, name: `Demo ${queue} Relief Staff`, queue },
  ]),
]

export const eligibleOperators = (queue: SupportQueue) => operators.filter(row => row.queue === 'All' || row.queue === queue)
