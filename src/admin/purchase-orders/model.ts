import { branches, type Branch } from '../model.ts'
import { procurementEligible, supplierName, type Supplier, type SupplierActor, type SupplierCurrency, type SupplierProduct } from '../suppliers/model.ts'
import { validDate } from '../suppliers/operations.ts'
import { effectiveQuoteStatus, type ProcurementState, type Quote } from '../suppliers/quotation.ts'

export const poStatuses = ['Draft', 'Submitted', 'Under Review', 'Approved', 'Rejected', 'Revision Required', 'Cancelled', 'Closed'] as const
export type PoStatus = typeof poStatuses[number]
export const destinations = [...branches, 'Organization-wide'] as const
export type Destination = typeof destinations[number]
export type PoActor = SupplierActor & { name: string; branch: Branch | null }
export type FxRounding = 'half-up' | 'half-even'
export const previewPoPolicy = { rounding: 'half-up' } as const
export type PoPolicy = Readonly<{ rounding: FxRounding }>

export type PoLineInput = { quoteId: string; units: string }
type PoDetails = { requestedOn: string; notes: string; internalNotes: string; supportReference: string }
export type PoInput = PoDetails & { reference: string; supplierId: string; destination: string; lines: PoLineInput[] }
export type PoLine = Readonly<{ id: string; quote: Quote; units: bigint; productDescription: string; supplierDescription: string }>
export type PoVersion = Readonly<PoDetails & {
  id: string; number: number; currency: SupplierCurrency; lines: readonly PoLine[]; policy: PoPolicy
  editor: string; editorName: string; at: string; reason: string
}>
type PoEvent = Readonly<{
  at: string; actor: string; actorName: string; action: PoAction | 'create' | 'revise'
  from?: PoStatus; to: PoStatus; version: number; versionId: string; reason: string
}>
export type PurchaseOrder = Readonly<{
  id: string; reference: string; supplier: Readonly<{ id: string; name: string; legalName: string; code: string
    address: string; contact: string; email: string; phone: string }>; destination: Destination
  orderedOn: string; createdAt: string; updatedAt: string; creator: string; creatorName: string
  status: PoStatus; versions: readonly PoVersion[]; events: readonly PoEvent[]
}>
type PoAction = 'submit' | 'review' | 'approve' | 'reject' | 'request-revision' | 'cancel' | 'close'
export type PoCommand = { type: 'create'; input: PoInput }
  | { type: 'revise'; id: string; expectedEvents: number; details: PoDetails; lines: PoLineInput[]; reason: string }
  | { type: PoAction; id: string; expectedEvents: number; reason: string }
export type PoContext = {
  actor: PoActor | undefined; suppliers: readonly Supplier[]; catalog: readonly (SupplierProduct & { description?: string })[]
  procurement: ProcurementState; today: string; at: string; key: string; policy: PoPolicy
}

export const canUsePurchaseOrders = (actor?: PoActor): actor is PoActor => Boolean(actor?.active && actor.verified &&
  (actor.role === 'admin' || ((actor.role === 'staff' || actor.role === 'manager') && actor.branch && branches.includes(actor.branch))))
export const canAccessDestination = (actor: PoActor | undefined, destination: Destination) =>
  canUsePurchaseOrders(actor) && (actor.role === 'admin' || actor.branch === destination)
export const currentVersion = (po: PurchaseOrder) => po.versions[po.versions.length - 1]
export const purchaseOrderPath = '/admin/purchase-orders'
export const isPending = (po: PurchaseOrder) => po.status === 'Submitted' || po.status === 'Under Review'
export function approvalStatus(order: PurchaseOrder) {
  if (order.status === 'Approved' || order.status === 'Closed') return 'Approved'
  if (isPending(order)) return 'Pending approval'
  if (order.status === 'Rejected' || order.status === 'Revision Required') return order.status
  return order.status === 'Cancelled' ? 'Cancelled' : 'Not submitted'
}
export const approvalFor = (po: PurchaseOrder, version: PoVersion) =>
  po.events.find(event => event.action === 'approve' && event.versionId === version.id)

