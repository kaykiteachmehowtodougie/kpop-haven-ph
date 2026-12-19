import type { Branch } from '../../admin/model.ts'
import type { DeliveryQuote } from '../delivery/model.ts'
import type { Line } from '../reservations/model.ts'

export const reasons = {
  address: 'Incorrect or incomplete delivery address', unavailable: 'Customer unavailable', refusal: 'Customer refusal',
  unreachable: 'Customer unreachable', area: 'Delivery area restriction', delay: 'Courier delay', handling: 'Courier handling error',
  lost: 'Lost parcel', damage: 'Damaged parcel', incorrect: 'Incorrect merchandise', missing: 'Missing merchandise',
  weather: 'Severe weather or unavoidable circumstances', other: 'Other',
} as const
export type Reason = keyof typeof reasons
export const responsibility = ['Customer', 'Business', 'Courier', 'Unavoidable circumstances', 'Undetermined'] as const
export type Responsibility = typeof responsibility[number]
export const states = {
  failed: 'Delivery Attempt Failed', investigation: 'Under Investigation', redelivery: 'Redelivery Pending',
  requested: 'Return to Sender Requested', returning: 'Returning to Branch', received: 'Returned — Awaiting Inspection',
  resolution: 'Resolution Pending', resolved: 'Resolved',
} as const
export type State = keyof typeof states

export type Source = {
  order: string; shipment: string; owner: string; branch: Branch; lines: readonly Line[]; quote: DeliveryQuote
  tracking: string; dispatchedAt: string; deliveredAt?: string; cod: boolean; electronic: number; wallet: number
  protectedPayment: boolean; integrated?: boolean
}
export type Event = { action: string; at: string; actor: string; reason: string; evidence?: string }
export type Attempt = Event & {
  reference: string; provider: string; tracking: string; number: number; outcome: 'failed' | 'delivered'; classification?: Reason
  courierReference: string; communication: string; next: string; recipient?: string; method?: string; authorized?: boolean
}
export type ReturnLine = Line & { received: number; missing: number; accepted: number; damaged: number; rejected: number; restored: number }
export type ReturnShipment = {
  reference: string; provider: string; tracking: string; branch: Branch; reason: string; lines: ReturnLine[]; dispatch?: string
  receipts: { line: string; received: number; missing: number; event: Event }[]
  inspections: { line: string; accepted: number; damaged: number; rejected: number; condition: string; event: Event }[]
}
export type Costs = { originalCourier: number; redelivery: number; returns: number; absorbed: number; customer: number; recovery: number }
export type FinancialProposal = { kind: 'refund' | 'store credit'; amount: number; consent: Event; approval?: Event }
export const claimStates = ['Draft', 'Submitted', 'Under Review', 'Approved', 'Rejected', 'Resolved'] as const
export type ClaimState = typeof claimStates[number]
export type Claim = { reference: string; provider: string; incident: string; evidence: string; amount: number; status: ClaimState; submitted?: string; events: Event[] }
export type ExceptionCase = {
  source: Source; state?: State; attempts: Attempt[]; events: Event[]
  updates: { at: string; text: string }[]; assessment?: { value: Responsibility; event: Event }
  reported?: Reason; customerInfo?: { destination: string; recipient: string; event: Event }
  redelivery?: { provider: string; tracking: string; cost: number; event: Event; approved?: Event }
  redeliveryHistory: NonNullable<ExceptionCase['redelivery']>[]
  returnShipment?: ReturnShipment; costs?: { values: Costs; event: Event }; codReceipt?: { amount: number; reference: string; at: string }
  costHistory: NonNullable<ExceptionCase['costs']>[]
  financial?: FinancialProposal; claim?: Claim; tickets: { id: string; category: string }[]
  defect?: { at: string; reason: Reason; evidence: string; reviewed?: Event }; deliveryAt?: string
}

export const variantKey = (line: Pick<Line, 'productId' | 'variantId'>) => `${line.productId}/${line.variantId}`
export const isEvidence = (value: string) => /^DEMO-[A-Z0-9-]{3,60}$/.test(value)
export const whole = (value: number) => Number.isSafeInteger(value) && value >= 0
export const inspected = (line: ReturnLine) => line.accepted + line.damaged + line.rejected
export const notified = {
  failed: 'The delivery attempt was unsuccessful.', investigation: 'Your delivery issue is under review.',
  redelivery: 'Redelivery is being arranged.', requested: 'A return to branch is being arranged.',
  returning: 'Your parcel is returning to the branch.', received: 'The branch received the return for inspection.',
  resolution: 'A resolution is pending.', resolved: 'The delivery issue review is complete.',
} as const

export function custody(row: ExceptionCase) {
  return row.source.lines.map(item => {
    const returned = row.returnShipment?.lines.find(line => variantKey(line) === variantKey(item))
    const moving = row.returnShipment?.dispatch ? returned : undefined
    const outbound = item.quantity - (moving?.quantity ?? 0)
    const transit = moving ? moving.quantity - moving.received - moving.missing : 0
    const awaiting = moving ? moving.received - inspected(moving) : 0
    const held = moving ? moving.accepted - moving.restored : 0
    const restored = moving?.restored ?? 0
    const quarantine = moving ? moving.damaged + moving.rejected : 0
    const missing = moving?.missing ?? 0
    return { ...item, outbound, transit, awaiting, held, restored, quarantine, missing,
      difference: item.quantity - outbound - transit - awaiting - held - restored - quarantine - missing }
  })
}
