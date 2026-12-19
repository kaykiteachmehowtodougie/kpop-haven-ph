import { branches } from '../model.ts'
import { canUsePurchaseOrders, type PoActor, type PurchaseOrder } from '../purchase-orders/model.ts'
import { supplierCountries, supplierCurrencies, supplierName, type Supplier } from '../suppliers/model.ts'
import { convertCentavos, validMoney } from '../suppliers/quote-money.ts'
import type { Rate } from '../suppliers/quotation.ts'
import { buildManifest, type AllocationInput } from './manifest.ts'
import { currentDocuments, dayFrom, documentTypes, exceptionTypes, expenseStates, expenseTypes, investigationStates, isDay,
  latestExceptions, shipmentDay, shipmentStatus, transportMethods, verificationStates, type ChangeIdentity, type CustomsFields,
  type DomesticFields, type ExceptionEntry, type Expense, type ImportDocument, type Registration, type Shipment, type ShipmentNotice,
  type Stage, type TrackingEvent } from './model.ts'
import { eventTimestamp, mayCoordinateDomestic, mayEditRegistration, mayOperate, mayReportException, transitionIssue } from './tracking.ts'

type RecordFields<T> = Omit<T, keyof ChangeIdentity>
export type ShipmentInput = { reference: string; supplierId: string; branch: string; registration: Registration; estimated: string; lines: AllocationInput[] }
type DocumentFields = Omit<RecordFields<ImportDocument>, 'documentId'> & { documentId?: string }
type ExpenseFields = Omit<RecordFields<Expense>, 'fx' | 'php' | 'recordedOn'> & { rateId: string }
type ExceptionFields = Omit<RecordFields<ExceptionEntry>, 'exceptionId' | 'status'> & { exceptionId?: string; status: ExceptionEntry['status'] }
type Update =
  | { type: 'manifest'; lines: AllocationInput[]; registration: Registration; reason: string }
  | { type: 'cancel'; reason: string }
  | { type: 'track'; status: Stage | 'Delayed'; time: string; location: string; description: string; support: string; notes: string }
  | { type: 'estimate'; day: string; reason: string }
  | { type: 'document'; fields: DocumentFields }
  | { type: 'customs'; fields: CustomsFields }
  | { type: 'expense'; fields: ExpenseFields }
  | { type: 'domestic'; fields: DomesticFields }
  | { type: 'exception'; fields: ExceptionFields }
export type ShipmentCommand = { type: 'register'; input: ShipmentInput } | (Update & { id: string; expected: number })
export type ShipmentContext = { actor?: PoActor; orders: readonly PurchaseOrder[]; suppliers: readonly Supplier[]; rates: readonly Rate[]
  responsibleIds: readonly string[]; today: string; at: string; key: string }

const error = (message: string) => ({ error: message })
const reference = (value: string) => value.trim().toUpperCase()
const validReference = (value: string) => /^[A-Z0-9][A-Z0-9-]{1,39}$/.test(value)
function clean<T extends object>(input: T): T {
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value])) as T
}

function validateRegistration(registration: Registration, context: ShipmentContext) {
  return supplierCountries.includes(registration.originCountry) && registration.originCountry !== 'PH' &&
    Boolean(registration.originLocation && registration.destinationLocation && context.responsibleIds.includes(registration.responsible)) &&
    transportMethods.includes(registration.method) && (!registration.estimatedTransit || /^\d{1,3}$/.test(registration.estimatedTransit))
}

function notice(change: ChangeIdentity, shipment: Pick<Shipment, 'id' | 'reference' | 'branch'>, subject: string): ShipmentNotice {
  return { ...change, id: shipment.id + ':' + change.id + ':notice', subject,
    message: shipment.reference + ' · ' + shipment.branch + ' · ' + subject }
}

const noticeStages: readonly Stage[] = ['Dispatched', 'Arrived in Philippines', 'Customs Processing', 'Customs Clearance Pending',
  'Customs Cleared', 'In Domestic Transit', 'Arrived at Destination Branch']

