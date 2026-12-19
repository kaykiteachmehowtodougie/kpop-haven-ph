import { deliveryPreview, activeDeliveryVersion } from '../delivery/service.ts'
import { deliveryOptions, manilaDeliveryDay } from '../delivery/pricing.ts'
import { destinations } from '../delivery/fixtures.ts'
import type { Viewer } from '../payment-preview/model.ts'
import type { Line } from '../reservations/model.ts'
import { supportPreview } from '../support/preview-service.ts'
import type { TicketDraft, TicketSubmitter } from '../support/tickets.ts'
import { walletOwners } from '../wallet-preview/model.ts'
import { exceptionFixtures } from './fixtures.ts'
import { custody, inspected, isEvidence, notified, reasons, responsibility, variantKey, whole,
  type ClaimState, type Costs, type Event, type ExceptionCase, type Reason, type Responsibility, type Source, type State } from './model.ts'

type Command = { key: string } & (
  | { kind: 'attempt'; reference: string; courierReference: string; reason: Reason; explanation: string; evidence: string; communication: string; next: string; at?: string }
  | { kind: 'delivered'; recipient: string; authorized: boolean; method: string; evidence: string; courierReference: string; cod: number; receipt: string }
  | { kind: 'investigate' | 'resolve' | 'send-resolution'; note: string }
  | { kind: 'recommend' | 'assess'; value: Responsibility; note: string; evidence: string }
  | { kind: 'address'; destination: string; recipient: string }
  | { kind: 'redelivery'; provider: string; tracking: string; cost: number; note: string }
  | { kind: 'approve-redelivery'; note: string; evidence: string }
  | { kind: 'return'; provider: string; tracking: string; note: string; manifest?: readonly Line[] }
  | { kind: 'return-dispatch' | 'return-transit'; note: string; evidence: string }
  | { kind: 'receive'; line: string; received: number; missing: number; note: string; evidence: string }
  | { kind: 'inspect'; line: string; accepted: number; damaged: number; rejected: number; condition: string; note: string; evidence: string }
  | { kind: 'restock' | 'review-defect' | 'approve-financial'; note: string; evidence: string }
  | { kind: 'defect'; reason: 'damage' | 'incorrect' | 'missing'; evidence: string; note: string }
  | { kind: 'costs'; values: Costs; note: string; evidence: string }
  | { kind: 'financial-request'; resolution: 'refund' | 'store credit'; amount: number; consent: boolean }
  | { kind: 'claim'; amount: number; note: string; evidence: string }
  | { kind: 'claim-transition'; status: ClaimState; note: string; evidence: string }
)
export type { Command }

type Dependencies = {
  now?: () => Date; seeds?: readonly Source[]; sources?: () => readonly Source[]; subscribeSource?: (listener: () => void) => () => void
  versions?: typeof deliveryPreview.getVersions
  restock?: (viewer: Viewer, source: Source, reference: string, lines: readonly Line[]) => void
  submitTicket?: (submitter: TicketSubmitter, draft: TicketDraft) => Promise<{ id: string }>
}

const read = (viewer: Viewer, source: Source) => viewer.role === 'admin' || (viewer.role === 'staff'
  ? viewer.branch === source.branch : viewer.id === source.owner)
const operator = (viewer: Viewer) => { if (viewer.role === 'customer') throw new Error('Branch operations access required.') }
const admin = (viewer: Viewer) => { if (viewer.role !== 'admin') throw new Error('Administrator approval required.') }
const owner = (viewer: Viewer, source: Source) => { if (viewer.role !== 'customer' || viewer.id !== source.owner) throw new Error('Order owner authorization required.') }
const actor = (viewer: Viewer) => viewer.role === 'admin' ? 'Demo Administrator' : viewer.role === 'staff' ? `Demo ${viewer.branch} Staff` : 'Demo customer'
const supportReasons = { 'Failed delivery': 'delivery', 'Incorrect merchandise': 'damage', 'Missing merchandise': 'damage',
  'Damaged merchandise': 'damage', 'Redelivery request': 'delivery', 'Return shipping': 'returns', 'Refund concern': 'returns' } as const
