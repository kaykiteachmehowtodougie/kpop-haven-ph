import { Link } from 'react-router'
import { useState, type FormEvent } from 'react'
import type { SupplierProduct } from './model'

export function ProcurementLinks() {
  return <nav className="supplier-actions" aria-label="Supplier procurement pages">
    <Link className="row-action" to="/admin/suppliers">Supplier directory</Link>
    <Link className="row-action" to="/admin/suppliers/quotations">Quotations</Link>
    <Link className="row-action" to="/admin/suppliers/exchange-rates">Exchange rates</Link>
    <Link className="row-action" to="/admin/suppliers/comparison">Compare supplier quotations</Link>
    <Link className="row-action" to="/admin/purchase-orders">Purchase orders</Link>
  </nav>
}

export function ProductVariantFields({ catalog, productId, variantId, change, filter, namePrefix = '' }: {
  catalog: readonly SupplierProduct[]; productId: string; variantId: string; change: (product: string, variant: string) => void
  filter?: boolean; namePrefix?: string
}) {
  const products = catalog.filter(product => filter || !product.archived)
  const variants = products.find(product => product.id === productId)?.variants ?? []
  return <>
    <label>Product<select name={namePrefix + 'product'} value={productId} onChange={event => change(event.target.value, '')}>
      <option value="">{filter ? 'All products' : 'Select product'}</option>
      {products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}
    </select></label>
    <label>Variant<select name={namePrefix + 'variant'} value={variantId} onChange={event => change(productId, event.target.value)}>
      <option value="">{filter ? 'All variants' : 'Select variant'}</option>
      {variants.map(variant => <option key={variant.id} value={variant.id}>{variant.label}</option>)}
    </select></label>
  </>
}

export function useProcurementForm(save: (payload: FormData) => string | undefined, success: string) {
  const [issue, setIssue] = useState('')
  const [notice, setNotice] = useState('')
  return {
    issue, notice,
    submit(event: FormEvent<HTMLFormElement>) {
      event.preventDefault()
      const failure = save(new FormData(event.currentTarget))
      setIssue(failure ?? '')
      setNotice(failure ? '' : success)
    },
  }
}

export function ProcurementFeedback({ issue, notice }: { issue?: string; notice?: string }) {
  return <div className="supplier-form-tail">
    {issue && <p role="alert" className="supplier-error">{issue}</p>}
    {notice && <p role="status">{notice}</p>}
  </div>
}
