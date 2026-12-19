import { useEffect, useRef, useState, type FormEvent } from 'react'
import { DataTable, Dialog } from '../components/Workspace'
import { useAdmin } from '../context'
import type { AdminProduct, Branch, StockRow } from '../model'
import { adjustInventory, readInventoryHistory, type Movement } from './catalog-api'

const dateTime = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' })
const pageSize = 50

function History({ branchId, variantId }: { branchId: string; variantId: string }) {
  const [page, setPage] = useState(0)
  const [result, setResult] = useState<{ page: number; rows: Movement[] }>()
  const [error, setError] = useState<{ page: number; message: string }>()
  const [retry, retryHistory] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void readInventoryHistory(branchId, variantId, page * pageSize, controller.signal).then(
      (rows) => { if (!controller.signal.aborted) { setResult({ page, rows }); setError(undefined) } },
      (failure: Error) => { if (!controller.signal.aborted) setError({ page, message: failure.message }) },
    )
    return () => controller.abort()
  }, [branchId, variantId, page, retry])
  const rows = result?.page === page ? result.rows : undefined
  return <>
    {error?.page === page && <p className="form-error" role="alert">{error.message} <button className="row-action" type="button"
      onClick={() => { setError(undefined); retryHistory((value) => value + 1) }}>Retry history</button></p>}
    <DataTable label="Stock movement history" columns={['Date (Manila)', 'Reason', 'On-hand change', 'Reserved change']}
      empty={rows?.length ? undefined : error?.page === page ? 'History unavailable.' : rows ? 'No movements on this page.' : 'Loading history…'}>
      {rows?.slice(0, pageSize).map((item) => <tr key={item.id}>
        <td>{item.created_at ? dateTime.format(new Date(item.created_at)) : ''}</td><td>{item.reason}</td>
        <td>{item.on_hand_delta}</td><td>{item.reserved_delta}</td>
      </tr>)}
    </DataTable>
    <div className="dialog-actions">
      <button className="row-action" type="button" disabled={!page || !rows} onClick={() => setPage(page - 1)}>Previous</button>
      <button className="row-action" type="button" disabled={!rows || rows.length <= pageSize} onClick={() => setPage(page + 1)}>Next</button>
    </div>
  </>
}

export default function ConnectedStockControl({ product, branch, balances }: { product: AdminProduct; branch: Branch; balances?: StockRow[] }) {
  const { catalog, refreshCatalog } = useAdmin()
  const [variantId, setVariant] = useState(product.variants[0]?.id ?? '')
  const [dialog, setDialog] = useState<'adjust' | 'history'>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const saving = useRef(false)
  const previous = useRef<{ signature: string; key: string } | undefined>(undefined)
  const variant = product.variants.find((item) => item.id === variantId) ?? product.variants[0]
  const branchId = catalog?.branchIds[branch]
  if (!variant || !branchId) return <span className="read-only">Stock unavailable</span>
  const row = balances?.find((item) => item.variantId === variant.id)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving.current || !variant || !branchId) return
    const fields = new FormData(event.currentTarget)
    const delta = Number(fields.get('delta'))
    const reason = String(fields.get('reason') ?? '').trim()
    if (!Number.isInteger(delta) || !delta || !reason) {
      setError('Enter a positive or negative whole number and a reason.')
      return
    }
    const signature = JSON.stringify([branchId, variant.id, delta, reason])
    if (previous.current?.signature !== signature) previous.current = { signature, key: crypto.randomUUID() }
    saving.current = true
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await adjustInventory({
        p_branch_id: branchId, p_variant_id: variant.id, p_delta: delta, p_reason: reason,
        p_operation_key: previous.current.key,
      })
      previous.current = undefined
      setMessage('Stock adjustment saved.')
      setDialog(undefined)
      refreshCatalog()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Stock adjustment could not be confirmed.')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return <div className="stock-controls">
    <select aria-label={'Variant for ' + product.name} value={variant.id} onChange={(event) => { setVariant(event.target.value); setMessage('') }}>
      {product.variants.map((item) => <option key={item.id} value={item.id}>{item.label} · {item.sku}</option>)}
    </select>
    <small>{row ? `${row.onHand ?? '—'} on hand · ${row.reserved ?? '—'} reserved · ${row.quantity} available` : 'No balance recorded for this variant.'}</small>
    <div className="table-actions">
      {!product.archived && <button className="row-action" type="button" onClick={() => { setError(''); setMessage(''); setDialog('adjust') }}>Adjust</button>}
      <button className="row-action" type="button" onClick={() => setDialog('history')}>History</button>
    </div>
    {message && <small role="status">{message}</small>}
    {dialog === 'history' && <Dialog title={branch + ' stock history · ' + variant.label} close={() => setDialog(undefined)}>
      <History branchId={branchId} variantId={variant.id} />
      <button className="row-action" type="button" onClick={() => setDialog(undefined)}>Close history</button>
    </Dialog>}
    {dialog === 'adjust' && <Dialog title={branch + ' stock adjustment · ' + variant.label} close={() => { if (!busy) setDialog(undefined) }}>
      <form className="admin-form" onSubmit={submit}>
        <label>Quantity change<input name="delta" type="number" step="1" min="-2147483647" max="2147483647" required disabled={busy} /></label>
        <label>Reason<input name="reason" required disabled={busy} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="row-action" type="button" disabled={busy} onClick={() => setDialog(undefined)}>Cancel</button>
        <button className="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save adjustment'}</button>
      </form>
    </Dialog>}
  </div>
}
