import { shipmentStatus } from '../../admin/shipments/model.ts'
import { claimed, deadline, ownReservations, scopeStatus, stageOf, statusOf, totalOf, verifiedTotal, versionOf,
  type Actor, type Campaign, type Context, type Preorders, type Reservation } from './model.ts'
import { batchView, heldUnits } from './procurement.ts'

type Source = Pick<Context, 'orders' | 'shipments' | 'receipts' | 'at'>
export function campaignSources(state: Preorders, campaign: Campaign, context: Source) {
  return state.batches.filter(item => item.campaignId === campaign.id).map(item => batchView(item, campaign, context))
}

export function summary(rows: readonly Reservation[], campaigns: readonly Campaign[], state: Preorders, context: Source) {
  const active = rows.filter(row => !row.cancelled)
  const batches = campaigns.flatMap(campaign => campaignSources(state, campaign, context))
  const manifest = [...new Map(batches.flatMap(batch => batch.movements).map(item => [item.line.id, item])).values()]
  const ready = active.filter(row => ['Ready', 'Dispatched'].includes(statusOf(row)))
  return { activeCampaigns: campaigns.filter(item => scopeStatus(item, context.at) === 'Open').length,
    cancelledCampaigns: campaigns.filter(item => item.status === 'Cancelled').length, reservations: rows.length,
    reserved: totalOf(active, row => row.units), committed: totalOf(rows, row => row.total), verified: totalOf(rows, verifiedTotal),
    outstanding: totalOf(active, row => row.total - verifiedTotal(row)), pending: rows.flatMap(row => row.evidence.filter(item => item.state === 'Pending')).length,
    coverage: totalOf(batches.filter(item => item.live), row => row.batch.units), incoming: totalOf(manifest, row => row.dispatched - row.physical),
    physical: totalOf(manifest, row => row.physical), accepted: totalOf(manifest, row => row.accepted), damaged: totalOf(manifest, row => row.damaged),
    missing: totalOf(manifest, row => row.missing), posted: totalOf(manifest, row => row.posted), claimed: totalOf(active, claimed),
    remainingPosted: totalOf(manifest.flatMap(row => row.lots), lot => lot.units - heldUnits(state, 'lotId', lot.id)),
    ready: totalOf(ready, row => row.units), completed: active.filter(row => statusOf(row) === 'Completed').length,
    outstandingReservations: active.filter(row => statusOf(row) !== 'Completed').length }
}

export type Alert = { id: string; kind: string; at: string }
export function shipmentAlerts(state: Preorders, campaign: Campaign, context: Source): Alert[] {
  const notices = campaignSources(state, campaign, context).flatMap(batch => batch.movements.flatMap(({ shipment, arrival, counts }) => {
    const tracking = shipment.tracking.flatMap(item => {
      const kind = item.status === 'Dispatched' ? 'Supplier shipment dispatched' : item.status === 'Delayed' ? 'Supplier shipment delay reported' :
        item.status === 'Arrived in Philippines' ? 'Merchandise arrived in the Philippines' : ''
      return kind ? [{ id: item.id, kind, at: item.occurredAt }] : []
    })
    if (arrival.overdue && !tracking.some(item => item.kind === 'Supplier shipment delay reported') && shipmentStatus(shipment) !== 'Cancelled') {
      tracking.push({ id: shipment.id + ':late:' + arrival.latest, kind: 'Shipment past its latest estimate', at: arrival.latest })
    }
    return [...tracking, ...counts.flatMap(({ receipt, count }) => receipt.inspections.filter(item => item.lineId === count.allocation.id &&
      item.outcome !== 'Awaiting Inspection').map(item => ({ id: item.id, kind: 'Merchandise inspection recorded', at: item.at })))]
  }))
  return [...new Map(notices.map(item => [item.id, item])).values()]
}

const visibleEvents = new Set(['Campaign opened', 'Campaign closed', 'Campaign cancelled', 'Reservation confirmed', 'Payment evidence received',
  'Payment verified', 'Payment rejected', 'Payment deadline extended', 'Ready for pickup', 'Ready for delivery', 'Customer delivery dispatched',
  'Fulfillment completed', 'Reservation cancelled', 'Cancellation decision recorded'])
export function customerAlerts(state: Preorders, actor: Actor | undefined, context: Source): Alert[] {
  const rows = ownReservations(state, actor)
  const owned = new Set(rows.map(row => row.id))
  const campaigns = state.campaigns.filter(item => rows.some(row => row.campaignId === item.id))
  const alerts = state.events.filter(item => (item.reservationId ? owned.has(item.reservationId) : campaigns.some(row => row.id === item.campaignId)) &&
    visibleEvents.has(item.kind)).map(({ id, kind, at }) => ({ id, kind, at }))
  for (const campaign of campaigns) {
    const scheduled = state.events.some(item => item.campaignId === campaign.id && item.kind === 'Campaign scheduled')
    const version = versionOf(campaign)
    if (scheduled && context.at >= version.terms.opens && !alerts.some(item => item.kind === 'Campaign opened' && state.events.some(event => event.id === item.id && event.campaignId === campaign.id))) {
      alerts.push({ id: campaign.id + ':open', kind: 'Campaign opened', at: version.terms.opens })
    }
    if (scopeStatus(campaign, context.at) === 'Closed' && campaign.status !== 'Closed') alerts.push({ id: campaign.id + ':close', kind: 'Campaign closed', at: version.terms.closes })
    alerts.push(...shipmentAlerts(state, campaign, context))
  }
  for (const row of rows.filter(item => !item.cancelled && item.terms.arrangement === 'Down payment' && stageOf(item) === 'Balance' && verifiedTotal(item) < item.total)) {
    alerts.push({ id: row.id + ':balance:' + deadline(row, 'Balance'), at: deadline(row, 'Balance'), kind: 'Remaining balance reminder · ' + row.reference })
  }
  return [...new Map(alerts.map(item => [item.id, item])).values()].sort((left, right) => right.at.localeCompare(left.at))
}