export const supportTopics = Object.keys(supportReasons) as (keyof typeof supportReasons)[]
const claimTransitions: Record<ClaimState, readonly ClaimState[]> = {
  Draft: ['Submitted'], Submitted: ['Under Review'], 'Under Review': ['Approved', 'Rejected'], Approved: ['Resolved'], Rejected: ['Resolved'], Resolved: [],
}
const clean = (value: string, label = 'reason') => {
  const result = value.trim()
  if (!result || result.length > 300) throw new Error(`Enter a ${label} of 1–300 characters.`)
  return result
}
const proof = (value: string) => {
  if (!isEvidence(value)) throw new Error('Enter a fictional evidence reference beginning DEMO-.')
  return value
}

export function createDeliveryExceptions({ now = () => new Date(), seeds = exceptionFixtures(now()), sources = () => [], subscribeSource,
  versions = deliveryPreview.getVersions, restock, submitTicket = supportPreview.submit }: Dependencies = {}) {
  const cases = new Map<string, ExceptionCase>()
  const mutationKeys = new Map<string, string>()
  const receiptRefs = new Set<string>()
  const listeners = new Set<() => void>()
  const inFlightTickets = new Map<string, Promise<string>>()
  let revision = 0
  const notify = () => { revision++; for (const listener of listeners) listener() }
  subscribeSource?.(notify)
  deliveryPreview.subscribe(notify)

  function load() {
    for (const source of [...seeds, ...sources()]) if (!cases.has(source.order)) {
      cases.set(source.order, { source: structuredClone(source), attempts: [], events: [], updates: [], tickets: [], redeliveryHistory: [], costHistory: [], deliveryAt: source.deliveredAt })
    }
  }

  function get(viewer: Viewer, id: string) {
    load()
    const row = cases.get(id)
    if (!row || !read(viewer, row.source)) throw new Error('This delivery is unavailable to the current preview role.')
    return row
  }

  function availableProviders(row: ExceptionCase) {
    const destination = row.customerInfo ? destinations.find(value => value.id === row.customerInfo?.destination) : row.source.quote.destination
    const selected = activeDeliveryVersion(versions(), manilaDeliveryDay(now()))
    const coverage = destination && deliveryOptions(selected, destination)
    return coverage?.status === 'available' ? coverage.couriers.map(item => ({ id: item.id, name: item.name })) : []
  }

  function event(viewer: Viewer, action: string, note: string, evidence?: string): Event {
    return { action, at: now().toISOString(), actor: actor(viewer), reason: clean(note), ...(evidence ? { evidence: proof(evidence) } : {}) }
  }

  function state(row: ExceptionCase, next: State, entry: Event) {
    row.state = next
    row.events.push(entry)
    message(row, notified[next])
  }

  function message(row: ExceptionCase, text: string) {
    if (row.updates.at(-1)?.text !== text) row.updates.push({ at: now().toISOString(), text })
  }

  function requireState(row: ExceptionCase, ...allowed: State[]) {
    if (!row.state || !allowed.includes(row.state)) throw new Error('This action is unavailable at the current exception status.')
  }

  function returnLine(row: ExceptionCase, key: string) {
    const line = row.returnShipment?.lines.find(item => variantKey(item) === key)
    if (!line) throw new Error('The product variant is not on this return manifest.')
    return line
  }

  function attemptContext(row: ExceptionCase) {
    if (row.deliveryAt || row.state && !(row.state === 'redelivery' && row.redelivery?.approved)) {
      throw new Error('An approved redelivery or an open original shipment is required.')
    }
    return row.redelivery?.approved ? { provider: row.redelivery.provider, tracking: row.redelivery.tracking }
      : { provider: row.source.quote.courier.name, tracking: row.source.tracking }
  }

  function mutate(row: ExceptionCase, viewer: Viewer, command: Command) {
    const { source } = row
    switch (command.kind) {
      case 'attempt': {
        operator(viewer)
        const route = attemptContext(row)
        if (!Object.hasOwn(reasons, command.reason) || (command.reason === 'other' && !command.explanation.trim())) {
          throw new Error('Choose a reported reason and explain Other.')
        }
        const reference = proof(command.reference)
        if ([...cases.values()].some(item => item.attempts.some(attempt => attempt.reference === reference))) throw new Error('This attempt reference is already recorded.')
        const entry = event(viewer, 'Delivery attempt recorded', command.explanation || reasons[command.reason], proof(command.evidence))
        const at = command.at ? new Date(command.at) : now()
        if (!Number.isFinite(at.getTime()) || at > now() || at.getTime() < Date.parse(row.attempts.at(-1)?.at ?? source.dispatchedAt)) {
          throw new Error('Use a chronological attempt time on or after dispatch.')
        }
        row.attempts.push({ ...entry, ...route, at: at.toISOString(), reference, number: row.attempts.length + 1, outcome: 'failed',
          classification: command.reason, courierReference: proof(command.courierReference), communication: clean(command.communication, 'communication note'),
          next: clean(command.next, 'next action') })
        row.reported = command.reason
        row.customerInfo = undefined
        row.assessment = undefined
        row.costs = undefined
        state(row, 'failed', entry)
        return
      }
      case 'delivered': {
        operator(viewer)
        const route = attemptContext(row)
        if (!command.authorized) throw new Error('Confirm that the fictional recipient was authorized.')
        if (!whole(command.cod) || (command.cod > 0 && (!source.cod || command.cod !== source.quote.total))) {
          throw new Error('Recorded COD must equal the original COD payable amount.')
        }
        const receipt = command.cod ? proof(command.receipt) : ''
        if (receipt && receiptRefs.has(receipt)) throw new Error('This COD receipt has already been recorded.')
        const entry = event(viewer, 'Delivery confirmed', 'Authorized recipient verified', proof(command.evidence))
        const reference = `DEMO-POD-${source.shipment.replace(/^DEMO-/, '')}`
        row.attempts.push({ ...entry, ...route, reference, number: row.attempts.length + 1, outcome: 'delivered',
          recipient: clean(command.recipient, 'fictional recipient'), method: clean(command.method, 'confirmation method'), authorized: true,
          courierReference: proof(command.courierReference), communication: 'Delivery confirmation preview', next: 'Handoff recorded' })
        if (receipt) {
          receiptRefs.add(receipt)
          row.codReceipt = { amount: command.cod, reference: receipt, at: entry.at }
        }
        row.deliveryAt = entry.at
        if (row.state) state(row, 'resolution', entry)
        else row.events.push(entry)
        message(row, 'Delivery handoff was recorded.')
        return
      }
      case 'investigate':
        operator(viewer)
        requireState(row, 'failed', 'redelivery')
        state(row, 'investigation', event(viewer, 'Investigation opened', command.note))
        return
      case 'send-resolution':
        admin(viewer)
        requireState(row, 'investigation')
        if (row.returnShipment || !row.assessment) throw new Error('Record responsibility and complete any active return first.')
        state(row, 'resolution', event(viewer, 'Resolution review opened', command.note))
        return
      case 'recommend':
      case 'assess': {
        operator(viewer)
        requireState(row, 'failed', 'investigation', 'redelivery', 'requested', 'returning', 'received', 'resolution')
        if (!responsibility.includes(command.value)) throw new Error('Choose a responsibility value.')
        if (command.kind === 'assess') admin(viewer)
        const review = event(viewer, `${command.kind === 'assess' ? 'Responsibility decision' : 'Staff recommendation'} · ${command.value}`, command.note, proof(command.evidence))
        row.events.push(review)
        if (command.kind === 'assess') row.assessment = { value: command.value, event: review }
        return
      }
      case 'address': {
        owner(viewer, source)
        requireState(row, 'failed', 'investigation')
        if (!destinations.some(value => value.id === command.destination)) throw new Error('Choose a fictional address fixture.')
        row.customerInfo = { destination: command.destination, recipient: clean(command.recipient, 'fictional authorized recipient'),
          event: event(viewer, 'Address and recipient confirmed', 'Customer confirmed fictional redelivery details') }
        return
      }
      case 'redelivery': {
        operator(viewer)
        requireState(row, 'investigation')
        const provider = availableProviders(row).find(item => item.id === command.provider)
        if (row.deliveryAt || !row.customerInfo || !provider || !whole(command.cost)) throw new Error('Confirm customer address, recipient, eligible service and a valid proposed amount first.')
        row.redelivery = { provider: provider.name, tracking: proof(command.tracking), cost: command.cost, event: event(viewer, 'Redelivery proposed', command.note) }
        row.redeliveryHistory.push(row.redelivery)
        state(row, 'redelivery', row.redelivery.event)
        return
      }
      case 'approve-redelivery': {
        admin(viewer)
        requireState(row, 'redelivery')
        if (!row.redelivery || row.redelivery.approved || !availableProviders(row).some(item => item.name === row.redelivery?.provider)) {
          throw new Error('An eligible unapproved redelivery arrangement is required.')
        }
        row.redelivery.approved = event(viewer, 'Redelivery approved in preview', command.note, proof(command.evidence))
        row.events.push(row.redelivery.approved)
        message(row, 'Redelivery arrangements were reviewed. No delivery date is promised in this preview.')
        return
      }
      case 'return': {
        admin(viewer)
        requireState(row, 'failed', 'investigation', 'redelivery')
        if (row.returnShipment) throw new Error('A return manifest already exists.')
        if (row.deliveryAt && !row.defect?.reviewed) throw new Error('Review the eligible merchandise concern and its evidence before authorizing return.')
        const entries = command.manifest ?? source.lines
        if (!entries.length || new Set(entries.map(variantKey)).size !== entries.length || entries.some(line => !whole(line.quantity) || line.quantity === 0 ||
          !source.lines.some(original => variantKey(original) === variantKey(line) && original.quantity >= line.quantity))) throw new Error('Return quantities must match distinct shipped variants and stay within the original quantities.')
        const entry = event(viewer, 'Return to original fulfillment branch authorized', command.note)
        const provider = availableProviders(row).find(item => item.id === command.provider)
        if (!provider) throw new Error('Choose an eligible fictional return service.')
        row.returnShipment = { reference: `DEMO-RETURN-${source.shipment.replace(/^DEMO-/, '')}`, provider: provider.name,
          tracking: proof(command.tracking), branch: source.branch, reason: entry.reason,
          lines: entries.map(line => ({ ...line, received: 0, missing: 0, accepted: 0, rejected: 0, damaged: 0, restored: 0 })), receipts: [], inspections: [] }
        state(row, 'requested', entry)
        return
      }
      case 'return-dispatch':
      case 'return-transit': {
        operator(viewer)
        requireState(row, command.kind === 'return-dispatch' ? 'requested' : 'returning')
        const entry = event(viewer, command.kind === 'return-dispatch' ? 'Return parcel dispatched' : 'Transit update', command.note, proof(command.evidence))
        if (command.kind === 'return-dispatch') {
          row.returnShipment!.dispatch = entry.at
          state(row, 'returning', entry)
        } else row.events.push(entry)
        return
      }
      case 'receive': {
        operator(viewer)
        requireState(row, 'returning')
        const line = returnLine(row, command.line)
        const counted = command.received + command.missing
        if (!whole(command.received) || !whole(command.missing) || counted <= 0 || counted > line.quantity - line.received - line.missing) {
          throw new Error('Received and missing quantities must fit the outstanding return manifest.')
        }
        const entry = event(viewer, 'Branch receiving confirmed', command.note, proof(command.evidence))
        line.received += command.received
        line.missing += command.missing
        const returned = row.returnShipment!
        returned.receipts.push({ line: command.line, received: command.received, missing: command.missing, event: entry })
        if (returned.lines.every(item => item.received + item.missing === item.quantity)) {
          if (returned.lines.some(item => item.received)) state(row, 'received', entry)
          else state(row, 'resolution', entry)
        } else row.events.push(entry)
        return
      }
      case 'inspect': {
        operator(viewer)
        requireState(row, 'received')
        const line = returnLine(row, command.line)
        const quantities = [command.accepted, command.damaged, command.rejected]
        const count = quantities.reduce((sum, value) => sum + value, 0)
        if (!quantities.every(whole) || count <= 0 || count > line.received - inspected(line)) throw new Error('Inspect only physically received, uninspected units.')
        const entry = event(viewer, 'Returned merchandise inspected', command.note, proof(command.evidence))
        const condition = clean(command.condition, 'merchandise condition')
        line.accepted += command.accepted
        line.damaged += command.damaged
        line.rejected += command.rejected
        const returned = row.returnShipment!
        returned.inspections.push({ line: command.line, accepted: command.accepted, damaged: command.damaged, rejected: command.rejected, condition, event: entry })
        if (returned.lines.every(item => item.received === inspected(item))) state(row, 'resolution', entry)
        else row.events.push(entry)
        return
      }
      case 'restock': {
        admin(viewer)
        requireState(row, 'resolution')
        const returned = row.returnShipment
        const accepted = returned?.lines.filter(line => line.accepted > line.restored).map(line => ({
          productId: line.productId, variantId: line.variantId, quantity: line.accepted - line.restored,
        })) ?? []
        if (!returned || !accepted.length) throw new Error('There are no accepted units available to restore.')
        const entry = event(viewer, 'Inspected stock restored by Administrator', command.note, proof(command.evidence))
        if (source.integrated) {
          if (!restock) throw new Error('The stock movement adapter is unavailable.')
          restock(viewer, source, returned.reference, accepted)
        }
        for (const line of returned.lines) line.restored = line.accepted
        row.events.push(entry)
        return
      }
      case 'defect': {
        owner(viewer, source)
        if (!row.deliveryAt || row.defect || row.state === 'resolved' || !['damage', 'incorrect', 'missing'].includes(command.reason)) {
          throw new Error('Use the eligible delivered-order concern once, or open a support ticket.')
        }
        const at = now().toISOString()
        if (now().getTime() < Date.parse(row.deliveryAt) || now().getTime() >= Date.parse(row.deliveryAt) + 3 * 86_400_000) {
          throw new Error('The three-day merchandise claim window has passed. Use support for separate review.')
        }
        const entry = event(viewer, 'Merchandise concern reported', command.note, proof(command.evidence))
        row.defect = { at, reason: command.reason, evidence: command.evidence }
        row.reported = command.reason
        row.assessment = undefined
        row.costs = undefined
        state(row, 'investigation', entry)
        return
      }
      case 'review-defect': {
        admin(viewer)
        requireState(row, 'investigation')
        if (!row.defect || row.defect.reviewed || !/^DEMO-VIDEO-/.test(row.defect.evidence)) {
          throw new Error('Review the required fictional unboxing-video reference for the timely merchandise claim.')
        }
        row.defect.reviewed = event(viewer, 'Unboxing evidence and timely request attested', command.note, proof(command.evidence))
        row.events.push(row.defect.reviewed)
        return
      }
      case 'costs': {
        admin(viewer)
        requireState(row, 'investigation', 'redelivery', 'requested', 'returning', 'received', 'resolution')
        if (!row.assessment || !Object.values(command.values).every(whole)) throw new Error('Record responsibility and valid whole-centavo review values.')
        if (command.values.customer && row.assessment.value !== 'Customer') throw new Error('Potential customer responsibility requires an Administrator customer-responsibility decision.')
        row.costs = { values: { ...command.values }, event: event(viewer, 'Cost proposal reviewed · no charge', command.note, proof(command.evidence)) }
        row.costHistory.push(row.costs)
        row.events.push(row.costs.event)
        return
      }
      case 'financial-request': {
        owner(viewer, source)
        requireState(row, 'resolution')
        const collected = (row.codReceipt?.amount ?? 0) + source.electronic + source.wallet
        if (row.financial || !command.consent || !whole(command.amount) || command.amount < 1 || command.amount > collected ||
          !['refund', 'store credit'].includes(command.resolution) || row.defect && !row.defect.reviewed) {
          throw new Error('A supported disposition requires consent, eligible evidence and recorded verified funds.')
        }
        row.financial = { kind: command.resolution, amount: command.amount, consent: event(viewer, 'Requested financial review', 'Fictional customer consent recorded') }
        return
      }
      case 'approve-financial': {
        admin(viewer)
        requireState(row, 'resolution')
        if (!row.financial || row.financial.approval || source.protectedPayment || (source.wallet > 0 && source.electronic > 0)) {
          throw new Error('An unapproved consented request and cleared payment are required. Mixed tender remains with Finance for allocation review.')
        }
        row.financial.approval = event(viewer, 'Financial proposal approved for review · no posting', command.note, proof(command.evidence))
        row.events.push(row.financial.approval)
        return
      }
      case 'claim': {
        operator(viewer)
        if (!row.reported || row.claim || !whole(command.amount) || command.amount === 0) throw new Error('An incident and positive fictional claim amount are required.')
        const entry = event(viewer, 'Courier claim drafted', command.note, proof(command.evidence))
        row.claim = { reference: `DEMO-CLAIM-${source.shipment.replace(/^DEMO-/, '')}`, provider: row.attempts.at(-1)?.provider ?? source.quote.courier.name,
          incident: entry.reason, evidence: command.evidence, amount: command.amount, status: 'Draft', events: [entry] }
        return
      }
      case 'claim-transition': {
        admin(viewer)
        if (!row.claim || !claimTransitions[row.claim.status].includes(command.status)) throw new Error('The proposed courier claim transition is invalid.')
        const entry = event(viewer, `Courier claim · ${command.status}`, command.note, proof(command.evidence))
        row.claim.status = command.status
        if (command.status === 'Submitted') row.claim.submitted = entry.at
        row.claim.events.push(entry)
        return
      }
      case 'resolve': {
        admin(viewer)
        requireState(row, 'resolution')
        if (!row.assessment || row.financial && !row.financial.approval || custody(row).some(line => line.held > 0)) {
          throw new Error('Complete responsibility, accepted stock, and any requested financial review before resolving the operational case.')
        }
        state(row, 'resolved', event(viewer, 'Operational resolution recorded', command.note))
      }
    }
  }

  return {
    revision: () => revision,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    act(viewer: Viewer, id: string, command: Command) {
      const row = get(viewer, id)
      if (!/^[\w-]{6,80}$/.test(command.key)) throw new Error('A valid request key is required.')
      const key = `${id}/${viewer.role === 'customer' ? viewer.id : actor(viewer)}/${command.key}`
      const fingerprint = JSON.stringify(command)
      const previous = mutationKeys.get(key)
      if (previous) {
        if (previous !== fingerprint) throw new Error('This request key already recorded different information.')
        return
      }
      mutate(row, viewer, command)
      mutationKeys.set(key, fingerprint)
      notify()
    },
    operations(viewer: Viewer) {
      operator(viewer)
      load()
      return [...cases.values()].filter(row => read(viewer, row.source)).map(row => ({ ...structuredClone(row),
        providers: availableProviders(row), custody: custody(row) }))
    },
    tracking(viewer: Viewer) {
      if (viewer.role !== 'customer') return []
      load()
      return [...cases.values()].filter(row => read(viewer, row.source)).map(row => ({
        order: row.source.order, status: row.state ? notified[row.state] : row.deliveryAt ? 'Delivery handoff was recorded.' : 'Your order is on its way.',
        state: row.state, updates: structuredClone(row.updates), delivered: !!row.deliveryAt,
        defectSubmitted: !!row.defect, financialRequested: !!row.financial, tickets: structuredClone(row.tickets),
      }))
    },
    cashFacts(viewer: Viewer) {
      admin(viewer)
      load()
      return [...cases.values()].flatMap(row => row.codReceipt ? [{ order: row.source.order, ...row.codReceipt }] : [])
    },
    async openSupport(viewer: Viewer, id: string, topic: keyof typeof supportReasons, description: string) {
      const row = get(viewer, id)
      owner(viewer, row.source)
      if (!Object.hasOwn(supportReasons, topic)) throw new Error('Choose a supported delivery concern.')
      const existing = row.tickets.find(item => item.category === topic)
      if (existing) return existing.id
      const key = `${id}/${topic}`
      const pending = inFlightTickets.get(key)
      if (pending) return pending
      const customerId = row.source.owner === walletOwners[0].id ? 'fixture-owner-a' : 'fixture-owner-b'
      const next = submitTicket({ role: 'customer', customerId }, { category: supportReasons[topic], queue: row.source.branch,
        subject: `${topic} · ${id}`, description: clean(description, 'customer concern') }).then(result => {
        row.tickets.push({ id: result.id, category: topic })
        notify()
        return result.id
      }).finally(() => inFlightTickets.delete(key))
      inFlightTickets.set(key, next)
      return next
    },
  }
}
