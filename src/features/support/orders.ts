import { products } from '../catalog/products.ts'
import { reservationPreview } from '../reservations/service.ts'
import { walletOwners } from '../wallet-preview/model.ts'
import type { SupportOrder } from './operators.ts'

// Support and the reservation preview use separate fictional identity namespaces.
const owners: Record<string, string> = {
  'fixture-owner-a': walletOwners[0].id,
  'fixture-owner-b': walletOwners[1].id,
}

export function supportOrders(owner: string): SupportOrder[] {
  if (!Object.hasOwn(owners, owner)) return []
  return reservationPreview.list({ role: 'customer', id: owners[owner] }).map(row => ({
    owner,
    reference: row.id,
    date: row.placedAt,
    status: row.state === 'consumed' ? (row.handoff?.kind === 'delivery' ? 'Dispatched for delivery' : 'Completed') : row.state === 'released' ? 'Cancelled' : row.status,
    products: row.request.lines.map(line => `${line.quantity} × ${products.find(product => product.id === line.productId)?.name ?? 'Catalog item'}`).join(', '),
  }))
}
