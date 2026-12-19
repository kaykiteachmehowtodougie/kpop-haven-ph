import { approvalFor, currentVersion, type PurchaseOrder } from '../purchase-orders/model.ts'
import { currentCounts, lineClassification, type Receipt } from '../receiving/model.ts'
import { dayFrom, daysBetween, shipmentDay, type Shipment } from '../shipments/model.ts'
import { sum } from '../payables/money.ts'

export type Period = { from: string; through: string }
export const inPeriod = (day: string, period: Period) => Boolean(day && (!period.from || day >= period.from) && day <= period.through)
export const percent = (part: bigint, whole: bigint) => whole ? Number(part * 10_000n / whole) / 100 : undefined
export const average = (values: number[]) => values.length ? values.reduce((total, value) => total + value, 0) / values.length : undefined

export function deliveryPerformance(shipments: readonly Shipment[]) {
  const rows = shipments.map(shipment => {
    const arrivalEvent = shipment.tracking.find(event => event.status === 'Arrived in Philippines')
    const actual = dayFrom(arrivalEvent?.occurredAt)
    const dispatch = shipmentDay(shipment, 'Dispatched')
    const original = shipment.estimates[0]?.day ?? ''
    const revised = shipment.estimates.length > 1 ? shipment.estimates.at(-1)?.day ?? '' : ''
    const expected = arrivalEvent && shipment.estimates.find(estimate => estimate.at <= arrivalEvent.occurredAt && estimate.at <= arrivalEvent.at)?.day
    const delay = actual && expected && !shipment.cancelled ? daysBetween(expected, actual) : undefined
    const duration = actual && dispatch && dispatch <= actual && !shipment.cancelled ? daysBetween(dispatch, actual) : undefined
    const status = shipment.cancelled ? 'Cancelled' : !actual ? 'Arrival unconfirmed' : delay === undefined ? 'Missing comparable estimate' :
      delay > 0 ? 'Delayed' : 'On time'
    return { shipment, original, revised, actual, duration, delay, status }
  })
  const eligible = rows.filter(row => row.delay !== undefined)
  const delayed = eligible.filter(row => row.status === 'Delayed')
  const arrivals = rows.filter(row => !row.shipment.cancelled && row.actual).map(row => row.actual).sort()
  const durations = rows.flatMap(row => row.duration === undefined ? [] : [row.duration])
  const onTime = eligible.length - delayed.length
  return { rows, eligible: eligible.length, onTime, delayed: delayed.length, excluded: rows.length - eligible.length,
    rate: percent(BigInt(onTime), BigInt(eligible.length)), duration: average(durations), durationCount: durations.length,
    delay: average(delayed.map(row => row.delay!)), earliest: arrivals[0], latest: arrivals.at(-1) }
}

export type LineScope = (productId: string, variantId: string) => boolean
export const lineKey = (orderId: string, versionId: string, lineId: string) => JSON.stringify([orderId, versionId, lineId])

export function receiptLines(receipts: readonly Receipt[], match: LineScope) {
  return receipts.filter(receipt => !receipt.cancelled).flatMap(receipt => currentCounts(receipt).filter(({ allocation: line }) =>
    match(line.productId, line.variantId)).map(count => {
    const inspections = receipt.inspections.filter(row => row.lineId === count.allocation.id)
    return { receipt, count, classification: lineClassification(receipt, count),
      completed: sum(inspections.filter(row => !['Awaiting Inspection', 'Quarantined'].includes(row.outcome)), row => row.units),
      rejectedInspections: sum(inspections.filter(row => ['Rejected', 'Damaged', 'Incorrect Item', 'Missing Components'].includes(row.outcome)), row => row.units),
      missingComponents: sum(inspections.filter(row => row.outcome === 'Missing Components'), row => row.units) }
  }))
}

type ReceiptLine = ReturnType<typeof receiptLines>[number]
export function qualityPerformance(lines: readonly ReceiptLine[]) {
  const physical = sum(lines, row => row.count.physical)
  const completed = sum(lines, row => row.completed)
  const accepted = sum(lines, row => row.classification.accepted)
  const rejectedInspections = sum(lines, row => row.rejectedInspections)
  return { physical, completed, accepted, rejectedInspections, acceptance: percent(accepted, completed), rejection: percent(rejectedInspections, completed),
    damaged: sum(lines, row => row.classification.damaged), rejected: sum(lines, row => row.classification.rejected),
    incorrect: sum(lines, row => row.classification.incorrect), missingComponents: sum(lines, row => row.missingComponents),
    awaiting: sum(lines, row => row.classification.awaiting), quarantined: sum(lines, row => row.classification.quarantined),
    approved: sum(lines, row => row.classification.posted + row.classification.approved), posted: sum(lines, row => row.classification.posted),
    excluded: physical - completed }
}

export function fulfillmentPerformance(orders: readonly PurchaseOrder[], shipments: readonly Shipment[], received: readonly ReceiptLine[],
  match: LineScope, missing: ReadonlyMap<string, bigint>) {
  const dispatched = shipments.filter(item => !item.cancelled && shipmentDay(item, 'Dispatched')).flatMap(item => item.manifest)
  const rows = orders.flatMap(order => {
    const version = currentVersion(order)
    if (!['Approved', 'Closed'].includes(order.status) || !approvalFor(order, version)) return []
    const lines = version.lines.filter(row => match(row.quote.productId, row.quote.variantId)).map(row => {
      const key = lineKey(order.id, version.id, row.id)
      const relevant = received.filter(({ count }) => lineKey(count.allocation.orderId, count.allocation.versionId, count.allocation.lineId) === key)
      const shipped = sum(dispatched.filter(item => lineKey(item.orderId, item.versionId, item.lineId) === key), item => item.units)
      const physical = sum(relevant, item => item.count.physical)
      const quality = qualityPerformance(relevant)
      return { approved: row.units, shipped, physical, accepted: quality.accepted, rejected: quality.rejected,
        missing: missing.get(key) ?? 0n, outstanding: row.units - physical }
    })
    if (!lines.length) return []
    const total = (field: keyof typeof lines[number]) => sum(lines, row => row[field])
    const status = lines.every(row => row.outstanding <= 0n) ? 'Completed' : lines.some(row => row.physical > 0n) ? 'Partial' : 'Unfulfilled'
    return [{ order, status, approved: total('approved'), shipped: total('shipped'), physical: total('physical'), accepted: total('accepted'),
      rejected: total('rejected'), missing: total('missing'), outstanding: sum(lines, row => row.outstanding > 0n ? row.outstanding : 0n) }]
  })
  const approved = sum(rows, row => row.approved)
  const physical = sum(rows, row => row.physical)
  const completed = rows.filter(row => row.status === 'Completed').length
  const partial = rows.filter(row => row.status === 'Partial').length
  return { rows, total: orders.length, completed, partial, unfulfilled: rows.length - completed - partial, approved, physical,
    rate: percent(physical, approved), shipped: sum(rows, row => row.shipped), accepted: sum(rows, row => row.accepted),
    rejected: sum(rows, row => row.rejected), missing: sum(rows, row => row.missing), outstanding: sum(rows, row => row.outstanding) }
}
