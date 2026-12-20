import type { CategoryName } from './categories.ts'

export type CatalogImage = { id: string; path: string; url: string; alt: string }
export type Variant = { id: string; label: string; image?: string; imageAsset?: string; gallery?: CatalogImage[]; sku?: string; price?: number; oldPrice?: number; available?: boolean }
export type Product = {
  id: string
  sku: string
  slug?: string
  connected?: boolean
  featured?: boolean
  name: string
  category: CategoryName
  artist: string
  price: number
  oldPrice?: number
  stock: number
  badge?: string
  image: string
  imageAsset?: string
  gallery?: CatalogImage[]
  description: string
  variants: [Variant, ...Variant[]]
  preorder?: boolean
}
