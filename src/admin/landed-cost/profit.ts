import { saleOrders } from '../metrics.ts'
import type { AdminProduct, Branch, Order } from '../model.ts'
import { minorAmount, sum } from '../payables/money.ts'
import { dayFrom } from '../shipments/model.ts'
import type { Transfer } from '../../features/reservations/transfers.ts'
import { divideHalfUp } from './calculation.ts'
import type { CostVersion } from './history.ts'

type Pool = { units: bigint; merchandise: bigint; expenses: bigint }
export type SalesScope = { from: string; through: string; branch: string; product: string; variant: string; artist: string; category: string }
export type SingleItemSale = { id: string; day: string; branch: Branch; productId: string; variantId: string; units: number;
  subtotal: number; discount: number; shipping: number }

export function grossPreview(revenue: bigint, units: bigint, pool: Pool | undefined, discounts = 0n, refunds = 0n, outbound = 0n) {
  const net = revenue - discounts - refunds
  const merchandise = pool && divideHalfUp(pool.merchandise * units, pool.units)
  const acquisition = pool && divideHalfUp((pool.merchandise + pool.expenses) * units, pool.units)
  const gross = acquisition === undefined ? undefined : net - acquisition
  return { revenue, discounts, refunds, outbound, net, merchandise, allocated: acquisition === undefined ? undefined : acquisition - merchandise!,
    unit: pool && divideHalfUp(pool.merchandise + pool.expenses, pool.units), acquisition, gross,
    margin: gross === undefined || net <= 0n ? undefined : gross * 10_000n / net,
    afterOutbound: gross === undefined ? undefined : gross - outbound }
}

export function profitability(orders: Order[], products: readonly AdminProduct[], versions: readonly CostVersion[], transfers: readonly Transfer[],
  recorded: readonly SingleItemSale[], scope: SalesScope) {
  const market = products.filter(item => (!scope.product || scope.product === item.id) && (!scope.artist || scope.artist === item.artist) &&
    (!scope.category || scope.category === item.category))
  const fits = (productId: string, variant: string) => market.some(item => item.id === productId) && (!scope.variant || scope.variant === variant)
  const acquisition = versions.flatMap(version => {
    const branch = version.source.shipment.branch
    return version.calculation.rows.filter(row => row.units > 0n).map(row => ({ row, branch }))
  })
  const pool = (productId: string, variant: string, branch: Branch | null) => {
    if (!branch) return undefined
    const lots = acquisition.filter(({ row, branch: origin }) => origin === branch && row.line.productId === productId && row.line.variantId === variant)
    return lots.length ? { units: sum(lots, item => item.row.units), merchandise: sum(lots, item => item.row.merchandise), expenses: sum(lots, item => item.row.allocated) } : undefined
  }
  const sales = saleOrders(orders, scope.from, scope.through, scope.branch || 'All').filter(order => order.payment === 'Paid').flatMap(order =>
    order.lines.filter(line => fits(line.productId, line.variantId) && Number.isSafeInteger(line.quantity) && line.quantity > 0).flatMap(line => {
      const price = minorAmount(String(line.price), 'PHP', false)
      return price === undefined ? [] : [{ order: order.id, branch: order.branch, product: line.name, variant: line.variant, units: BigInt(line.quantity),
        selling: price, revenue: price * BigInt(line.quantity) }]
    }))
  // The reservations subsystem records discounts and delivery charges for the whole order.
  // Only single-variant orders can be shown without inventing a line-allocation policy.
  const reservationRows = recorded.filter(item => fits(item.productId, item.variantId) && (!scope.branch || scope.branch === item.branch) &&
    (!scope.from || item.day >= scope.from) && item.day <= scope.through).map(item => ({ ...item, netMerchandise: BigInt(item.subtotal) - BigInt(item.discount),
    costLinked: false }))
  const projections = market.flatMap(product => product.variants.filter(variant => !scope.variant || scope.variant === variant.id).flatMap(variant => {
    const branches = [...new Set(acquisition.filter(({ row, branch }) => row.line.productId === product.id && row.line.variantId === variant.id &&
      (!scope.branch || scope.branch === branch)).map(row => row.branch))]
    return branches.flatMap(branch => {
      const price = minorAmount(String(variant.price ?? product.price), 'PHP', false)
      const basis = pool(product.id, variant.id, branch)
      return price === undefined || !basis ? [] : [{ productId: product.id, variantId: variant.id, product: product.name,
        variant: variant.label, branch, price, basis, estimate: grossPreview(price, 1n, basis) }]
    })
  }))
  const moved = transfers.filter(row => row.dispatched && (!scope.branch || row.source === scope.branch || row.destination === scope.branch))
    .flatMap(row => row.receipts.filter(receipt => {
      const day = dayFrom(receipt.event.at)
      return (!scope.from || day >= scope.from) && day <= scope.through
    }).flatMap(receipt => receipt.lines.filter(line => line.accepted > 0 && fits(line.productId, line.variantId)).map(line => ({
      reference: row.id, origin: row.source, branch: row.destination, units: line.accepted, customerTransferCharge: 0n }))))
  return { projections, sales, reservationRows, moved }
}