function trackingEvent(shipment: Shipment, entry: ChangeIdentity, command: Extract<Update, { type: 'track' }>,
  actor: PoActor, now: string) {
  const fields = clean(command)
  const occurredAt = eventTimestamp(fields.time)
  const issue = transitionIssue(shipment, actor, fields.status, occurredAt, now)
  if (issue) return error(issue)
  if (!fields.location || !fields.description) return error('Enter an event location and description.')
  const status = fields.status
  const last = shipment.tracking.at(-1)!.occurredAt
  const event: TrackingEvent = { ...entry, occurredAt: occurredAt < last ? last : occurredAt, previous: shipmentStatus(shipment), status, location: fields.location,
    description: fields.description, support: fields.support, notes: fields.notes }
  return { ...shipment, stage: status === 'Delayed' ? shipment.stage : status, tracking: [...shipment.tracking, event],
    delay: status === 'Delayed' ? fields.description : undefined,
    notices: status === 'Delayed' || noticeStages.includes(status)
      ? [...shipment.notices, notice(entry, shipment, status)] : shipment.notices }
}

function saveDocument(shipment: Shipment, entry: ChangeIdentity, input: DocumentFields, today: string) {
  const fields = clean(input)
  const prior = currentDocuments(shipment).find(item => item.documentId === fields.documentId)
  if (fields.documentId && !prior || !documentTypes.includes(fields.type) || !verificationStates.includes(fields.verification) ||
    !fields.reference || !fields.issuer || !isDay(fields.issueDay) || fields.issueDay > today ||
    fields.expires && (!isDay(fields.expires) || fields.expires < fields.issueDay) ||
    fields.orderId && !shipment.manifest.some(line => line.orderId === fields.orderId)) {
    return error('Enter valid document metadata and select a purchase order on this manifest, if applicable.')
  }
  if (currentDocuments(shipment).some(item => item.documentId !== fields.documentId && item.type === fields.type &&
    item.reference.toLowerCase() === fields.reference.toLowerCase())) return error('That document type and reference are already registered.')
  return { ...shipment, documents: [...shipment.documents, { ...entry, ...fields, documentId: prior?.documentId ?? entry.id }] }
}

function saveExpense(shipment: Shipment, entry: ChangeIdentity, input: ExpenseFields, context: ShipmentContext) {
  const { rateId, ...fields } = clean(input)
  if (!expenseTypes.includes(fields.category) || !expenseStates.includes(fields.type) || !verificationStates.includes(fields.verification) ||
    !supplierCurrencies.includes(fields.currency) || !validMoney(fields.amount, fields.currency) || !fields.source) {
    return error('Enter a valid currency amount, cost classification, source and verification status.')
  }
  const rate = rateId ? context.rates.find(item => item.id === rateId && item.base === fields.currency && item.effectiveOn <= context.today) : undefined
  if (rateId && !rate) return error('Select a recorded PHP-target rate for the expense currency and date.')
  const fx: Rate | undefined = rate ? structuredClone(rate) : fields.currency === 'PHP' ? { id: 'identity-php', base: 'PHP',
    target: 'PHP', rate: '1', source: 'PHP identity', evidence: 'Same-currency comparison', effectiveOn: context.today,
    recordedAt: entry.at, actor: entry.actor, status: 'Active' } : undefined
  return { ...shipment, expenses: [...shipment.expenses, { ...entry, ...fields, recordedOn: context.today, fx,
    php: fx && convertCentavos(fields.amount, fx.rate) }] }
}

