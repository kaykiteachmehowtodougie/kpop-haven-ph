import { normalizeBenefits, validCampaignDates } from './benefits.ts'
import { branches } from '../../admin/model.ts'
import { minorAmount } from '../../admin/payables/money.ts'
import { isDay } from '../../admin/shipments/model.ts'
import { electronicMethods, referenceKey } from '../payment-preview/model.ts'
import {
  administrator, campaignReservations, claimed, deadline, eligibleProduct, exceptionReasons, operator, owns, scopeStatus, stageOf, statusOf, totalOf,
  validCustomer, verifiedTotal, versionOf, type Campaign, type CampaignStatus, type Context, type Event, type FulfillmentMode, type Preorders,
  type Reservation, type Review, type Terms,
} from './model.ts'
import { batchView, eligibleLines, lotsFor } from './procurement.ts'

export type CampaignInput = Omit<Terms, 'price' | 'cap' | 'perCustomer' | 'down'> & {
  reference: string; name: string; description: string; notes: string; productId: string; variantId: string;
  price: string; cap: string; perCustomer: string; down: string
}
export type Command =
  | { type: 'campaign'; input: CampaignInput; id?: string; reason: string }
  | { type: 'publish'; id: string; status: Exclude<CampaignStatus, 'Draft'>; reason: string }
  | { type: 'reserve'; id: string; versionId: string; units: string; branch: Reservation['branch']; mode: FulfillmentMode; recipient: string; arrangementRef: string }
  | { type: 'proof'; id: string; method: string; reference: string; amount: string; document: string }
  | { type: 'verify'; id: string; evidenceId: string; approve: boolean; reason: string }
  | { type: 'extend'; id: string; until: string; reason: string }
  | { type: 'batch'; id: string; orderId: string; versionId: string; lineId: string; units: string }
  | { type: 'claim'; id: string; lotId: string; batchId: string; units: string }
  | { type: 'fulfill'; id: string; status: 'Ready' | 'Dispatched' | 'Completed'; reference: string; verifiedRecipient: boolean }
  | { type: 'review'; id: string; category: Review['category']; detail: string }
  | { type: 'resolve'; id: string; reviewId: string; outcome: NonNullable<Review['outcome']>; reason: string }
type Result = { state: Preorders; id: string } | { error: string }
const failure = (error: string): Result => ({ error })
const whole = (value: string) => /^\d{1,8}$/.test(value.trim()) ? BigInt(value.trim()) : 0n
const clean = (value: string) => value.trim()
const reference = (value: string) => clean(value).toUpperCase()
const validReference = (value: string) => /^[A-Z0-9][A-Z0-9-]{1,39}$/.test(value)
const validTime = (value: string) => Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
const hasText = (value: string) => Boolean(clean(value) && value.length <= 1000)

function event(context: Context, campaignId: string, kind: string, reservationId?: string): Event {
  return { id: context.key, at: context.at, actor: context.actor!.id, actorName: context.actor!.name, campaignId, reservationId, kind }
}

function addEvent(state: Preorders, entry: Event, id: string): Result {
  return { state: { ...state, events: [...state.events, entry] }, id }
}

