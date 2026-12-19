import type { PoActor } from '../purchase-orders/model.ts'
import { canAccessDestination } from '../purchase-orders/model.ts'
import { isDay, shipmentDay, postDispatch, shipmentStatus, type Shipment, type Stage } from './model.ts'

const nextStages: Record<Stage, readonly Stage[]> = {
  'Shipment Prepared': ['Awaiting Dispatch', 'Dispatched'],
  'Awaiting Dispatch': ['Dispatched'],
  Dispatched: ['In Transit', 'Arrived at Origin Port', 'Departed Origin Port', 'Arrived in Philippines'],
  'In Transit': ['Arrived at Origin Port', 'Departed Origin Port', 'Arrived in Philippines'],
  'Arrived at Origin Port': ['Departed Origin Port', 'In Transit', 'Arrived in Philippines'],
  'Departed Origin Port': ['In Transit', 'Arrived in Philippines'],
  'Arrived in Philippines': ['Customs Processing'],
  'Customs Processing': ['Customs Clearance Pending', 'Customs Cleared'],
  'Customs Clearance Pending': ['Customs Processing', 'Customs Cleared'],
  'Customs Cleared': ['Awaiting Domestic Dispatch', 'In Domestic Transit'],
  'Awaiting Domestic Dispatch': ['In Domestic Transit'],
  'In Domestic Transit': ['Arrived at Destination Branch'],
  'Arrived at Destination Branch': ['Ready for Receiving'],
  'Ready for Receiving': ['Completed'],
  Completed: [],
}

export const mayOperate = (shipment: Shipment, actor: PoActor) => canAccessDestination(actor, shipment.branch) && !shipment.cancelled
export const mayCoordinateDomestic = (shipment: Shipment, actor: PoActor) => mayOperate(shipment, actor) &&
  Boolean(shipmentDay(shipment, 'Customs Cleared')) && !shipmentDay(shipment, 'Arrived at Destination Branch')
export const mayReportException = (shipment: Shipment, actor: PoActor) => mayOperate(shipment, actor) &&
  (actor.role === 'admin' || Boolean(shipmentDay(shipment, 'In Domestic Transit')))
export const mayEditRegistration = (shipment: Shipment, actor: PoActor) =>
  mayOperate(shipment, actor) && actor.role === 'admin' && !postDispatch(shipment)

export function allowedTracking(shipment: Shipment, actor: PoActor): readonly Stage[] {
  if (!mayOperate(shipment, actor)) return []
  const next = nextStages[shipment.stage]
  if (actor.role !== 'admin') return next.filter(stage => stage === 'Arrived at Destination Branch' || stage === 'Ready for Receiving')
  return next.filter(stage => {
    // Some legs record port activity and an in-transit event in either order, once each.
    return !['In Transit', 'Arrived at Origin Port', 'Departed Origin Port'].includes(stage) ||
      !shipment.tracking.some(event => event.status === stage) &&
      !(stage === 'Arrived at Origin Port' && shipmentDay(shipment, 'Departed Origin Port'))
  })
}

export function eventTimestamp(value: string) {
  const [day, time] = value.split('T')
  if (!isDay(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time ?? '') || value !== day + 'T' + time) return ''
  return new Date(value + ':00+08:00').toISOString()
}

export function transitionIssue(shipment: Shipment, actor: PoActor, status: Stage | 'Delayed', occurredAt: string, now: string) {
  if (!occurredAt || occurredAt > now || occurredAt.slice(0, 16) < shipment.tracking.at(-1)!.occurredAt.slice(0, 16)) {
    return 'Enter a Manila event time between the last tracking event and now.'
  }
  if (status === 'Delayed') {
    return actor.role !== 'admin' || !mayOperate(shipment, actor) || shipmentDay(shipment, 'Arrived at Destination Branch') ||
      shipmentStatus(shipment) === 'Delayed' || shipment.delay
      ? 'This shipment cannot be flagged delayed at this stage.' : ''
  }
  if (!allowedTracking(shipment, actor).includes(status)) return 'This tracking status is unavailable for this stage or assignment.'
  const customs = shipment.customs.at(-1)
  if (status === 'Customs Processing' && !customs?.arrivalNotice) return 'Record the fictional customs arrival notification first.'
  if (status === 'Customs Cleared' && (!customs?.clearanceReference || !customs.releaseReference || customs.documentation !== 'Confirmed in preview')) {
    return 'Confirm the preview documentation and enter clearance and release references.'
  }
  if (status === 'In Domestic Transit' && !shipment.domestic.length) return 'Record a domestic delivery plan first.'
  return ''
}
