import { type Branch } from '../model.ts'
import { canAccessDestination, type PoActor } from '../purchase-orders/model.ts'
import type { SupplierCurrency } from '../suppliers/model.ts'
import { procurementDay, type Rate } from '../suppliers/quotation.ts'
import { validDate } from '../suppliers/operations.ts'

export const shipmentPath = '/admin/shipments'
export const transportMethods = ['Air freight', 'Sea freight', 'Other transport', 'Unconfirmed'] as const
export const stages = ['Shipment Prepared', 'Awaiting Dispatch', 'Dispatched', 'In Transit', 'Arrived at Origin Port',
  'Departed Origin Port', 'Arrived in Philippines', 'Customs Processing', 'Customs Clearance Pending', 'Customs Cleared',
  'Awaiting Domestic Dispatch', 'In Domestic Transit', 'Arrived at Destination Branch', 'Ready for Receiving', 'Completed'] as const
export type Stage = typeof stages[number]
export type TrackingStatus = Stage | 'Delayed' | 'Exception Reported' | 'Cancelled'
export const documentTypes = ['Commercial invoice', 'Packing list', 'Purchase order copy', 'Supplier invoice reference',
  'Airway bill', 'Bill of lading', 'Certificate of origin', 'Customs declaration reference', 'Import permit reference',
  'Customs assessment reference', 'Customs clearance reference', 'Other supporting document'] as const
export const verificationStates = ['Unconfirmed', 'Under review', 'Verified in preview', 'Discrepancy'] as const
export const expenseTypes = ['International freight', 'Insurance', 'Freight handling', 'Packaging', 'Domestic transportation',
  'Customs assessment', 'Other documented expense'] as const
export const expenseStates = ['Estimated', 'Quoted', 'Assessed', 'Paid reference'] as const
export const exceptionTypes = ['Shipment delay', 'Missing tracking update', 'Lost shipment', 'Damaged shipment', 'Short shipment',
  'Incorrect shipment contents', 'Documentation discrepancy', 'Customs hold', 'Customs documentation rejection',
  'Freight cost discrepancy', 'Incorrect destination', 'Domestic delivery failure'] as const
export const investigationStates = ['Reported', 'Investigating', 'Resolved'] as const
export type Registration = Readonly<{
  supplierReference: string; originCountry: string; originLocation: string; destinationLocation: string
  method: typeof transportMethods[number]; provider: string; tracking: string; billOfLading: string; airwayBill: string
  container: string; estimatedTransit: string; commercialReference: string; notes: string; responsible: string
}>
export type Allocation = Readonly<{
  id: string; orderId: string; versionId: string; orderReference: string; lineId: string; quoteId: string; quoteReference: string
  productId: string; variantId: string; product: string; variant: string; supplierCode: string; description: string
  ordered: bigint; units: bigint; packageReference: string
}>
export type ChangeIdentity = Readonly<{ id: string; at: string; actor: string; actorName: string }>
export type TrackingEvent = ChangeIdentity & Readonly<{
  occurredAt: string; previous?: TrackingStatus; status: TrackingStatus; location: string; description: string
  support: string; notes: string
}>
export type ArrivalEstimate = ChangeIdentity & Readonly<{ day: string; reason: string }>
export type ImportDocument = ChangeIdentity & Readonly<{
  documentId: string; type: typeof documentTypes[number]; reference: string; issuer: string; issueDay: string; expires: string
  verification: typeof verificationStates[number]; notes: string; orderId: string
}>
export type CustomsFields = {
  arrivalNotice: string; documentation: 'Unconfirmed' | 'Under review' | 'Confirmed in preview'; assessmentStatus: string
  additionalInformation: string; assessmentReference: string; paymentReference: string; clearanceReference: string
  releaseReference: string; requirements: string
}
export type CustomsEntry = ChangeIdentity & Readonly<CustomsFields>
export type Expense = ChangeIdentity & Readonly<{
  category: typeof expenseTypes[number]; type: typeof expenseStates[number]; currency: SupplierCurrency; amount: string
  source: string; recordedOn: string; verification: typeof verificationStates[number]; fx?: Rate; php?: bigint
}>
export type DomesticFields = { provider: string; tracking: string; estimated: string; contact: string; notes: string }
export type DomesticPlan = ChangeIdentity & Readonly<DomesticFields>
export type ExceptionEntry = ChangeIdentity & Readonly<{
  exceptionId: string; reference: string; category: typeof exceptionTypes[number]; reportedOn: string; description: string
  evidence: string; reviewer: string; status: typeof investigationStates[number]; resolution: string; reason: string
}>
export type ShipmentNotice = ChangeIdentity & Readonly<{ subject: string; message: string }>
export type Shipment = Readonly<{
  id: string; reference: string; supplierId: string; supplierName: string; currency: SupplierCurrency; branch: Branch
  registeredOn: string; registration: Registration; manifest: readonly Allocation[]
  changes: readonly ChangeIdentity[]; manifestHistory: readonly (ChangeIdentity & { lines: readonly Allocation[]; reason: string })[]
  stage: Stage; cancelled: boolean; tracking: readonly TrackingEvent[]; estimates: readonly ArrivalEstimate[]; delay?: string
  documents: readonly ImportDocument[]; customs: readonly CustomsEntry[]; expenses: readonly Expense[]
  domestic: readonly DomesticPlan[]; exceptions: readonly ExceptionEntry[]; notices: readonly ShipmentNotice[]
}>

