import { branches, type Branch } from '../../admin/model.ts'
import { approvalFor, currentVersion } from '../../admin/purchase-orders/model.ts'
import { currentCounts, latestCases, lineClassification, receivingBalance } from '../../admin/receiving/model.ts'
import { arrivalMetrics, postDispatch, shipmentStatus } from '../../admin/shipments/model.ts'
import { procurementDay } from '../../admin/suppliers/quotation.ts'
import { statusOf, totalOf, type Batch, type Campaign, type Context, type Preorders } from './model.ts'

type Source = Pick<Context, 'orders' | 'shipments' | 'receipts' | 'at'>
const lesser = (a: bigint, b: bigint) => a < b ? a : b
export function eligibleLines(campaign: Campaign, orders: Context['orders']) {
  return orders.flatMap(order => {
    const version = currentVersion(order)
    if (!['Approved', 'Closed'].includes(order.status) || !approvalFor(order, version) || !branches.some(branch => branch === order.destination)) return []
    return version.lines.filter(line => line.quote.productId === campaign.productId && line.quote.variantId === campaign.variantId)
      .map(line => ({ order, version, line, branch: order.destination as Branch }))
  })
}

export function batchView(batch: Batch, campaign: Campaign, source: Source) {
  const approved = eligibleLines(campaign, source.orders).find(({ order, version, line, branch }) => order.id === batch.orderId &&
    version.id === batch.versionId && line.id === batch.lineId && branch === batch.branch && line.quote.reference === batch.quote)
  const today = procurementDay(new Date(source.at))
  const movements = approved ? source.shipments.filter(shipment => !shipment.cancelled && shipment.branch === batch.branch && shipment.supplierId === approved.order.supplier.id)
    .flatMap(shipment => shipment.manifest.filter(line => line.orderId === batch.orderId && line.versionId === batch.versionId && line.lineId === batch.lineId &&
      line.quoteId === approved.line.quote.id && line.productId === campaign.productId && line.variantId === campaign.variantId).map(line => {
      const receipts = source.receipts.filter(item => item.shipmentId === shipment.id && !item.cancelled && item.branch === batch.branch &&
        item.supplierId === shipment.supplierId && postDispatch(shipment))
      const counts = receipts.flatMap(receipt => currentCounts(receipt).filter(row => row.allocation.id === line.id).map(count =>
        ({ receipt, count, quantity: lineClassification(receipt, count) })))
      const lots = counts.flatMap(({ receipt, quantity }) => quantity.posted > quantity.accepted ? [] : receipt.postings.filter(request => request.lineId === line.id).flatMap(request => {
        const posted = request.events.at(-1)
        return posted?.status === 'Posted' && posted.movement ? [{ id: request.id, units: request.units, movement: posted.movement,
          branch: shipment.branch, shipment: shipment.reference, receipt: receipt.reference }] : []
      }))
      return { shipment, line, lots, counts, status: shipmentStatus(shipment), arrival: arrivalMetrics(shipment, today),
        cases: receipts.flatMap(receipt => latestCases(receipt).filter(item => item.line.id === line.id)),
        dispatched: postDispatch(shipment) ? line.units : 0n, physical: sumCounts('physical'), accepted: sumQty('accepted'),
        damaged: sumQty('damaged'), rejected: sumQty('rejected'), quarantined: sumQty('quarantined'),
        missing: receivingBalance(receipts, shipment.id, line).missing, posted: totalOf(lots, item => item.units) }
      function sumCounts(key: 'physical') { return totalOf(counts, row => row.count[key]) }
      function sumQty(key: 'accepted' | 'damaged' | 'rejected' | 'quarantined') { return totalOf(counts, row => row.quantity[key]) }
    })) : []
  return { batch, live: Boolean(approved), status: approved?.order.status ?? 'Approval unavailable', movements, lots: movements.flatMap(row => row.lots) }
}

export function heldUnits(state: Preorders, key: 'lotId' | 'linkId', id: string) {
  return totalOf(state.reservations.filter(row => statusOf(row) !== 'Cancelled').flatMap(row => row.claims)
    .filter(row => row[key] === id), row => row.units)
}
export function lotsFor(state: Preorders, campaign: Campaign, source: Source, branch: Branch) {
  return state.batches.filter(batch => batch.campaignId === campaign.id && batch.branch === branch).flatMap(batch =>
    batchView(batch, campaign, source).lots.map(lot => ({ ...lot, batch, available: lesser(lot.units - heldUnits(state, 'lotId', lot.id),
      batch.units - heldUnits(state, 'linkId', batch.id)) })).filter(item => item.available > 0n))
}
