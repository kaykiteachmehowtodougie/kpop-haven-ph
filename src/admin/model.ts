import type { Product, Variant } from '../features/catalog/products.ts'

export const branches = ['Silay', 'Talisay', 'Bacolod'] as const
export type Branch = (typeof branches)[number]
export type Role = 'admin' | 'staff'
export type AdminVariant = Variant & { isDefault?: boolean; sellable?: boolean }
export type GalleryRecord = { id: string; variant_id: string | null; asset_path: string; alt: string; sort_order: number }
export type AdminGalleryImage = GalleryRecord & { url?: string }
export type AdminProduct = Omit<Product, 'stock' | 'variants'> & {
  supplier: string; galleryImages?: AdminGalleryImage[]; variants: AdminVariant[]; categoryId?: string; published?: boolean; archived?: boolean
}
export type StockRow = { productId: string; variantId: string; branch: Branch; quantity: number; onHand?: number; reserved?: number }
export type Customer = { id: string; name: string; email: string }
export const fulfillmentStatuses = ['Pending', 'Processing', 'Shipped', 'Ready for Pickup', 'Cancelled'] as const
export const paymentStatuses = ['Pending', 'Paid'] as const
export type FulfillmentStatus = (typeof fulfillmentStatuses)[number]
export type PaymentStatus = (typeof paymentStatuses)[number]
export type OrderLine = {
  productId: string
  variantId: string
  name: string
  variant: string
  artist: string
  price: number
  quantity: number
}
export type Order = {
  id: string
  date: string
  customerId: string | null
  customer: string
  branch: Branch | null
  fulfillment: 'Delivery' | 'Pickup' | 'Branch sale'
  status: FulfillmentStatus
  payment: PaymentStatus
  method: string
  lines: OrderLine[]
}
export const voucherTypes = ['Percent', 'Fixed amount', 'Free shipping'] as const
export const voucherStatuses = ['Active', 'Scheduled', 'Expired'] as const
export type Voucher = {
  id: string
  code: string
  type: (typeof voucherTypes)[number]
  value: number
  minimum: number
  uses: number
  limit: number
  status: (typeof voucherStatuses)[number]
}
