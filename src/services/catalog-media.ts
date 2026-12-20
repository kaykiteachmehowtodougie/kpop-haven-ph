import { supabase } from './supabase'

const bucket = 'catalog-images'
const imageTypes: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
export const catalogImageBucket = bucket
export const catalogImagePlaceholder = '/storefront/catalog-placeholder.svg'

const signedUrls = new Map<string, { url: string; refreshAfter: number }>()

export async function catalogImageUrls(assets: string[], audience: 'public' | 'staff' | 'admin' = 'public') {
  const urls = new Map<string, string>()
  const paths = new Set<string>()
  const now = Date.now()
  for (const [key, entry] of signedUrls) if (entry.refreshAfter <= now) signedUrls.delete(key)
  for (const asset of assets) {
    if (/^\/storefront\/(reference-\d+\.jpg|products\/p\d+\.svg)$/.test(asset)) urls.set(asset, asset)
    if (asset.startsWith('storage:')) {
      const key = asset.slice('storage:'.length)
      const previous = signedUrls.get(audience + ':' + key)
      if (previous) urls.set(asset, previous.url)
      else paths.add(key)
    }
  }
  const keys = [...paths]
  const batches = supabase ? Array.from({ length: Math.ceil(keys.length / 100) }, (_, index) => keys.slice(index * 100, index * 100 + 100)) : []
  const signed = await Promise.all(batches.map((batch) => supabase!.storage.from(bucket).createSignedUrls(batch, 600)))
  for (const item of signed.flatMap((response) => response.data ?? [])) {
    if (item.path && item.signedUrl) {
      urls.set('storage:' + item.path, item.signedUrl)
      signedUrls.set(audience + ':' + item.path, { url: item.signedUrl, refreshAfter: now + 8 * 60_000 })
    }
  }
  return urls
}

export function catalogImageError(file: File) {
  return !imageTypes[file.type] || file.size === 0 || file.size > 5 * 1024 * 1024
    ? 'Choose a JPEG, PNG or WebP image up to 5 MB.' : ''
}

async function matchesImageContent(file: File) {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  if (file.type === 'image/jpeg') return [255, 216, 255].every((value, index) => header[index] === value)
  if (file.type === 'image/png') return [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => header[index] === value)
  const tag = String.fromCharCode(...header)
  return file.type === 'image/webp' && tag.startsWith('RIFF') && tag.slice(8, 12) === 'WEBP'
}

export function newCatalogImagePath(product: string, file: File) {
  return product + '/' + crypto.randomUUID() + '.' + imageTypes[file.type]
}

export async function uploadCatalogImage(path: string, file: File) {
  if (!supabase) throw new Error('Catalog connection is unavailable.')
  const invalid = catalogImageError(file)
  if (invalid) throw new Error(invalid)
  if (!await matchesImageContent(file)) throw new Error(file.name + ' does not match its image format. Replace the file and retry.')
  const folder = supabase.storage.from(bucket)
  const { error } = await folder.upload(path, file, { cacheControl: '300' })
  if (error) {
    // A retry can find the completed object after an interrupted response.
    const { data } = await folder.info(path)
    if (!data || data.size !== file.size || data.contentType !== file.type) {
      throw new Error('Could not upload ' + file.name + '. Retry to continue.')
    }
  }
}
