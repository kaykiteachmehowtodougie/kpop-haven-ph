import { useState } from 'react'
import { useAdmin } from '../context'
import { setStock } from '../metrics'
import type { AdminProduct, Branch } from '../model'

export default function StockControl({ product, branch }: { product: AdminProduct; branch: Branch }) {
  const { stock, setInventory } = useAdmin()
  const [selected, setSelected] = useState(product.variants[0].id)
  const target = { productId: product.id, branch, variantId: selected }
  const units = stock.find((row) => row.productId === product.id && row.branch === branch && row.variantId === selected)?.quantity ?? 0

  function adjust(delta: number) {
    setInventory((rows) => {
      const current = rows.find((row) => row.productId === product.id && row.branch === branch && row.variantId === selected)?.quantity ?? 0
      return setStock(rows, target, current + delta)
    })
  }

  return <div className="stock-controls">
    {product.variants.length > 1 && <select aria-label={'Variant for ' + product.name} value={selected} onChange={(event) => setSelected(event.target.value)}>
      {product.variants.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
    </select>}
    <div className="stock-control">
      <button type="button" disabled={units === 0} aria-label={'Decrease stock for ' + product.name} onClick={() => adjust(-1)}>−</button>
      <strong aria-label="Selected variant quantity">{units}</strong>
      <button type="button" aria-label={'Increase stock for ' + product.name} onClick={() => adjust(1)}>+</button>
    </div>
  </div>
}
