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

export const products: Product[] = [
  {
    id: 'daydream',
    sku: 'KPH-0001',
    name: 'ROMANCE : UNTOLD — Daydream',
    category: 'Albums',
    artist: 'ENHYPEN',
    price: 1450,
    oldPrice: 1590,
    stock: 12,
    badge: 'Bestseller',
    image: '/storefront/catalog-placeholder.svg',
    description:
      'A dreamy collector edition with photobook, CD, lyric book, photocards, and exclusive folded poster.',
    variants: [{ id: 'blue-noon', label: 'Blue Noon' }, { id: 'white-midnight', label: 'White Midnight' }, { id: 'set-of-2', label: 'Set of 2' }],
  },
  {
    id: 'hop',
    sku: 'KPH-0002',
    name: 'HOP — SKZHOP Ver.',
    category: 'Albums',
    artist: 'Stray Kids',
    price: 1180,
    stock: 7,
    badge: 'New',
    image: '/storefront/catalog-placeholder.svg',
    description:
      'The latest Stray Kids release, factory sealed and sourced from an official distributor.',
    variants: [{ id: 'skzhop', label: 'SKZHOP' }, { id: 'hiptape', label: 'HIPTAPE' }],
  },
  {
    id: 'army-bomb',
    sku: 'KPH-0003',
    name: 'Army Bomb Special Edition',
    category: 'Lightsticks',
    artist: 'BTS',
    price: 2890,
    stock: 4,
    badge: 'Low stock',
    image: '/storefront/catalog-placeholder.svg',
    description:
      'Official Bluetooth-enabled lightstick with wrist strap, dust bag, and collectible photo cards.',
    variants: [{ id: 'standard', label: 'Standard' }],
  },
  {
    id: 'born-pink',
    sku: 'KPH-0004',
    name: 'Born Pink Photocard Set',
    category: 'Collectibles',
    artist: 'BLACKPINK',
    price: 690,
    stock: 0,
    badge: 'Sold out',
    image: '/storefront/catalog-placeholder.svg',
    description:
      'A premium fan-made set of eight holographic photocards in a protective keepsake sleeve.',
    variants: [{ id: 'holographic', label: 'Holographic' }],
  },
  {
    id: 'ate-tote',
    sku: 'KPH-0005',
    name: 'ATE Knit Tote — Lavender',
    category: 'Apparel',
    artist: 'Stray Kids',
    price: 980,
    stock: 18,
    image: '/storefront/catalog-placeholder.svg',
    description: 'Soft knit everyday tote with embroidered ATE detail and roomy interior pocket.',
    variants: [{ id: 'lavender', label: 'Lavender' }, { id: 'cream', label: 'Cream' }],
  },
  {
    id: 'tomorrow',
    sku: 'KPH-0006',
    name: 'minisode 3: TOMORROW',
    category: 'Pre-orders',
    artist: 'TXT',
    price: 1320,
    stock: 25,
    badge: 'Pre-order',
    image: '/storefront/catalog-placeholder.svg',
    description:
      'Pre-order release with first-press benefits. Final inclusions may vary by version.',
    variants: [{ id: 'light', label: 'Light' }, { id: 'ethereal', label: 'Ethereal' }, { id: 'romantic', label: 'Romantic' }],
    preorder: true,
  },
]

export function findProduct(id: string | undefined) {
  return products.find((product) => product.id === id)
}