export function quoteIssue(context: Pick<PoContext, 'procurement' | 'suppliers' | 'catalog' | 'today'>, quote: Quote) {
  const supplier = context.suppliers.find(item => item.id === quote.supplierId)
  if (!supplier || !procurementEligible(supplier)) return 'Supplier is no longer active.'
  const relationship = supplier.offers.find(item => item.id === quote.relationshipId)
  const variant = context.catalog.find(item => item.id === quote.productId && !item.archived)
    ?.variants.find(item => item.id === quote.variantId)
  if (!variant || relationship?.status !== 'Active' || relationship.supplierId !== supplier.id ||
    relationship.productId !== quote.productId || relationship.variantId !== quote.variantId) return 'Product, variant or supplier relationship is unavailable.'
  if (!context.procurement.quotes.some(item => item.id === quote.id)) return 'The recorded quotation version is unavailable.'
  const status = effectiveQuoteStatus(context.procurement, quote, context.today)
  return status === 'Active' ? '' : 'Quotation status is ' + status + '.'
}

export const quoteIssues = (context: Pick<PoContext, 'procurement' | 'suppliers' | 'catalog' | 'today'>, version: PoVersion) =>
  version.lines.flatMap(({ quote }) => {
    const issue = quoteIssue(context, quote)
    return issue ? [quote.reference + ' · ' + issue] : []
  })

const transitions: Record<PoAction, { from: readonly PoStatus[]; to: PoStatus; admin: boolean }> = {
  submit: { from: ['Draft'], to: 'Submitted', admin: false },
  review: { from: ['Submitted'], to: 'Under Review', admin: true },
  approve: { from: ['Submitted', 'Under Review'], to: 'Approved', admin: true },
  reject: { from: ['Submitted', 'Under Review'], to: 'Rejected', admin: true },
  'request-revision': { from: ['Submitted', 'Under Review', 'Approved'], to: 'Revision Required', admin: true },
  cancel: { from: ['Draft', 'Submitted', 'Under Review', 'Approved', 'Rejected', 'Revision Required'], to: 'Cancelled', admin: false },
  close: { from: ['Approved'], to: 'Closed', admin: true },
}

export function mayTransition(actor: PoActor, order: PurchaseOrder, action: PoAction) {
  const rule = transitions[action]
  return canAccessDestination(actor, order.destination) && rule.from.includes(order.status) &&
    (!(rule.admin || (action === 'cancel' && order.status !== 'Draft')) || actor.role === 'admin')
}
export function mayRevise(actor: PoActor, order: PurchaseOrder) {
  return canAccessDestination(actor, order.destination) && ['Draft', 'Rejected', 'Revision Required'].includes(order.status)
}

function snapshotSupplier(supplier: Supplier) {
  const active = supplier.contacts.filter(item => item.status === 'Active')
  const contact = active.find(item => item.primary) ?? active[0]
  return { id: supplier.id, name: supplierName(supplier), legalName: supplier.legalName, code: supplier.code,
    address: supplier.address, contact: contact?.name || supplier.contactPerson, email: contact?.email || supplier.email,
    phone: contact?.phone || supplier.phone }
}

const error = (message: string) => ({ error: message })

function versionFrom(context: PoContext, actor: PoActor, orderId: string, supplierId: string,
  details: PoDetails, inputs: PoLineInput[], reason: string, prior?: PoVersion) {
  const requestedOn = details.requestedOn.trim()
  if (!requestedOn || !validDate(requestedOn) || (requestedOn < context.today && requestedOn !== prior?.requestedOn)) {
    return error('Enter a requested delivery date on or after today.')
  }
  if (!inputs.length) return error('Add at least one quoted line.')

  const lines: PoLine[] = []
  const variants = new Set<string>()
  for (const input of inputs) {
    const previous = prior?.lines.find(line => line.quote.id === input.quoteId)
    const quote = previous?.quote ?? context.procurement.quotes.find(item => item.id === input.quoteId)
    if (!quote || quote.supplierId !== supplierId) return error('Select a quotation version from the purchase order supplier.')
    const issue = previous ? '' : quoteIssue(context, quote)
    if (issue) return error(quote.reference + ' · ' + issue)
    const quantity = input.units.trim()
    if (!/^\d{1,8}$/.test(quantity) || BigInt(quantity) === 0n) return error('Use positive whole quantities of at most eight digits.')
    const units = BigInt(quantity)
    if (units < BigInt(quote.minimum)) return error(quote.reference + ' · Quantity is below the quoted minimum.')
    if (quote.available && units > BigInt(quote.available)) return error(quote.reference + ' · Quantity exceeds the quoted availability.')
    if (lines[0] && quote.currency !== lines[0].quote.currency) return error('Use one quotation currency per purchase order.')
    const variantKey = JSON.stringify([quote.productId, quote.variantId])
    if (variants.has(variantKey)) return error('Each product and variant can appear only once per purchase order.')
    variants.add(variantKey)
    const productDescription = context.catalog.find(item => item.id === quote.productId)?.description ?? ''
    const supplierDescription = context.suppliers.find(item => item.id === supplierId)?.offers
      .find(item => item.id === quote.relationshipId)?.description ?? ''
    lines.push(previous ? { ...previous, units } : { id: orderId + ':' + variantKey, quote: structuredClone(quote), units,
      productDescription, supplierDescription })
  }
  const version: PoVersion = { id: context.key + '-version', number: (prior?.number ?? 0) + 1, currency: lines[0].quote.currency,
    lines, policy: { ...(prior?.policy ?? context.policy) }, requestedOn, notes: details.notes.trim(),
    internalNotes: details.internalNotes.trim(), supportReference: details.supportReference.trim(),
    editor: actor.id, editorName: actor.name, at: context.at, reason }
  return { version }
}