function saveCampaign(state: Preorders, command: Extract<Command, { type: 'campaign' }>, context: Context): Result {
  const input = command.input
  const previous = state.campaigns.find(item => item.id === command.id)
  const product = eligibleProduct(context.catalog, input.productId, input.variantId)
  const code = reference(input.reference)
  const price = minorAmount(clean(input.price), 'PHP')
  const cap = whole(input.cap)
  const perCustomer = whole(input.perCustomer)
  const down = input.arrangement === 'Down payment' ? minorAmount(clean(input.down), 'PHP') : 0n
  const active = previous ? campaignReservations(state, previous.id) : []
  if (command.id && (!previous || ['Closed', 'Cancelled'].includes(scopeStatus(previous, context.at))) || !product || !validReference(code) ||
    !hasText(input.name) || !hasText(input.description) || !hasText(command.reason) || !price || !cap || cap < totalOf(active, row => row.units) ||
    (input.perCustomer.trim() && (!perCustomer || perCustomer > cap || active.some(row => totalOf(active.filter(item => item.owner === row.owner), item => item.units) > perCustomer))) ||
    state.campaigns.some(item => item.reference === code && item.id !== previous?.id) ||
    previous && (previous.reference !== code || previous.productId !== input.productId || previous.variantId !== input.variantId)) {
    return failure('Enter a unique campaign, eligible variant, positive price and capacity, and a revision reason. Closed campaigns and source variants are fixed.')
  }
  const branchScope = [...new Set(input.branches)]
  const modes = [...new Set(input.modes)]
  const partial = input.arrangement === 'Down payment'
  if (!['Full payment', 'Down payment'].includes(input.arrangement) || !validTime(input.opens) || !validTime(input.closes) || input.opens >= input.closes ||
    input.closes <= context.at || !validTime(input.initialDeadline) || input.initialDeadline < input.closes || !isDay(input.fulfillFrom) ||
    !isDay(input.fulfillThrough) || input.fulfillFrom > input.fulfillThrough || (input.supplierDay && !isDay(input.supplierDay)) ||
    !hasText(input.policy) || !branchScope.length || !branchScope.every(branch => branches.includes(branch)) ||
    !modes.length || !modes.every(value => value === 'Pickup' || value === 'Delivery') ||
    partial && (!down || down >= price || !validTime(input.balanceDeadline) || input.balanceDeadline <= input.initialDeadline)) {
    return failure('Provide Manila campaign and payment dates, an explicit policy reference, fulfillment arrangements and a valid configured down payment if applicable.')
  }
  const dates = input.dates ? { ...input.dates } : undefined
  const benefits = normalizeBenefits(input.benefits ?? [], input.opens, input.closes, cap)
  if (!validCampaignDates(dates) || !benefits) return failure('Review the official release and estimate dates, benefit window, status and documented quantity.')
  const terms: Terms = { dates, benefits, price, cap, perCustomer: perCustomer || undefined, opens: input.opens, closes: input.closes, supplierDay: input.supplierDay,
    fulfillFrom: input.fulfillFrom, fulfillThrough: input.fulfillThrough, arrangement: input.arrangement, down: down ?? 0n,
    initialDeadline: input.initialDeadline, balanceDeadline: partial ? input.balanceDeadline : '', policy: clean(input.policy),
    supplementary: input.supplementary, branches: branchScope, modes }
  const id = previous?.id ?? context.key
  const entry = event(context, id, previous ? 'Campaign terms revised' : 'Campaign created')
  const version = { ...entry, terms, name: clean(input.name), description: clean(input.description), notes: clean(input.notes), reason: clean(command.reason) }
  const campaign: Campaign = { id, reference: code, productId: product.product.id, variantId: product.variant.id, product: product.product.name,
    variant: product.variant.label, artist: product.product.artist, image: product.variant.image || product.product.image || '',
    status: previous?.status ?? 'Draft', versions: [...(previous?.versions ?? []), version] }
  const campaigns = previous ? state.campaigns.map(item => item.id === id ? campaign : item) : [...state.campaigns, campaign]
  return addEvent({ ...state, campaigns }, entry, id)
}

function updateCampaign(state: Preorders, campaign: Campaign, command: Extract<Command, { type: 'publish' }>, context: Context): Result {
  const status = scopeStatus(campaign, context.at)
  const terms = versionOf(campaign).terms
  const allowed = command.status === 'Cancelled' ? campaign.status !== 'Cancelled' : command.status === 'Closed' ?
    campaign.status === 'Scheduled' || campaign.status === 'Open' : command.status === 'Scheduled' ? status === 'Draft' && context.at < terms.opens :
      command.status === 'Open' && (campaign.status === 'Draft' || campaign.status === 'Scheduled') && context.at >= terms.opens && context.at < terms.closes
  if (!allowed || !hasText(command.reason) || (command.status === 'Scheduled' || command.status === 'Open') &&
    !eligibleProduct(context.catalog, campaign.productId, campaign.variantId)) {
    return failure('This campaign cannot enter that state. Check eligibility, the time window and the required reason.')
  }
  const entry = event(context, campaign.id, 'Campaign ' + command.status.toLowerCase())
  const updated = { ...campaign, status: command.status }
  const version = versionOf(campaign)
  // Status changes have their own event and reason, while accepted terms retain the same version ID.
  const campaigns = state.campaigns.map(item => item.id === campaign.id ? updated : item)
  return addEvent({ ...state, campaigns }, { ...entry, reason: clean(command.reason), versionId: version.id }, campaign.id)
}

