import { useState } from 'react'
import { useAdmin } from '../context'
import { setStock } from '../metrics'
import type { AdminProduct, Branch, StockRow } from '../model'
import { auditFixtureAction } from '../security-audit/events'

export default function StockControl({ product, branch, balances }: { product: AdminProduct; branch: Branch; balances?: StockRow[] }) {
  const { setInventory, availableBranches } = useAdmin()
  const [selected, setSelected] = useState(product.variants[0].id)
  const target = { productId: product.id, branch, variantId: selected }
  const units = balances?.find((row) => row.variantId === selected)?.quantity ?? 0

  function adjust(delta: number) {
    const allowed = availableBranches.includes(branch) && units + delta >= 0
    auditFixtureAction('Inventory adjustment', allowed, 'DEMO-STOCK-' + product.id, allowed ? 'fixture-review' : 'scope', { before: [units], after: [units + delta] })
    if (!allowed) return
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
