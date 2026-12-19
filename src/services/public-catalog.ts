import { categories } from '../features/catalog/categories'
import type { CatalogImage, Product, Variant } from '../features/catalog/products'
import { catalogImagePlaceholder, catalogImageUrls } from './catalog-media'
import type { Database, Json } from './database.types'
import { readDeadline } from './read-deadline'
import { internalDemoBuild, supabase } from './supabase'

type CatalogRow = Database['public']['Functions']['read_storefront_catalog']['Returns'][number]

function assets(images: Json) {
  return Array.isArray(images) ? images.flatMap((entry) =>
    entry && typeof entry === 'object' && 'path' in entry && typeof entry.path === 'string' ? [{
      path: entry.path, id: typeof entry.id === 'string' ? entry.id : entry.path,
      alt: typeof entry.alt === 'string' ? entry.alt : '', variantId: typeof entry.variant_id === 'string' ? entry.variant_id : null,
    }] : [],
  ) : []
}

export async function readPublicCatalog(signal: AbortSignal): Promise<Product[]> {
  if (!supabase) throw new Error('Catalog connection is unavailable.')
  const rows: CatalogRow[] = []
  const pageSize = 500
  for (let offset = 0; !signal.aborted; offset += pageSize) {
    const { data, error } = await supabase.rpc(internalDemoBuild ? 'read_internal_demo_catalog' : 'read_storefront_catalog')
      .order('product_id').order('variant_id')
      .range(offset, offset + pageSize - 1).abortSignal(readDeadline(signal))
    if (error) throw error
    rows.push(...data)
    if (data.length < pageSize) break
  }
  signal.throwIfAborted()
  const urls = await catalogImageUrls(rows.flatMap((row) => assets(row.images).map(({ path }) => path)))
  signal.throwIfAborted()
  function gallery(images: Json, variantId: string | null): CatalogImage[] {
    return assets(images).flatMap((item) => {
      const url = urls.get(item.path)
      return item.variantId === variantId && url ? [{ id: item.id, path: item.path, alt: item.alt, url }] : []
    })
  }
  type VisibleRow = CatalogRow & { product_id: string; variant_id: string; name: string; label: string; price_centavos: number }
  const grouped = new Map<string, VisibleRow[]>()
  for (const entry of rows) {
    if (!entry.product_id || !entry.variant_id || !entry.name || !entry.label || entry.price_centavos == null) continue
    const row = entry as VisibleRow
    const group = grouped.get(row.product_id)
    if (group) group.push(row)
    else grouped.set(row.product_id, [row])
  }
  const listings: Product[] = []
  for (const entries of grouped.values()) {
    const first = entries.find((row) => row.is_default && row.in_stock) ?? entries.find((row) => row.in_stock)
      ?? entries.find((row) => row.is_default) ?? entries[0]
    const category = categories.find((item) => item.key === first.category)
    if (!category) continue
    const inStock = entries.some((row) => row.in_stock)
    const productGallery = gallery(first.images, null)
    const variants = [first, ...entries.filter((row) => row !== first)].map<Variant>((row) => {
      const variantGallery = gallery(row.images, row.variant_id)
      return {
        id: row.variant_id, label: row.label, sku: row.sku ?? undefined, price: row.price_centavos / 100,
        oldPrice: row.compare_at_centavos == null ? undefined : row.compare_at_centavos / 100,
        available: Boolean(row.in_stock), gallery: variantGallery,
        image: variantGallery[0]?.url, imageAsset: variantGallery[0]?.path,
      }
    }) as Product['variants']
    const badge = first.display_only ? 'Pre-order' : !inStock ? 'Sold out'
      : /^(sold out|low stock)$/i.test(first.badge ?? '') ? undefined : first.badge ?? undefined
    listings.push({
      id: first.product_id, slug: first.slug ?? undefined, sku: '', name: first.name, category: category.name, artist: first.artist ?? '',
      price: variants[0].price ?? 0, oldPrice: variants[0].oldPrice, stock: Number(inStock),
      variants, preorder: Boolean(first.display_only), badge, featured: Boolean(first.featured),
      description: first.description ?? '', image: productGallery[0]?.url ?? catalogImagePlaceholder, connected: true,
      gallery: productGallery, imageAsset: productGallery[0]?.path,
    })
  }
  return listings.sort((a, b) => Number(b.featured) - Number(a.featured) || a.name.localeCompare(b.name))
}