function reserve(state: Preorders, campaign: Campaign, command: Extract<Command, { type: 'reserve' }>, context: Context): Result {
  if (!validCustomer(context.actor) || scopeStatus(campaign, context.at) !== 'Open' || !eligibleProduct(context.catalog, campaign.productId, campaign.variantId)) {
    return failure('A verified fictional customer and an open, eligible campaign are required.')
  }
  const version = versionOf(campaign)
  const { terms } = version
  const units = whole(command.units)
  const existing = campaignReservations(state, campaign.id)
  const owner = context.actor.id
  if (!units || command.versionId !== version.id || !terms.branches.includes(command.branch) || !terms.modes.includes(command.mode) ||
    !hasText(command.recipient) || !hasText(command.arrangementRef) || totalOf(existing, row => row.units) + units > terms.cap ||
    terms.perCustomer && totalOf(existing.filter(row => row.owner === owner), row => row.units) + units > terms.perCustomer) {
    return failure('Check the current campaign terms, branch, recipient reference and available reservation quantity.')
  }
  const id = context.key
  const total = terms.price * units
  const row: Reservation = { id, at: context.at, reference: 'PRE-' + id, owner, campaignId: campaign.id, versionId: version.id, terms: structuredClone(terms),
    units, total, initial: terms.arrangement === 'Down payment' ? terms.down * units : total, branch: command.branch, mode: command.mode,
    recipient: clean(command.recipient), arrangementRef: clean(command.arrangementRef), evidence: [], claims: [], extensions: [], reviews: [], progress: [], cancelled: false }
  return addEvent({ ...state, reservations: [...state.reservations, row] }, event(context, campaign.id, 'Reservation confirmed', id), id)
}

function addBatch(state: Preorders, campaign: Campaign, command: Extract<Command, { type: 'batch' }>, context: Context): Result {
  const entry = eligibleLines(campaign, context.orders).find(({ order, version, line }) => order.id === command.orderId &&
    version.id === command.versionId && line.id === command.lineId)
  const units = whole(command.units)
  const matches = state.batches.filter(item => item.orderId === command.orderId && item.versionId === command.versionId && item.lineId === command.lineId)
  if (!entry || campaign.status === 'Cancelled' || !units || matches.some(item => item.campaignId === campaign.id) ||
    !versionOf(campaign).terms.branches.includes(entry.branch) || totalOf(matches, row => row.units) + units > entry.line.units) {
    return failure('Choose an exact approved PO line at an eligible branch and stay within its unlinked capacity.')
  }
  const change = event(context, campaign.id, 'Procurement batch linked')
  const batch = { ...change, orderId: entry.order.id, versionId: entry.version.id, lineId: entry.line.id, supplier: entry.order.supplier.name,
    quote: entry.line.quote.reference, order: entry.order.reference, branch: entry.branch, units }
  return addEvent({ ...state, batches: [...state.batches, batch] }, change, context.key)
}

