import { useState, type ReactNode } from 'react'
import { money } from '../../utils/money'
import { PanelHead } from '../components/Workspace'

export type Point = { label: string; value: number }

// onBack is set while a chart is narrowed to one item; it returns the chart to the wider view.
function Back({ title, onBack }: { title: string; onBack?: () => void }): ReactNode {
  return onBack && <button type="button" className="row-action" aria-label={'Back: ' + title} onClick={onBack}>← Back</button>
}

// One series per chart, so one colour and no legend. The tables below hold the same numbers.
export function BarChart({ title, description, points, format = money, selected, onSelect, onBack }: {
  title: string; description?: string; points: Point[]; format?: (value: number) => string
  selected?: string; onSelect?: (label: string) => void; onBack?: () => void
}) {
  const max = Math.max(1, ...points.map((point) => Math.abs(point.value)))
  return <article className="panel report-chart">
    <PanelHead title={title} description={description}><Back title={title} onBack={onBack} /></PanelHead>
    {!points.length ? <p className="empty">No data for this selection.</p> : <ul>
      {points.map(({ label, value }) => {
        const row = <>
          <span>{label}</span>
          <i aria-hidden="true"><b className={value < 0 ? 'negative' : undefined} style={{ width: `${Math.abs(value) / max * 100}%` }} /></i>
          <strong>{format(value)}</strong>
        </>
        return <li key={label} title={`${label}: ${format(value)}`}>
          {onSelect ? <button type="button" className="chart-row" aria-pressed={selected === label} onClick={() => onSelect(label)}>{row}</button>
            : <div className="chart-row">{row}</div>}
        </li>
      })}
    </ul>}
  </article>
}

const monthName = new Intl.DateTimeFormat('en-PH', { month: 'short', year: '2-digit', timeZone: 'UTC' })
const dayName = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const short = new Intl.NumberFormat('en-PH', { notation: 'compact', maximumFractionDigits: 1 })

/** Totals per month or day; periods with no activity are drawn as zero. */
export function TrendChart({ title, trend, grain, onSelect, onBack }: {
  title: string; trend: { bucket: string; net_collections: number }[]; grain: 'day' | 'month'
  onSelect: (period: string) => void; onBack?: () => void
}) {
  const [active, setActive] = useState<number>()
  const size = grain === 'day' ? 10 : 7
  const totals = new Map(trend.map((row) => [row.bucket.slice(0, size), row.net_collections / 100]))
  const periods: (Point & { key: string })[] = []
  const keys = [...totals.keys()].sort()
  const day = (key: string) => new Date((key.length === 7 ? key + '-01' : key) + 'T00:00:00Z')
  if (keys.length) for (const date = day(keys[0]); date.toISOString().slice(0, size) <= keys[keys.length - 1];) {
    const key = date.toISOString().slice(0, size)
    periods.push({ key, label: (grain === 'day' ? dayName : monthName).format(date), value: totals.get(key) ?? 0 })
    if (grain === 'day') date.setUTCDate(date.getUTCDate() + 1)
    else date.setUTCMonth(date.getUTCMonth() + 1)
  }
  const max = Math.max(1, ...periods.map((period) => Math.abs(period.value)))
  const current = active === undefined ? undefined : periods[active]
  const every = periods.length <= 12 ? 1 : Math.ceil(periods.length / 8)
  return <article className="panel report-chart">
    <PanelHead title={title} description={grain === 'day' ? 'Net collections per day. Click a day to filter to it.'
      : 'Net collections per month. Click a month to see its days.'}><Back title={title} onBack={onBack} /></PanelHead>
    {!periods.length ? <p className="empty">No data for this selection.</p> : <div className="month-chart" onMouseLeave={() => setActive(undefined)}>
      <span className="month-max">₱{short.format(max)}</span>
      <span className="chart-readout" role="status">{current ? `${current.label} · ${money(current.value)}` : '\u00a0'}</span>
      <ol>{periods.map(({ key, label, value }, index) => <li key={key}>
        <button type="button" aria-label={`${label}: ${money(value)}`} title={`${label}: ${money(value)}`} onClick={() => onSelect(key)}
          onMouseEnter={() => setActive(index)} onFocus={() => setActive(index)} onBlur={() => setActive(undefined)}>
          <b className={value < 0 ? 'negative' : undefined} style={{ height: `${Math.abs(value) / max * 100}%` }} />
        </button>
        <small aria-hidden="true">{index % every === 0 ? label : ''}</small>
      </li>)}</ol>
    </div>}
  </article>
}