export const latestExceptions = (shipment: Shipment) =>
  [...new Map(shipment.exceptions.map(entry => [entry.exceptionId, entry])).values()]
export const currentDocuments = (shipment: Shipment) =>
  [...new Map(shipment.documents.map(entry => [entry.documentId, entry])).values()]
export const hasOpenException = (shipment: Shipment) => latestExceptions(shipment).some(item => item.status !== 'Resolved')
export const shipmentStatus = (shipment: Shipment): TrackingStatus => shipment.cancelled ? 'Cancelled' :
  hasOpenException(shipment) ? 'Exception Reported' : shipment.delay ? 'Delayed' : shipment.stage
export const atStage = (shipment: Shipment, stage: Stage) => shipment.tracking.find(event => event.status === stage)?.occurredAt
export const visibleShipments = (shipments: readonly Shipment[], actor?: PoActor) =>
  shipments.filter(shipment => canAccessDestination(actor, shipment.branch))
export const dayFrom = (at?: string) => at ? procurementDay(new Date(at)) : ''
export const isDay = (day: string) => Boolean(day && validDate(day))
export const daysBetween = (start: string, end: string) => start && end
  ? Math.max(0, (Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 86_400_000) : 0
export const shipmentDay = (shipment: Shipment, stage: Stage) => dayFrom(atStage(shipment, stage))
export function arrivalMetrics(shipment: Shipment, today: string) {
  const original = shipment.estimates.find(item => item.id === shipment.changes[0].id)?.day ?? ''
  const latest = shipment.estimates.at(-1)?.day ?? ''
  const arrived = shipmentDay(shipment, 'Arrived in Philippines')
  const dispatched = shipmentDay(shipment, 'Dispatched')
  const transitDays = daysBetween(dispatched, arrived || today)
  const overdue = Boolean(!shipment.cancelled && !arrived && latest && today > latest)
  const baselineDelay = daysBetween(original || shipment.estimates[0]?.day || '', arrived || today)
  const delayDays = shipment.cancelled ? 0 : overdue || arrived || shipment.delay ? baselineDelay : 0
  return { original, latest, arrived, dispatched, transitDays, overdue, delayDays }
}
export const postDispatch = (shipment: Shipment) => Boolean(atStage(shipment, 'Dispatched'))
