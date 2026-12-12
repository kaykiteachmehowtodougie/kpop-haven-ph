import { useState, type FormEvent } from 'react'
import { categories, type CategoryName } from '../../features/catalog/categories'
import type { Variant } from '../../features/catalog/products'
import { branches, type AdminProduct, type StockRow } from '../model'

const groups = ['aespa', 'BLACKPINK', 'BTS', 'ENHYPEN', 'IVE', 'LE SSERAFIM', 'NCT DREAM', 'NewJeans', 'SEVENTEEN', 'Stray Kids', 'TWICE', 'TXT']

export default function ProductForm({ product, catalog, close, save }: {
  product?: AdminProduct; catalog: AdminProduct[]; close: () => void
  save: (product: AdminProduct, stock: StockRow[]) => void
}) {
  const [variants, setVariants] = useState<Variant[]>(product?.variants ?? [{ id: 'standard', label: 'Standard' }])
  const [error, setError] = useState('')
  const images = [...new Map(catalog.filter((entry) => entry.image).map((entry) => [entry.image, entry.name]))]

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const field = (name: string) => String(form.get(name) ?? '').trim()
    const id = product?.id ?? crypto.randomUUID()
    const sku = field('sku') || 'KPH-DEMO-' + id.slice(0, 8).toUpperCase()
    const name = field('name')
    const artist = field('artist')
    const supplier = field('supplier')
    const price = Number(field('price'))
    const category = categories.find((item) => item.name === field('category'))?.name
    const usable = variants.map((variant) => ({ ...variant, label: variant.label.trim() }))
    const [first, ...remaining] = usable
    if (!name || !artist || !supplier || !category || !Number.isFinite(price) || price < 0 || !first ||
      usable.some((variant) => !variant.label) || new Set(usable.map((variant) => variant.label.toLowerCase())).size !== usable.length) {
      setError('Enter product details and distinct variant names. Price must be zero or greater.')
      return
    }
    if (catalog.some((entry) => entry.id !== id && entry.sku.toLowerCase() === sku.toLowerCase())) {
      setError('This SKU is already in the sample catalog.')
      return
    }
    const initialStock = product ? [] : branches.map((branch) => ({
      productId: id, variantId: first.id, branch, quantity: Number(field(branch)),
    }))
    if (initialStock.some(({ quantity }) => !Number.isSafeInteger(quantity) || quantity < 0)) {
      setError('Branch stock must be a non-negative whole number.')
      return
    }
    save({
      ...product, id, sku, name, artist, supplier, price, category,
      preorder: category === 'Pre-orders', image: field('image'), description: field('description'),
      variants: [first, ...remaining],
    }, initialStock)
  }

  return <form className={'add-form admin-form' + (product ? '' : ' panel')} aria-label={product ? 'Edit product' : 'Add product'} onSubmit={submit}>
    <p className="sample-label">Local-only catalog changes. Choose a reference image or leave the image blank.</p>
    <label>Product name<input name="name" required defaultValue={product?.name} /></label>
    <label>Merch type<select name="category" defaultValue={product?.category ?? ('Albums' satisfies CategoryName)}>
      {categories.map(({ name }) => <option key={name}>{name}</option>)}
    </select></label>
    <label>Group / Artist<input name="artist" required list="admin-product-groups" defaultValue={product?.artist} />
      <datalist id="admin-product-groups">{groups.map((name) => <option key={name} value={name} />)}</datalist>
    </label>
    <label>Supplier<input name="supplier" required defaultValue={product?.supplier} /></label>
    <label>Price (₱)<input name="price" type="number" min="0" step="0.01" required defaultValue={product?.price} /></label>
    <label>SKU<input name="sku" defaultValue={product?.sku} placeholder="Generated if blank" /></label>
    <label>Image<select name="image" defaultValue={product?.image ?? ''}><option value="">No image</option>
      {images.map(([url, name]) => <option key={url} value={url}>{name}</option>)}
    </select></label>
    <label>Description<input name="description" defaultValue={product?.description} /></label>
    {!product && branches.map((branch) => <label key={branch}>{branch} stock
      <input name={branch} type="number" min="0" step="1" defaultValue="0" />
    </label>)}
    {!product && <p className="sample-label">Starting stock is assigned to the first variant for this preview.</p>}
    <div className="variant-inputs">
      {variants.map(({ id, label }, index) => <div key={id}>
        <label>Variant {index + 1}<input required value={label} onChange={(event) => setVariants(variants.map((item) =>
          item.id === id ? { ...item, label: event.target.value } : item,
        ))} /></label>
        {index > 0 && !product?.variants.some((variant) => variant.id === id) &&
          <button className="danger-action" type="button" onClick={() => setVariants(variants.filter((item) => item.id !== id))}>Remove variant</button>}
      </div>)}
      <button className="row-action" type="button" onClick={() => setVariants([...variants, { id: crypto.randomUUID(), label: '' }])}>Add variant</button>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="row-action" type="button" onClick={close}>Cancel</button>
    <button className="primary" type="submit">Save product</button>
  </form>
}
