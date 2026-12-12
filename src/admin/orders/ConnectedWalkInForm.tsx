import { useRef, useState } from 'react'
import { checkoutError, orderingUnavailable, readWalkInAvailability } from '../../services/checkout'
import { orderClient } from '../../services/orders'
import { useAdmin } from '../context'
import type { Branch } from '../model'
import { useReport } from '../reports/report-api'

type Line = { variant_id: string; quantity: number; label: string }

export default function ConnectedWalkInForm({ close, saved }: { close: () => void; saved: (id: string) => void }) {
  const { catalog, products, stock, availableBranches, refreshCatalog } = useAdmin()
  const [branch, setBranch] = useState<Branch | ''>(availableBranches[0] ?? '')
  const [variant, setVariant] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [lines, setLines] = useState<Line[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<{ key: string; fingerprint: string }>(undefined)
  const locked = useRef(false)
  const availability = useReport(readWalkInAvailability)
  const variants = products.filter((product) => product.published && !product.preorder)
    .flatMap((product) => product.variants.filter((item) => item.sellable !== false).map((item) => ({
      id: item.id, label: product.name + ' · ' + item.label,
      available: stock.find((row) => row.variantId === item.id && row.branch === branch)?.quantity ?? 0,
    }))).filter((item) => item.available > 0)

  function add() {
    const choice = variants.find((item) => item.id === variant)
    const requested = Number(quantity)
    const existing = lines.find((line) => line.variant_id === variant)
    const combined = (existing?.quantity ?? 0) + requested
    if (!choice || !Number.isInteger(requested) || requested < 1 || combined > choice.available) {
      setError('Choose a variant and a whole quantity within branch stock.')
      return
    }
    setError('')
    setLines([...lines.filter((line) => line.variant_id !== variant), { variant_id: variant, quantity: combined, label: choice.label }])
  }

  if (!availability.data?.placement_allowed) return <section className="panel add-form" aria-label="New branch order">
    {availability.error ? <p role="alert">Could not check ordering availability. <button type="button" onClick={availability.retry}>Retry</button></p>
      : <p role="status">{availability.data ? orderingUnavailable(availability.data.environment) : 'Checking ordering availability…'}</p>}
    <button type="button" className="row-action" onClick={close}>Close form</button>
  </section>
  const testing = availability.data.environment !== 'production'

  return <form className="add-form panel admin-form" aria-label="New branch order" onSubmit={async (event) => {
    event.preventDefault()
    const branchId = branch ? catalog?.branchIds[branch] : undefined
    if (locked.current || !branchId || !lines.length) return
    const fields = new FormData(event.currentTarget)
    const name = String(fields.get('customer') ?? '').trim()
    const items = lines.map(({ variant_id, quantity }) => ({ variant_id, quantity }))
    const fingerprint = JSON.stringify([branchId, name, items])
    if (request.current?.fingerprint !== fingerprint) request.current = { key: crypto.randomUUID(), fingerprint }
    locked.current = true
    setBusy(true)
    setError('')
    try {
      const { data, error: failure } = await orderClient().rpc('place_order', {
        p_key: request.current.key, p_method: 'pickup', p_payment: 'cash_pickup', p_branch: branchId,
        p_contact: { name }, p_lines: items, p_walk_in: true,
      })
      if (failure || !data) {
        if (failure?.code === '42501') availability.retry()
        throw failure
      }
      refreshCatalog()
      saved(data)
    } catch (failure) { setError(checkoutError(failure, 'Could not save the branch order. Try again.')) }
    finally { locked.current = false; setBusy(false) }
  }}>
    <p className="span-row">Record a {testing ? 'fictional ' : ''}walk-in pickup. Cash collection is recorded separately when the order is ready.</p>
    <label>Customer name<input name="customer" defaultValue={testing ? 'Fictional walk-in' : ''} required disabled={busy} /></label>
    <label>Branch<select value={branch} disabled={busy} onChange={(event) => {
      setBranch(event.target.value as Branch); setLines([]); setVariant(''); setError('')
    }}>{availableBranches.map((name) => <option key={name}>{name}</option>)}</select></label>
    <label>Variant<select value={variant} disabled={busy} onChange={(event) => setVariant(event.target.value)}>
      <option value="">Choose variant</option>{variants.map((item) => <option key={item.id} value={item.id}>{item.label} ({item.available} left)</option>)}
    </select></label>
    <label>Quantity<input type="number" min="1" step="1" value={quantity} disabled={busy} onChange={(event) => setQuantity(event.target.value)} /></label>
    <button className="row-action" type="button" disabled={busy} onClick={add}>Add item</button>
    {lines.map((line) => <div className="span-row" key={line.variant_id}>
      <strong>{line.quantity} × {line.label}</strong>{' '}
      <button className="danger-action" type="button" disabled={busy}
        onClick={() => setLines(lines.filter((item) => item.variant_id !== line.variant_id))}>Remove item</button>
    </div>)}
    {error && <p className="form-error span-row" role="alert">{error}</p>}
    <button type="button" className="row-action" onClick={close} disabled={busy}>Close form</button>
    <button className="primary" type="submit" disabled={busy || !lines.length}>{busy ? 'Saving…' : 'Save order'}</button>
  </form>
}