function reservationCommand(state: Preorders, row: Reservation, campaign: Campaign, command: Exclude<Command, { type: 'campaign' | 'publish' | 'reserve' | 'batch' }>,
  context: Context): Result {
  const actor = context.actor
  const admin = administrator(actor)
  if (row.cancelled || statusOf(row) === 'Completed') return failure('This pre-order is finalized.')
  const paid = verifiedTotal(row)
  const stage = stageOf(row)
  const due = (stage === 'Initial' ? row.initial : row.total) - paid
  const awaiting = row.evidence.filter(item => item.state === 'Pending')
  const phase = statusOf(row)
  const change = (kind: string) => event(context, row.campaignId, kind, row.id)
  const commit = (kind: string, fields: Partial<Reservation>, reason?: string) => addEvent({ ...state, reservations: state.reservations.map(item =>
    item.id === row.id ? { ...item, ...fields } : item) }, { ...change(kind), reason }, row.id)
  if (command.type === 'proof') {
    const amount = minorAmount(clean(command.amount), 'PHP')
    const method = electronicMethods.find(item => item === command.method)
    const ref = clean(command.reference)
    if (!owns(actor, row) || campaign.status === 'Cancelled' || phase !== 'Reserved' || context.at >= deadline(row, stage) || !method || !amount ||
      amount > due || !row.terms.supplementary && amount !== due || awaiting.length || !/^[A-Z0-9]{4,48}$/.test(referenceKey(method, ref).split('/')[1] ?? '') ||
      !hasText(command.document) || ref.length > 64 || state.reservations.some(item => item.evidence.some(proof => proof.state !== 'Rejected' &&
        proof.method === method && referenceKey(method, proof.reference) === referenceKey(method, ref)))) {
      return failure('Submit one eligible fictional payment reference before the deadline, within the required installment. Pending and duplicate evidence is excluded.')
    }
    return commit('Payment evidence received', { evidence: [...row.evidence, { ...change('Payment evidence received'), method, reference: ref,
      amount, document: clean(command.document), state: 'Pending' }] })
  }
  if (command.type === 'verify') {
    const proof = awaiting.find(item => item.id === command.evidenceId)
    if (!admin || !proof || !hasText(command.reason) || command.approve && proof.amount > due) {
      return failure('Administrator review requires eligible pending evidence and a reason.')
    }
    const kind = command.approve ? 'Payment verified' : 'Payment rejected'
    return commit(kind, { evidence: row.evidence.map(item => item.id === proof.id ? { ...item, state: command.approve ? 'Verified' : 'Rejected',
      decision: { ...change(kind), reason: clean(command.reason) } } : item) }, clean(command.reason))
  }
  if (command.type === 'extend') {
    if (!admin || campaign.status === 'Cancelled' || paid >= row.total || !validTime(command.until) || command.until <= deadline(row, stage) ||
      command.until <= context.at || !hasText(command.reason) || stage === 'Initial' && row.terms.arrangement === 'Down payment' && command.until >= deadline(row, 'Balance')) {
      return failure('An Administrator must record a valid later deadline and exception reason within the accepted installment schedule.')
    }
    return commit('Payment deadline extended', { extensions: [...row.extensions, { ...change('Payment deadline extended'), until: command.until, stage, reason: clean(command.reason) }] }, clean(command.reason))
  }
  if (command.type === 'claim') {
    const lot = lotsFor(state, campaign, context, row.branch).find(item => item.batch.id === command.batchId && item.id === command.lotId)
    const units = whole(command.units)
    if (!operator(actor, row.branch) || campaign.status === 'Cancelled' || phase !== 'Reserved' || paid !== row.total || !lot ||
      !units || units > lot.available || units + claimed(row) > row.units) {
      return failure('This allocation needs paid demand, an assigned branch and unused, posted accepted quantities.')
    }
    return commit('Accepted stock reserved for fulfillment', { claims: [...row.claims, { ...change('Accepted stock reserved for fulfillment'),
      linkId: lot.batch.id, lotId: lot.id, shipment: lot.shipment, receipt: lot.receipt, movement: lot.movement, units }] })
  }
  if (command.type === 'fulfill') {
    const available = state.batches.filter(item => item.campaignId === campaign.id && item.branch === row.branch)
    const currentLots = available.flatMap(batch => batchViewForClaims(state, campaign, context, batch.id))
    const evidenceValid = row.claims.every(claim => currentLots.some(item => item.id === claim.lotId && item.linkId === claim.linkId && item.movement === claim.movement))
    const allowed = command.status === 'Ready' ? phase === 'Reserved' : command.status === 'Dispatched' ? row.mode === 'Delivery' && phase === 'Ready' :
      command.status === 'Completed' && command.verifiedRecipient && (row.mode === 'Pickup' ? phase === 'Ready' : phase === 'Dispatched')
    const ref = reference(command.reference)
    if (!operator(actor, row.branch) || campaign.status === 'Cancelled' && phase !== 'Dispatched' || !allowed || paid !== row.total || claimed(row) !== row.units ||
      !evidenceValid || !validReference(ref) || state.reservations.some(item => item.progress.some(step => step.reference === ref))) {
      return failure('Fulfillment requires a unique reference, eligible accepted allocation and verified payment. Completion also needs recipient confirmation.')
    }
    const kind = command.status === 'Ready' ? 'Ready for ' + row.mode.toLowerCase() : command.status === 'Dispatched' ? 'Customer delivery dispatched' : 'Fulfillment completed'
    return commit(kind, { progress: [...row.progress, { ...change(kind), status: command.status, reference: ref }] })
  }
  if (command.type === 'review') {
    if (!(admin || owns(actor, row)) || phase === 'Dispatched' || !exceptionReasons.includes(command.category) || !hasText(command.detail) || row.reviews.some(item => !item.outcome)) {
      return failure('Request review of an eligible exception before dispatch. Only one request can be open.')
    }
    return commit('Cancellation exception requested', { reviews: [...row.reviews, { ...change('Cancellation exception requested'), category: command.category, detail: clean(command.detail) }] })
  }
  const review = row.reviews.find(item => item.id === command.reviewId && !item.outcome)
  const cancelled = command.outcome === 'Cancelled without disbursement'
  if (!admin || !review || phase === 'Dispatched' || !hasText(command.reason) ||
    !['Declined', 'Cancelled without disbursement', 'Referred to Finance'].includes(command.outcome) || cancelled && (paid > 0n || awaiting.length > 0)) {
    return failure('Record an Administrator decision. Verified or pending money requires Finance review before any cancellation with financial consequences.')
  }
  return commit(cancelled ? 'Reservation cancelled' : 'Cancellation decision recorded', { cancelled,
    reviews: row.reviews.map(item => item.id === review.id ? { ...item, outcome: command.outcome, decision: { ...change('Cancellation decision recorded'), reason: clean(command.reason) } } : item) }, clean(command.reason))
}

