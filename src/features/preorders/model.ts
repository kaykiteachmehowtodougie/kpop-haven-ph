import type { CampaignBenefit, CampaignDates } from './benefits.ts'
import { branches, type AdminProduct, type Branch } from '../../admin/model.ts'
import type { PoActor, PurchaseOrder } from '../../admin/purchase-orders/model.ts'
import type { Receipt } from '../../admin/receiving/model.ts'
import type { ChangeIdentity, Shipment } from '../../admin/shipments/model.ts'
import type { ElectronicMethod } from '../payment-preview/model.ts'
import { walletOwners } from '../wallet-preview/model.ts'

export const previewCustomers = walletOwners
export const adminPath = '/admin/preorders'
export const branchPath = '/admin/preorder-fulfillment'
export const shopPath = '/preorders'
export const accountPath = '/account/preorders'
export type CustomerActor = { role: 'customer'; id: string; name: string; verified: boolean; active: boolean }
export type Actor = CustomerActor | PoActor
export const validCustomer = (actor?: Actor): actor is CustomerActor => Boolean(actor?.role === 'customer' && actor.active && actor.verified &&
  previewCustomers.some(item => item.id === actor.id))
export const administrator = (actor?: Actor) => Boolean(actor?.role === 'admin' && actor.active && actor.verified)
export const operator = (actor: Actor | undefined, branch: Branch) => administrator(actor) || Boolean(actor?.active && actor.verified &&
  (actor.role === 'staff' || actor.role === 'manager') && actor.branch === branch && branches.includes(actor.branch))

export type CampaignStatus = 'Draft' | 'Scheduled' | 'Open' | 'Closed' | 'Cancelled'
export type Terms = Readonly<{ price: bigint; cap: bigint; perCustomer?: bigint; opens: string; closes: string; supplierDay: string;
  fulfillFrom: string; fulfillThrough: string; dates?: CampaignDates; benefits?: readonly CampaignBenefit[]; arrangement: 'Full payment' | 'Down payment'; down: bigint; initialDeadline: string;
  balanceDeadline: string; policy: string; supplementary: boolean; branches: readonly Branch[]; modes: readonly FulfillmentMode[] }>
export type FulfillmentMode = 'Pickup' | 'Delivery'
export type Version = ChangeIdentity & { name: string; description: string; notes: string; reason: string; terms: Terms }
export type ProductIdentity = { productId: string; variantId: string; product: string; variant: string; artist: string; image: string }
export type Campaign = Readonly<ProductIdentity & { id: string; reference: string; status: CampaignStatus; versions: readonly Version[] }>
export type Evidence = ChangeIdentity & { method: ElectronicMethod; reference: string; amount: bigint; document: string; state: 'Pending' | 'Verified' | 'Rejected';
  decision?: ChangeIdentity & { reason: string } }
export type Claim = ChangeIdentity & { linkId: string; lotId: string; shipment: string; receipt: string; movement: string; units: bigint }
export type ExceptionReason = 'Supplier non-fulfillment' | 'Product discontinuation' | 'Campaign cancellation' | 'Unavailable merchandise' | 'Exceptional circumstances'
export const exceptionReasons: readonly ExceptionReason[] = ['Supplier non-fulfillment', 'Product discontinuation', 'Campaign cancellation', 'Unavailable merchandise', 'Exceptional circumstances']
export type Review = ChangeIdentity & { category: ExceptionReason; detail: string; outcome?: 'Declined' | 'Cancelled without disbursement' | 'Referred to Finance';
  decision?: ChangeIdentity & { reason: string } }
export type Reservation = Readonly<{ id: string; at: string; reference: string; owner: string; campaignId: string; versionId: string; terms: Terms;
  units: bigint; total: bigint; initial: bigint; branch: Branch; mode: FulfillmentMode; recipient: string; arrangementRef: string;
  evidence: readonly Evidence[]; claims: readonly Claim[]; extensions: readonly (ChangeIdentity & { until: string; stage: 'Initial' | 'Balance'; reason: string })[];
  reviews: readonly Review[]; progress: readonly (ChangeIdentity & { status: 'Ready' | 'Dispatched' | 'Completed'; reference: string })[]; cancelled: boolean }>
export type Batch = ChangeIdentity & { campaignId: string; orderId: string; versionId: string; lineId: string; supplier: string; quote: string;
  order: string; branch: Branch; units: bigint }
export type Event = ChangeIdentity & { campaignId: string; reservationId?: string; kind: string; reason?: string; versionId?: string }
export type Preorders = Readonly<{ campaigns: readonly Campaign[]; reservations: readonly Reservation[]; batches: readonly Batch[]; events: readonly Event[] }>
export type Context = { actor?: Actor; at: string; key: string; expected: number; catalog: readonly AdminProduct[];
  orders: readonly PurchaseOrder[]; shipments: readonly Shipment[]; receipts: readonly Receipt[] }
export const emptyPreorders: Preorders = { campaigns: [], reservations: [], batches: [], events: [] }
export const versionOf = (campaign: Campaign) => campaign.versions.at(-1)!
export const scopeStatus = (campaign: Campaign, at: string): CampaignStatus => {
  if (campaign.status !== 'Scheduled' && campaign.status !== 'Open') return campaign.status
  const { opens, closes } = versionOf(campaign).terms
  return at >= closes ? 'Closed' : at < opens ? 'Scheduled' : 'Open'
}
export const eligibleProduct = (catalog: Context['catalog'], productId: string, variantId: string) => {
  const product = catalog.find(item => item.id === productId && !item.archived && item.published !== false)
  const variant = product?.variants.find(item => item.id === variantId && item.available !== false && item.sellable !== false)
  return product && variant ? { product, variant } : undefined
}
export const campaignReservations = (state: Preorders, id: string) => state.reservations.filter(row => row.campaignId === id && !row.cancelled)
export const statusOf = (row: Reservation) => row.cancelled ? 'Cancelled' : row.progress.at(-1)?.status ?? 'Reserved'
export const totalOf = <T>(rows: readonly T[], select: (item: T) => bigint) => rows.reduce((amount, row) => amount + select(row), 0n)
export const verifiedTotal = (row: Reservation) => totalOf(row.evidence.filter(item => item.state === 'Verified'), item => item.amount)
export const claimed = (row: Reservation) => totalOf(row.claims, item => item.units)
export const deadline = (row: Reservation, stage: 'Initial' | 'Balance') => row.extensions.filter(item => item.stage === stage).at(-1)?.until ??
  (stage === 'Initial' ? row.terms.initialDeadline : row.terms.balanceDeadline)
export const stageOf = (row: Reservation) => verifiedTotal(row) >= row.initial && row.terms.arrangement === 'Down payment' ? 'Balance' : 'Initial'
export const paymentState = (row: Reservation, at: string) => {
  const paid = verifiedTotal(row)
  return paid === row.total ? 'Fully verified' : row.evidence.some(item => item.state === 'Pending') ? 'Under review' :
    at >= deadline(row, stageOf(row)) ? 'Deadline passed · review' : paid >= row.initial ? 'Down payment verified' : paid ? 'Partially verified' : 'Awaiting payment'
}
export const owns = (actor: Actor | undefined, row: Reservation) => validCustomer(actor) && row.owner === actor.id
export const ownReservations = (state: Preorders, actor?: Actor) => state.reservations.filter(row => owns(actor, row))