type PoResult = { orders: readonly PurchaseOrder[]; id: string } | { error: string }
export function applyPoCommand(orders: readonly PurchaseOrder[], command: PoCommand, context: PoContext): PoResult {
  const { actor, at, key } = context
  if (!canUsePurchaseOrders(actor)) return error('An active, authorized workspace session is required.')
  if (command.type === 'create') {
    const { input } = command
    const reference = input.reference.trim().toUpperCase()
    const destination = destinations.find(item => item === input.destination)
    if (!destination || !canAccessDestination(actor, destination)) return error('Choose an authorized procurement destination.')
    if (!/^[A-Z0-9][A-Z0-9-]{1,31}$/.test(reference) || orders.some(order => order.reference === reference || order.id === key)) {
      return error('Enter a unique PO reference using 2 to 32 letters, digits or hyphens.')
    }
    const supplier = context.suppliers.find(item => item.id === input.supplierId && procurementEligible(item))
    if (!supplier) return error('Choose an active supplier.')
    const result = versionFrom(context, actor, key, supplier.id, input, input.lines, 'Initial draft')
    if ('error' in result) return result
    const order: PurchaseOrder = { id: key, reference, supplier: snapshotSupplier(supplier), destination,
      orderedOn: context.today, createdAt: at, updatedAt: at, creator: actor.id, creatorName: actor.name,
      status: 'Draft', versions: [result.version], events: [{ at, actor: actor.id, actorName: actor.name,
        action: 'create', to: 'Draft', version: 1, versionId: result.version.id, reason: result.version.reason }] }
    return { orders: [...orders, order], id: order.id }
  }

  const order = orders.find(item => item.id === command.id)
  if (!order || !canAccessDestination(actor, order.destination)) return error('This purchase order is unavailable for your assignment.')
  if (command.expectedEvents !== order.events.length) return error('This order has changed. Review its current version before continuing.')
  const previous = currentVersion(order)
  const reason = command.reason.trim()
  let version = previous
  let status: PoStatus
  if (command.type === 'revise') {
    if (!mayRevise(actor, order)) return error('Request a revision before changing this order.')
    if (!reason) return error('Enter a revision reason.')
    const result = versionFrom(context, actor, order.id, order.supplier.id, command.details, command.lines, reason, previous)
    if ('error' in result) return result
    version = result.version
    status = 'Draft'
  } else {
    if (!mayTransition(actor, order, command.type)) return error('This action is unavailable for your role or the current status.')
    if (command.type !== 'submit' && !reason) return error('Enter a reason for this action.')
    if (command.type === 'submit' || command.type === 'approve') {
      const issues = quoteIssues(context, previous)
      if (issues.length) return error('Review the recorded quotations before proceeding. ' + issues.join(' '))
    }
    status = transitions[command.type].to
  }
  const updated: PurchaseOrder = { ...order, status, updatedAt: at, versions: version === previous ? order.versions : [...order.versions, version],
    events: [...order.events, { at, actor: actor.id, actorName: actor.name, action: command.type, from: order.status, to: status,
      version: version.number, versionId: version.id, reason }] }
  return { orders: orders.map(item => item.id === order.id ? updated : item), id: order.id }
}