function batchViewForClaims(state: Preorders, campaign: Campaign, context: Context, id: string) {
  const batch = state.batches.find(item => item.id === id)!
  return batchView(batch, campaign, context).lots.map(lot => ({ ...lot, linkId: id }))
}

export function applyPreorder(state: Preorders, command: Command, context: Context): Result {
  if (context.expected !== state.events.length || state.events.some(item => item.id === context.key)) return failure('This action was already recorded or the workspace changed. Review the current records.')
  if (command.type === 'campaign' || command.type === 'publish' || command.type === 'batch') {
    if (!administrator(context.actor)) return failure('Verified Administrator access is required.')
    if (command.type === 'campaign') return saveCampaign(state, command, context)
    const campaign = state.campaigns.find(item => item.id === command.id)
    if (!campaign) return failure('Campaign unavailable.')
    return command.type === 'publish' ? updateCampaign(state, campaign, command, context) : addBatch(state, campaign, command, context)
  }
  if (command.type === 'reserve') {
    const campaign = state.campaigns.find(item => item.id === command.id)
    return campaign ? reserve(state, campaign, command, context) : failure('Campaign unavailable.')
  }
  const row = state.reservations.find(item => item.id === command.id)
  const campaign = row && state.campaigns.find(item => item.id === row.campaignId)
  return row && campaign ? reservationCommand(state, row, campaign, command, context) : failure('Pre-order unavailable.')
}
