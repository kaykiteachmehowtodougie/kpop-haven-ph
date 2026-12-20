import Skeleton from '../components/Skeleton'
import { useEffect, useState } from 'react'
import { orderDate } from '../../features/orders/orderRules'
import type { Database } from '../../services/database.types'
import { supabase } from '../../services/supabase'
import ReportTable from './ReportTable'

type Movement = Database['public']['Functions']['read_inventory_report_movements']['Returns'][number]
const pageSize = 50

export default function InventoryMovements({ branchId, dataset }: { branchId?: string; dataset: string }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState<{ branchId?: string; cursor: Movement }>()
  const cursor = page?.branchId === branchId ? page?.cursor : undefined
  const [result, setResult] = useState<{ key: string; rows?: Movement[] }>()
  const [retry, setRetry] = useState(0)
  const invalid = Boolean(from && to && from > to)
  const key = JSON.stringify([branchId, from, to, cursor?.id, retry])
  const current = result?.key === key ? result : undefined
  useEffect(() => {
    if (invalid || !supabase) return
    const controller = new AbortController()
    void supabase.rpc('read_inventory_report_movements', {
      p_branch: branchId, p_from: from || undefined, p_to: to || undefined,
      p_before_at: cursor?.created_at ?? undefined, p_before_id: cursor?.id ?? undefined,
    }).abortSignal(controller.signal).then(({ data, error }) => {
      if (!controller.signal.aborted) setResult({ key, rows: error ? undefined : data ?? [] })
    }, () => { if (!controller.signal.aborted) setResult({ key }) })
    return () => controller.abort()
  }, [branchId, cursor, from, invalid, key, to])

  const rows = current?.rows?.slice(0, pageSize)
  return <>
    <section className="product-filter-bar panel" aria-label="Stock movement date filters">
      <label><span>Movements from</span><input type="date" value={from} onChange={(event) => {
        setPage(undefined)
        setFrom(event.target.value)
      }} /></label>
      <label><span>Movements to</span><input type="date" value={to} onChange={(event) => {
        setPage(undefined)
        setTo(event.target.value)
      }} /></label>
      {invalid && <p role="status">Choose a start date on or before the end date.</p>}
    </section>
    {!invalid && !current && <Skeleton label="Loading stock movements…" />}
    {current && !rows && <p role="alert">Could not load stock movements. <button type="button" onClick={() => setRetry(retry + 1)}>Retry</button></p>}
    {rows && <>
      <ReportTable title="Stock movements" file="stock-movements-page" dataset={dataset} pageOnly
        columns={['Manila date and time', 'Branch', 'Product', 'Variant', 'SKU', 'Movement', 'On-hand change', 'Reserved change']}
        rows={rows.map((row) => [row.created_at ? orderDate(row.created_at) : '', row.branch ?? '', row.product ?? '',
          row.variant ?? '', row.sku ?? '', row.movement ?? '', row.on_hand_delta ?? 0, row.reserved_delta ?? 0])} />
      {cursor && <button type="button" className="row-action" onClick={() => setPage(undefined)}>Latest movements</button>}
      {current?.rows && current.rows.length > pageSize && <button type="button" className="row-action" onClick={() => {
        const last = rows.at(-1)
        if (last) setPage({ branchId, cursor: last })
      }}>Older movements</button>}
    </>}
  </>
}
