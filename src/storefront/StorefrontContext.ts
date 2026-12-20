import { createContext, useContext } from 'react'
import type { BagLine, bagItems } from '../features/bag/bag'
import type { reviewStorefrontBag, CheckoutSelection } from '../services/checkout'
import type { Product } from '../features/catalog/products'

export type CustomerProfile = { fullName: string; email: string; phone: string; favoriteArtist: string }
export type SavedAddress = {
  id: string
  label: string
  recipient: string
  phone: string
  street: string
  city: string
  province: string
  postalCode: string
  isDefault?: boolean
}

export type StorefrontState = {
  products: Product[]
  catalogStatus: 'loading' | 'ready' | 'error'
  catalogStale: boolean
  catalogError: string
  retryCatalog: () => void
  bag: BagLine[]
  items: ReturnType<typeof bagItems>
  bagRevision?: number
  bagBusy: boolean
  bagError: string
  bagReview: Awaited<ReturnType<typeof reviewStorefrontBag>> | undefined
  reviewError: boolean
  retryBag: () => void
  orderPlaced: () => void
  selection?: CheckoutSelection
  setSelection: (selection: CheckoutSelection | undefined) => void
  count: number
  subtotal: number
  add: (product: Product, quantity?: number, variantId?: string, onSaved?: () => void) => boolean
  update: (line: BagLine, quantity: number) => void
  wishlist: string[]
  canShop: boolean
  toggleWishlist: (id: string) => void
  moveToWishlist: (line: BagLine) => void
  removeUnavailableWishlist: () => void
  voucher: string
  setVoucher: (value: string) => void
  toast: string
}

export const storefrontContext = createContext<StorefrontState | null>(null)

export function useStorefront() {
  const value = useContext(storefrontContext)
  if (!value) throw new Error('Storefront context is unavailable outside its layout')
  return value
}