function saveException(shipment: Shipment, entry: ChangeIdentity, input: ExceptionFields, context: ShipmentContext, actor: PoActor) {
  const fields = clean(input)
  const prior = latestExceptions(shipment).find(item => item.exceptionId === fields.exceptionId)
  if (!mayReportException(shipment, actor) || fields.exceptionId && (!prior || actor.role !== 'admin') ||
    !exceptionTypes.includes(fields.category) || !investigationStates.includes(fields.status) ||
    !validReference(reference(fields.reference)) || !fields.description || !fields.evidence ||
    !context.responsibleIds.includes(fields.reviewer) || !isDay(fields.reportedOn) ||
    fields.reportedOn < shipment.registeredOn || fields.reportedOn > context.today) {
    return error('Enter a valid exception reference, date, description, evidence and assigned reviewer.')
  }
  const normalized = reference(fields.reference)
  if (shipment.exceptions.some(item => item.reference === normalized && item.exceptionId !== prior?.exceptionId)) {
    return error('That exception reference already exists.')
  }
  if (!prior && fields.status !== 'Reported' || prior && (prior.status === 'Resolved' ||
    fields.status === 'Reported' && prior.status !== 'Reported' || fields.status === 'Resolved' && (!fields.resolution || !fields.reason))) {
    return error('Report new exceptions first and document the resolution and reason before closure.')
  }
  const exception: ExceptionEntry = { ...entry, ...fields, reference: prior?.reference ?? normalized,
    exceptionId: prior?.exceptionId ?? entry.id, reportedOn: prior?.reportedOn ?? fields.reportedOn }
  const changed = { ...shipment, exceptions: [...shipment.exceptions, exception] }
  return prior ? changed : { ...changed, notices: [...shipment.notices, notice(entry, shipment, 'Shipment exception reported')],
    tracking: [...shipment.tracking, { ...entry, status: 'Exception Reported' as const, occurredAt: entry.at,
      previous: shipmentStatus(shipment), location: shipment.tracking.at(-1)!.location, description: exception.description,
      support: exception.evidence, notes: exception.reference }] }
}

function updateShipment(shipments: readonly Shipment[], shipment: Shipment, command: Update, context: ShipmentContext, actor: PoActor, entry: ChangeIdentity) {
  if (!mayOperate(shipment, actor)) return error('Shipment updates are unavailable for this assignment or status.')
  if (command.type === 'track') return trackingEvent(shipment, entry, command, actor, context.at)
  if (command.type === 'domestic') {
    const fields = clean(command.fields)
    if (!mayCoordinateDomestic(shipment, actor) || !fields.provider || !fields.contact ||
      fields.estimated && (!isDay(fields.estimated) || fields.estimated < (shipmentDay(shipment, 'In Domestic Transit') || context.today))) {
      return error('Record domestic coordination after clearance with a provider, contact and valid optional arrival date.')
    }
    return { ...shipment, domestic: [...shipment.domestic, { ...entry, ...fields }] }
  }
  if (command.type === 'exception') return saveException(shipment, entry, command.fields, context, actor)
  if (actor.role !== 'admin') return error('An authorized Organization Administrator is required.')
  switch (command.type) {
    case 'manifest': {
      const registration = clean(command.registration)
      const reason = command.reason.trim()
      if (!mayEditRegistration(shipment, actor) || !reason || !validateRegistration(registration, context)) {
        return error('Provide valid registration details and a reason before dispatch.')
      }
      const manifest = buildManifest(shipments, context.orders, shipment.supplierId, shipment.branch,
        command.lines, shipment.id, registration.commercialReference)
      if ('error' in manifest) return error(manifest.error)
      return { ...shipment, registration, manifest: manifest.lines, currency: manifest.currency,
        manifestHistory: [...shipment.manifestHistory, { ...entry, lines: manifest.lines, reason }] }
    }
    case 'cancel': {
      const reason = command.reason.trim()
      if (!mayEditRegistration(shipment, actor) || !reason) return error('Cancellation requires a reason and an undispatched shipment.')
      return { ...shipment, cancelled: true, tracking: [...shipment.tracking, { ...entry, previous: shipmentStatus(shipment),
        status: 'Cancelled' as const, occurredAt: entry.at, location: shipment.registration.originLocation, description: reason, support: '', notes: '' }] }
    }
    case 'estimate': {
      const day = command.day.trim()
      const reason = command.reason.trim()
      if (shipmentDay(shipment, 'Arrived in Philippines') || !isDay(day) || day < context.today || !reason ||
        shipment.estimates.at(-1)?.day === day) return error('Choose a different expected arrival on or after today and provide a reason before arrival.')
      return { ...shipment, estimates: [...shipment.estimates, { ...entry, day, reason }] }
    }
    case 'document': return saveDocument(shipment, entry, command.fields, context.today)
    case 'customs': {
      const fields = clean(command.fields)
      if (!shipmentDay(shipment, 'Arrived in Philippines') || shipmentDay(shipment, 'Customs Cleared') || !fields.arrivalNotice ||
        !['Unconfirmed', 'Under review', 'Confirmed in preview'].includes(fields.documentation)) {
        return error('Record customs metadata after Philippine arrival and before clearance.')
      }
      const previous = shipment.customs.at(-1)
      if (previous && (Object.keys(fields) as (keyof CustomsFields)[]).every(key => fields[key] === previous[key])) {
        return error('This customs update has already been recorded.')
      }
      return { ...shipment, customs: [...shipment.customs, { ...entry, ...fields }],
        notices: [...shipment.notices, notice(entry, shipment, 'Customs processing updated')] }
    }
    case 'expense': return saveExpense(shipment, entry, command.fields, context)
  }
}

