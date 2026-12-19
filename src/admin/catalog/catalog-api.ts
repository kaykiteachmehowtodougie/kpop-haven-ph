import { announceCatalogChange } from '../../services/catalog-changes'
import { categories } from '../../features/catalog/categories'
import { catalogImageBucket, catalogImageUrls } from '../../services/catalog-media'
import type { Database } from '../../services/database.types'
import { readDeadline } from '../../services/read-deadline'
import { supabase } from '../../services/supabase'
import { branches, type AdminGalleryImage, type GalleryRecord, type AdminProduct, type Branch, type StockRow } from '../model'

type Category = { id: string; slug: string; name: string; display_only: boolean }
type WorkspaceBranch = { id: string; code: string }
type ListingVariant = {
  id: string; label: string; sku: string; price_centavos: number; compare_at_centavos: number | null
  is_default: boolean; sellable: boolean
}
type Listing = {
  id: string; name: string; category_id: string; artist: string | null; supplier: string | null; description: string
  featured: boolean; published: boolean; archived: boolean; image: string | null; variants: ListingVariant[]
}
type WorkspacePayload = {
  categories: Category[]
  branches: WorkspaceBranch[]
  products: Listing[]
  stock: { product_id: string; variant_id: string; branch_id: string; on_hand: number; reserved: number; available: number }[]
}

export type CatalogWorkspace = {
  categories: Category[]
  branchIds: Partial<Record<Branch, string>>
  products: AdminProduct[]
  stock: StockRow[]
}

function client() {
  if (!supabase) throw new Error('Catalog connection is unavailable.')
  return supabase
}

export class CatalogWorkspaceError extends Error {
  constructor(public readonly accessDenied: boolean) {
    super(accessDenied ? 'Catalog access could not be verified.' : 'Catalog could not be loaded.')
  }
}

export async function readCatalogWorkspace(signal: AbortSignal, administrator: boolean): Promise<CatalogWorkspace> {
  const { data, error, status } = await client().rpc('read_catalog_workspace').abortSignal(readDeadline(signal))
  if (error) throw new CatalogWorkspaceError(status === 401 || status === 403 || error.code === '42501')
  const payload = data as WorkspacePayload
  const galleryRows: (GalleryRecord & { product_id: string })[] = []
  const pageSize = 500
  for (let offset = 0; administrator && !signal.aborted; offset += pageSize) {
    const { data: rows, error: galleryError, status: galleryStatus } = await client().from('product_images')
      .select('id,product_id,variant_id,asset_path,alt,sort_order').order('id')
      .range(offset, offset + pageSize - 1).abortSignal(readDeadline(signal))
    if (galleryError) throw new CatalogWorkspaceError(galleryStatus === 401 || galleryStatus === 403 || galleryError.code === '42501')
    galleryRows.push(...rows)
    if (rows.length < pageSize) break
  }
  signal.throwIfAborted()
  const images = await catalogImageUrls([...galleryRows.map((image) => image.asset_path),
    ...payload.products.flatMap((item) => item.image ? [item.image] : [])], administrator ? 'admin' : 'staff')
  signal.throwIfAborted()
  const productGalleries = new Map<string, AdminGalleryImage[]>()
  for (const { product_id: id, ...row } of galleryRows) {
    const gallery = productGalleries.get(id) ?? []
    gallery.push({ ...row, url: images.get(row.asset_path) })
    productGalleries.set(id, gallery)
  }
  const branchIds: CatalogWorkspace['branchIds'] = {}
  const branchNames = new Map<string, Branch>()
  for (const location of payload.branches) {
    const branch = branches.find((name) => name.toLowerCase() === location.code)
    if (branch) {
      branchIds[branch] = location.id
      branchNames.set(location.id, branch)
    }
  }
  return {
    categories: payload.categories,
    branchIds,
    products: payload.products.map((item) => {
      const category = payload.categories.find((entry) => entry.id === item.category_id)
      const defaultVariant = item.variants[0]
      return {
        id: item.id, name: item.name, category: categories.find((entry) => entry.key === category?.slug)?.name ?? 'Albums',
        categoryId: item.category_id, preorder: category?.display_only,
        sku: defaultVariant?.sku ?? '', price: (defaultVariant?.price_centavos ?? 0) / 100,
        artist: item.artist ?? '', supplier: item.supplier ?? '', description: item.description,
        image: item.image ? images.get(item.image) ?? '' : '', galleryImages: productGalleries.get(item.id),
        featured: item.featured, published: item.published, archived: item.archived,
        variants: item.variants.map((variant) => ({
          id: variant.id, label: variant.label, sku: variant.sku, price: variant.price_centavos / 100,
          oldPrice: variant.compare_at_centavos == null ? undefined : variant.compare_at_centavos / 100,
          isDefault: variant.is_default, sellable: variant.sellable,
        })),
      }
    }),
    stock: payload.stock.flatMap((item) => {
      const branch = branchNames.get(item.branch_id)
      return branch ? [{
        branch, productId: item.product_id, variantId: item.variant_id,
        quantity: item.available, onHand: item.on_hand, reserved: item.reserved,
      }] : []
    }),
  }
}

