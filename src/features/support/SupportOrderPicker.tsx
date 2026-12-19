import { useState } from 'react'
import type { SupportOrder } from './operators.ts'
import { ticketDate } from './tickets.ts'

export function SupportOrderPicker({ rows, value, onChange }: { rows: readonly SupportOrder[]; value: string; onChange: (value: string) => void }) {
  const [query, setQuery] = useState('')
  const search = query.trim().toUpperCase()
  const filtered = rows.filter(row => row.reference.includes(search) || row.reference === value)
  if (!rows.length) return <p>No verified customer orders are available to link.</p>
  return <div className="support-field">
    <label>Find order by reference<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
    <label>Related order (optional)<select value={value} onChange={event => onChange(event.target.value)}>
      <option value="">No associated order</option>
      {filtered.map(row => <option key={row.reference} value={row.reference}>{row.reference} · {ticketDate(row.date)} · {row.status} · {row.products}</option>)}
    </select></label>
    {!filtered.length && <p role="status">No matching references.</p>}
  </div>
}