type Result = { shipments: readonly Shipment[]; id: string } | { error: string }
export function applyShipmentCommand(shipments: readonly Shipment[], command: ShipmentCommand, context: ShipmentContext): Result {
  const actor = context.actor
  if (!canUsePurchaseOrders(actor)) return error('An active, authorized workspace session is required.')
  if (shipments.some(shipment => shipment.changes.some(change => change.id === context.key))) return error('This shipment action was already recorded.')
  const entry = { id: context.key, at: context.at, actor: actor.id, actorName: actor.name }
  if (command.type === 'register') {
    const fields = command.input
    const ref = reference(fields.reference)
    const supplier = context.suppliers.find(item => item.id === fields.supplierId)
    const branch = branches.find(item => item === fields.branch)
    if (actor.role !== 'admin' || !supplier || !branch) return error('An Administrator must select an eligible supplier and destination branch.')
    if (!validReference(ref) || shipments.some(item => item.reference === ref)) return error('Use a unique shipment reference of 2 to 40 letters, digits or hyphens.')
    const registration = clean(fields.registration)
    const estimated = fields.estimated.trim()
    if (!validateRegistration(registration, context) || estimated && (!isDay(estimated) || estimated < context.today)) {
      return error('Enter a valid overseas origin, locations, responsible employee and optional future arrival estimate.')
    }
    const manifest = buildManifest(shipments, context.orders, supplier.id, branch, fields.lines, entry.id, registration.commercialReference)
    if ('error' in manifest) return error(manifest.error)
    const base = { id: entry.id, reference: ref, branch }
    const shipment: Shipment = { ...base, registeredOn: dayFrom(entry.at), supplierId: supplier.id, supplierName: supplierName(supplier),
      currency: manifest.currency, registration, manifest: manifest.lines, changes: [entry],
      manifestHistory: [{ ...entry, lines: manifest.lines, reason: 'Initial manifest' }], stage: 'Shipment Prepared', cancelled: false,
      tracking: [{ ...entry, occurredAt: entry.at, status: 'Shipment Prepared', location: registration.originLocation,
        description: 'Fictional shipment registered', support: registration.commercialReference, notes: '' }],
      estimates: estimated ? [{ ...entry, day: estimated, reason: 'Registration estimate' }] : [],
      documents: [], customs: [], expenses: [], domestic: [], exceptions: [], notices: [notice(entry, base, 'Shipment registered')] }
    return { shipments: [...shipments, shipment], id: shipment.id }
  }
  const shipment = shipments.find(item => item.id === command.id)
  if (!shipment || !mayOperate(shipment, actor)) return error('This shipment is unavailable for your assignment.')
  if (shipment.changes.length !== command.expected) return error('The shipment changed. Review its current details before continuing.')
  const result = updateShipment(shipments, shipment, command, context, actor, entry)
  if ('error' in result) return error(result.error ?? 'This shipment update is unavailable.')
  const updated: Shipment = { ...result, changes: [...shipment.changes, entry] }
  return { shipments: shipments.map(item => item.id === result.id ? updated : item), id: updated.id }
}

