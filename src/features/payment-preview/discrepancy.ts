export const additionalPaymentPeriodMs = 24 * 60 * 60 * 1000

export const preferenceLabels = { refund: 'Refund to the original payment method', credit: 'Store credit' } as const
export type ExcessPreference = keyof typeof preferenceLabels

type Audit = { at: string; actor: string }
export type DiscrepancyEvent = Audit & (
  | { kind: 'underpayment-notified'; outstanding: number }
  | { kind: 'overpayment-notified'; excess: number }
  | { kind: 'deadline-extended'; deadline: string; reason: string }
  | { kind: 'exception-referred'; reason: string }
  | { kind: 'resolution-requested'; preference: ExcessPreference; excess: number }
  | { kind: 'resolution-rejected'; reason: string }
  | { kind: 'resolution-approved' }
  | { kind: 'resolution-completed'; refundReference?: string }
)

export const discrepancyLabels = {
  awaiting: 'Awaiting supplementary payment',
  reviewing: 'Supplementary evidence under review',
  settled: 'Outstanding balance settled',
  expired: 'Expired partial payment requiring review',
  preference: 'Awaiting customer resolution preference',
  approval: 'Awaiting Administrator approval',
  disposition: 'Approved resolution pending completion',
  completed: 'Resolution completed',
} as const
type DiscrepancyStatus = keyof typeof discrepancyLabels
type ResolutionEvent = Extract<DiscrepancyEvent, { kind: `resolution-${string}` }>

export function paymentAmounts(expected: number, verified: number) {
  if (!Number.isSafeInteger(expected) || !Number.isSafeInteger(verified) || expected < 0 || verified < 0) {
    throw new Error('The verified total is outside the preview’s supported centavo range.')
  }
  return {
    expected, verified, applied: Math.min(verified, expected),
    outstanding: Math.max(0, expected - verified), excess: Math.max(0, verified - expected),
    classification: verified < expected ? 'underpayment' as const : verified > expected ? 'overpayment' as const : 'exact' as const,
  }
}

export function paymentSummary(expected: number, verified: number, pending: boolean, events: readonly DiscrepancyEvent[], now: Date) {
  const amounts = paymentAmounts(expected, verified)
  const newestFirst = [...events].reverse()
  const shortage = events.find(event => event.kind === 'underpayment-notified')
  const extension = newestFirst.find(event => event.kind === 'deadline-extended')
  const deadline = extension?.deadline ?? (shortage && new Date(Date.parse(shortage.at) + additionalPaymentPeriodMs).toISOString())
  const resolution = newestFirst.find((event): event is ResolutionEvent => event.kind.startsWith('resolution-'))
  const preference = newestFirst.find(event => event.kind === 'resolution-requested')?.preference
  let status: DiscrepancyStatus | undefined
  if (amounts.excess) {
    if (resolution?.kind === 'resolution-completed') status = 'completed'
    else if (resolution?.kind === 'resolution-approved') status = 'disposition'
    else if (resolution?.kind === 'resolution-requested') status = 'approval'
    else status = 'preference'
  } else if (shortage) {
    if (!amounts.outstanding) status = 'settled'
    else if (pending) status = 'reviewing'
    else status = deadline && now.getTime() >= Date.parse(deadline) ? 'expired' : 'awaiting'
  }
  return {
    ...amounts, classification: verified === 0 ? 'unverified' as const : amounts.classification,
    status, deadline, preference, verificationHold: status === 'reviewing',
    clearanceEligible: verified > 0 && !amounts.outstanding && (!amounts.excess || status === 'completed'),
    canSubmit: amounts.outstanding > 0 && (!deadline || now.getTime() < Date.parse(deadline)),
  }
}

export type PaymentSummary = ReturnType<typeof paymentSummary>
export type DiscrepancyAction =
  | { kind: 'extend'; deadline: string; reason: string }
  | { kind: 'refer'; reason: string }
  | { kind: 'request'; preference: ExcessPreference }
  | { kind: 'approve' }
  | { kind: 'reject'; reason: string }
  | { kind: 'complete'; refundReference: string; originalMethodConfirmed: boolean }
