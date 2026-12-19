import { useRef, useState, type FormEvent } from 'react'
import { uploadCatalogImage } from '../../services/catalog-media'
import { useAdmin } from '../context'
import type { AdminProduct, GalleryRecord } from '../model'
import { cleanupCatalogImages, saveListing, stageCatalogImages } from './catalog-api'
import GalleryEditor, { type GalleryDraft } from './GalleryEditor'

function imageRecord({ id, variant_id, asset_path, alt, sort_order }: GalleryRecord): GalleryRecord {
  return { id, variant_id, asset_path, alt, sort_order }
}

function newVariant() {
  return { id: crypto.randomUUID(), label: '', sku: '', price: '', compare: '', sellable: true }
}

export default function ConnectedProductForm({ product, close, saved, onBusyChange }: {
  product?: AdminProduct; close: () => void; saved: (cleanupFailed?: boolean) => void; onBusyChange: (busy: boolean) => void
}) {
  const { catalog } = useAdmin()
  const [categories] = useState(() => catalog?.categories ?? [])
  const [originalGallery] = useState(() => (product?.galleryImages ?? []).map(imageRecord))
  const [images, setImages] = useState<GalleryDraft[]>(() => [...(product?.galleryImages ?? [])]
    .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id)))
  const [progress, setProgress] = useState<{ done: number; total: number; file?: string }>()
  const [productId] = useState(() => product?.id ?? crypto.randomUUID())
  const [variants, setVariants] = useState(() => product?.variants.length ? product.variants.map((item) => ({
    id: item.id, label: item.label, sku: item.sku ?? '', price: String(item.price ?? ''),
    compare: String(item.oldPrice ?? ''), sellable: item.sellable ?? true,
  })) : [newVariant()])
  const [defaultId, setDefaultId] = useState(() => product?.variants.find((item) => item.isDefault)?.id ?? variants[0].id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const saving = useRef(false)
  const staged = useRef(new Set<string>())
  const uploaded = useRef(new Set<string>())

  function updateGallery(variantId: string | null, group: GalleryDraft[]) {
    setImages((current) => [...current.filter((item) => item.variant_id !== variantId), ...group])
  }

  function discardDraft() {
    if (staged.current.size) void cleanupCatalogImages([...staged.current]).catch(() => {})
    close()
  }

  function update(id: string, fields: Partial<ReturnType<typeof newVariant>>) {
    setVariants((items) => items.map((item) => item.id === id ? { ...item, ...fields } : item))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving.current || busy || !catalog) return
    const form = new FormData(event.currentTarget)
    const field = (key: string) => String(form.get(key) ?? '').trim()
    const entries = variants.map((variant) => ({
      id: variant.id, label: variant.label.trim() || (variants.length === 1 ? 'Standard' : ''), sku: variant.sku.trim().toUpperCase(),
      price_centavos: Math.round(Number(variant.price) * 100),
      compare_at_centavos: variant.compare ? Math.round(Number(variant.compare) * 100) : null,
      is_default: variant.id === defaultId, sellable: variant.sellable,
    }))
    if (!field('category')) {
      setError('Choose a merchandise category.')
      return
    }
    if (!field('name') || entries.some((entry) => !entry.label || !entry.sku)) {
      setError('Enter a product name, and a name and SKU for each variant.')
      return
    }
    if (new Set(entries.map((entry) => entry.sku)).size !== entries.length) {
      setError('Every variant needs a unique SKU.')
      return
    }
    if (entries.some((entry) => entry.compare_at_centavos != null && entry.compare_at_centavos <= entry.price_centavos)) {
      setError('A compare-at price must be higher than the selling price.')
      return
    }
    const gallery = [null, ...variants.map((variant) => variant.id)].flatMap((id) =>
      images.filter((item) => item.variant_id === id).map((item, sort_order) => ({
        ...imageRecord(item), sort_order, alt: item.alt.trim(),
      })))
    if (gallery.some((item) => !item.alt)) {
      setError('Enter a description for each image.')
      return
    }
    const files = images.flatMap((item) => item.file && gallery.some((entry) => entry.id === item.id)
      ? [{ path: item.asset_path.slice('storage:'.length), file: item.file }] : [])
    saving.current = true
    setBusy(true)
    onBusyChange(true)
    setError('')
    try {
      if (files.length) {
        const paths = files.map((item) => item.path)
        setProgress({ done: 0, total: files.length })
        await stageCatalogImages(paths)
        paths.forEach((path) => staged.current.add(path))
        for (const [index, { path, file }] of files.entries()) {
          setProgress({ done: index, total: files.length, file: file.name })
          if (!uploaded.current.has(path)) {
            await uploadCatalogImage(path, file)
            uploaded.current.add(path)
          }
        }
        setProgress({ done: files.length, total: files.length })
      }
      await saveListing({
        p_id: productId, p_name: field('name'), p_category: field('category'),
        p_artist: field('artist'), p_supplier: field('supplier'), p_description: field('description'),
        p_featured: form.has('featured'), p_variants: entries,
        p_previous: originalGallery, p_gallery: gallery,
      })
      const kept = new Set(gallery.map((item) => item.asset_path))
      const discarded = [...staged.current].filter((path) => !kept.has('storage:' + path))
      let cleanupFailed = false
      try { await cleanupCatalogImages(discarded) } catch { cleanupFailed = true }
      saved(cleanupFailed)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The product could not be saved.')
    } finally {
      saving.current = false
      setBusy(false)
      setProgress(undefined)
      onBusyChange(false)
    }
  }

  return <form className={'add-form admin-form' + (product ? '' : ' panel')} aria-label={product ? 'Edit product' : 'Add product'} onSubmit={submit}>
    <label>Product name<input name="name" required defaultValue={product?.name} disabled={busy} /></label>
    <label>Merch type<select name="category" required defaultValue={product?.categoryId ?? ''} disabled={busy}>
      <option value="" disabled>Choose a category</option>
      {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
    </select></label>
    <label>Group / Artist<input name="artist" defaultValue={product?.artist} disabled={busy} /></label>
    <label>Supplier<input name="supplier" defaultValue={product?.supplier} disabled={busy} /></label>
    <label>Description<textarea name="description" defaultValue={product?.description} disabled={busy} /></label>
    <GalleryEditor title="Product images" productId={productId} images={images.filter((item) => item.variant_id === null)}
      busy={busy} update={(group) => updateGallery(null, group)} />
    <label className="catalog-check"><input type="checkbox" name="featured" defaultChecked={product?.featured} disabled={busy} /> Featured listing</label>
    <div className="variant-inputs catalog-variants">
      {variants.map((variant, index) => <fieldset key={variant.id} disabled={busy}>
        <legend>{variants.length === 1 ? 'Single SKU / Variant 1' : 'Variant ' + (index + 1)}</legend>
        <label>{variants.length === 1 ? 'Version name (optional)' : 'Version name'}<input value={variant.label} required={variants.length > 1} onChange={(event) => update(variant.id, { label: event.target.value })} /></label>
        <label>SKU<input value={variant.sku} required onChange={(event) => update(variant.id, { sku: event.target.value })} /></label>
        <label>Price (₱)<input value={variant.price} required type="number" min="0" max="10000000" step="0.01"
          onChange={(event) => update(variant.id, { price: event.target.value })} /></label>
        <label>Compare-at price (₱)<input value={variant.compare} type="number" min="0" step="0.01"
          onChange={(event) => update(variant.id, { compare: event.target.value })} /></label>
        <label className="catalog-check"><input type="radio" name="defaultVariant" checked={defaultId === variant.id}
          onChange={() => setDefaultId(variant.id)} /> Default version</label>
        <label className="catalog-check"><input type="checkbox" checked={variant.sellable}
          onChange={(event) => update(variant.id, { sellable: event.target.checked })} /> Sellable</label>
        <GalleryEditor title={variant.label.trim() ? variant.label.trim() + ' images' : 'Variant ' + (index + 1) + ' images'}
          productId={productId} variantId={variant.id} busy={busy}
          images={images.filter((item) => item.variant_id === variant.id)} update={(group) => updateGallery(variant.id, group)} />
        {variants.length > 1 && !product?.variants.some((item) => item.id === variant.id) &&
          <button type="button" className="danger-action" onClick={() => {
            const remaining = variants.filter((item) => item.id !== variant.id)
            if (variant.id === defaultId) setDefaultId(remaining[0].id)
            setVariants(remaining)
            updateGallery(variant.id, [])
          }}>Remove variant</button>}
      </fieldset>)}
      <button className="row-action" type="button" disabled={busy} onClick={() => {
        const variant = newVariant()
        setVariants((current) => [...current, variant])
      }}>Add variant</button>
    </div>
    {product?.variants.length ? <p className="sample-label">Clear Sellable to retire an existing variant and keep its stock history.</p> : null}
    {!product && <p className="sample-label">New listings start as drafts. Set branch stock in Inventory and publish from Products.</p>}
    {progress && <div className="catalog-upload-progress" role="status">
      <label>Images uploaded <progress value={progress.done} max={progress.total} /></label>
      <small>{progress.done} of {progress.total}{progress.file ? ' · Uploading ' + progress.file : ''}</small>
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="row-action" type="button" disabled={busy} onClick={discardDraft}>Cancel</button>
    <button className="primary" type="submit" disabled={busy || !catalog}>{busy ? 'Saving…' : error && staged.current.size ? 'Retry save' : 'Save product'}</button>
  </form>
}
