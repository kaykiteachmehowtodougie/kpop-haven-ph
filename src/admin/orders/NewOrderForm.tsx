import { useState, type FormEvent } from 'react'
import { money } from '../../utils/money'
import { useAdmin } from '../context'
import { makeOrderLine } from '../demo'
import { lineTotal, manilaToday } from '../metrics'
import { fulfillmentStatuses, paymentStatuses, type Branch, type Order, type OrderLine } from '../model'

export default function NewOrderForm({ close, saved }: { close: () => void; saved: (order: Order) => void }) {
  const { customers, products, stock, availableBranches } = useAdmin()
  const [branch, setBranch] = useState<Branch>(availableBranches[0] ?? 'Silay')
  const [productId, setProductId] = useState('')
  const [variantId, setVariantId] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [lines, setLines] = useState<OrderLine[]>([])
  const [error, setError] = useState('')
  const product = products.find(({ id }) => id === productId)

  function available(id: string, variant: string) {
    return stock.find((row) => row.productId === id && row.variantId === variant && row.branch === branch)?.quantity ?? 0
  }

  function addLine() {
    const next = product && makeOrderLine(product, variantId, Number(quantity))
    if (!next) { setError('Choose a product, variant and whole quantity of at least 1.'); return }
    const matches = (line: OrderLine) => line.productId === next.productId && line.variantId === next.variantId
    const existing = lines.find(matches)
    const totalQuantity = (existing?.quantity ?? 0) + next.quantity
    if (totalQuantity > available(next.productId, next.variantId)) { setError('This quantity exceeds the sample branch stock.'); return }
    setLines(existing ? lines.map((line) => matches(line) ? { ...line, quantity: totalQuantity } : line) : [...lines, next])
    setError('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!lines.length || lines.some((line) => line.quantity > available(line.productId, line.variantId))) {
      setError('Add lines within the sample quantities for this branch.')
      return
    }
    const form = new FormData(event.currentTarget)
    const customer = customers.find(({ id }) => id === form.get('customer'))
    saved({
      id: 'KPH-DEMO-' + crypto.randomUUID().slice(0, 8).toUpperCase(), date: manilaToday(),
      customerId: customer?.id ?? null, customer: customer?.name ?? 'Walk-in customer', branch,
      fulfillment: form.get('fulfillment') as Order['fulfillment'], status: form.get('status') as Order['status'],
      payment: form.get('payment') as Order['payment'], method: String(form.get('method')) + ' · demo', lines,
    })
  }

  return <form className="add-form panel admin-form" aria-label="New sample order" onSubmit={submit}>
    <p className="sample-label">Sample orders are saved for this visit. Stock levels stay the same.</p>
    <label>Customer<select name="customer"><option value="">Walk-in customer</option>
      {customers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select></label>
    <label>Branch<select value={branch} onChange={(event) => { setBranch(event.target.value as Branch); setLines([]); setError('') }}>
      {availableBranches.map((name) => <option key={name}>{name}</option>)}
    </select></label>
    <label>Fulfillment method<select name="fulfillment"><option>Branch sale</option><option>Delivery</option><option>Pickup</option></select></label>
    <label>Fulfillment status<select name="status">{fulfillmentStatuses.slice(0, -1).map((value) => <option key={value}>{value}</option>)}</select></label>
    <label>Payment status<select name="payment" defaultValue="Paid">{paymentStatuses.map((value) => <option key={value}>{value}</option>)}</select></label>
    <label>Payment method<select name="method"><option>Cash</option><option>GCash</option><option>Maya</option><option>Bank transfer</option></select></label>
    <label>Product<select value={productId} onChange={(event) => {
      const next = products.find(({ id }) => id === event.target.value)
      setProductId(event.target.value); setVariantId(next?.variants[0].id ?? '')
    }}><option value="">Select product</option>{products.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
    <label>Variant<select value={variantId} onChange={(event) => setVariantId(event.target.value)}>
      {!product && <option value="">Select a product first</option>}
      {product?.variants.map(({ id, label }) => <option key={id} value={id}>{label} ({available(product.id, id)} left)</option>)}
    </select></label>
    <label>Quantity<input type="number" min="1" step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
    <button className="row-action" type="button" onClick={addLine}>Add item</button>
    {lines.map((line) => <div className="span-row" key={line.productId + ':' + line.variantId}>
      <strong>{line.quantity} × {line.name} · {line.variant}</strong>{' '}
      <button className="danger-action" type="button" onClick={() => setLines(lines.filter((item) => item !== line))}>Remove item</button>
    </div>)}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="span-row"><strong>Total: {money(lines.reduce((sum, line) => sum + lineTotal(line), 0))}</strong></div>
    <button type="button" className="row-action" onClick={close}>Close form</button>
    <button className="primary" type="submit" disabled={!lines.length}>Save order</button>
  </form>
}