type CatalogFunctions = Database['public']['Functions']
export type ListingInput = CatalogFunctions['save_catalog_listing_gallery']['Args']

export async function saveListing(args: ListingInput) {
  const { error } = await client().rpc('save_catalog_listing_gallery', args)
  if (error?.code === '42501') throw new Error('Administrator access is required to save this product. Your draft is still open.')
  if (error?.code === '23505') throw new Error('A SKU is already used. Each variant needs a unique SKU.')
  if (error?.code === '22023') throw new Error(error.message)
  if (error) throw new Error('Product could not be saved. Check the fields and try again.')
  announceCatalogChange()
}

export async function stageCatalogImages(paths: string[]) {
  if (!paths.length) return
  const { error } = await client().rpc('stage_catalog_images', { p_paths: paths })
  if (error?.code === '22023') throw new Error(error.message)
  if (error) throw new Error('Could not prepare the selected files. Retry to continue.')
}

export async function cleanupCatalogImages(discard: string[] = []) {
  const { data, error } = await client().rpc('claim_catalog_image_cleanup', { p_discard: discard })
  if (error) throw new Error('Could not check for unused uploads.')
  if (data.length) {
    const { error: storageError } = await client().storage.from(catalogImageBucket).remove(data)
    if (storageError) throw new Error('Some unused uploads could not be removed. Retry image cleanup in Products.')
  }
}

export async function publishListing(id: string, published: boolean) {
  const { error } = await client().rpc('set_catalog_publication', { p_id: id, p_published: published })
  if (error?.code === '22023') throw new Error(error.message)
  if (error) throw new Error('Publication status could not be changed.')
  announceCatalogChange()
}

export async function archiveListing(id: string, reason: string) {
  const { error } = await client().rpc('archive_catalog_product', { p_product: id, p_reason: reason })
  if (error) throw new Error('Product could not be archived.')
  announceCatalogChange()
}

export async function adjustInventory(args: CatalogFunctions['adjust_inventory']['Args']) {
  const { error } = await client().rpc('adjust_inventory', args)
  if (error?.code === '23514') throw new Error('The adjustment exceeds available stock. Reserved units must remain on hand.')
  if (error?.code === '42501') throw new Error('You do not have inventory access for this branch.')
  if (error) throw new Error('Adjustment could not be confirmed. Retry with the same quantity and reason.')
  announceCatalogChange()
}

export async function readInventoryHistory(branch: string, variant: string, offset: number, signal: AbortSignal) {
  const { data, error } = await client().rpc('read_inventory_history',
    { p_branch: branch, p_variant: variant, p_offset: offset }).abortSignal(signal)
  if (error) throw new Error('Adjustment history could not be loaded.')
  return data
}
export type Movement = CatalogFunctions['read_inventory_history']['Returns'][number]
