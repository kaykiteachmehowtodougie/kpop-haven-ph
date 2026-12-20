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
  // Shares only make sense when every bar adds to the same whole.
  const total = points.every((point) => point.value >= 0) ? points.reduce((sum, point) => sum + point.value, 0) : 0
  return <article className="panel report-chart">
    <PanelHead title={title} description={description}><Back title={title} onBack={onBack} /></PanelHead>
    {!points.length ? <p className="empty">No data for this selection.</p> : <ul>
      {points.map(({ label, value }, index) => {
        const share = total ? Math.round(value / total * 100) : undefined
        const row = <>
          <span><em>{index + 1}</em>{label}</span>
          <i aria-hidden="true"><b className={value < 0 ? 'negative' : undefined} style={{ width: `${Math.abs(value) / max * 100}%` }} /></i>
          <strong>{format(value)}{share !== undefined && points.length > 1 && <small>{share}%</small>}</strong>
        </>
        return <li key={label} title={`${label}: ${format(value)}`}>
          {onSelect ? <button type="button" className="chart-row" aria-pressed={selected === label} onClick={() => onSelect(label)}>{row}</button>
            : <div className="chart-row">{row}</div>}
        </li>
      })}
    </ul>}
    {total > 0 && points.length > 1 && <p className="chart-total">Total shown <strong>{format(total)}</strong></p>}
  </article>
}

const monthName = new Intl.DateTimeFormat('en-PH', { month: 'short', year: 'numeric', timeZone: 'UTC' })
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
  const values = periods.map((period) => period.value)
  const total = values.reduce((sum, value) => sum + value, 0)
  const average = periods.length ? total / periods.length : 0
  const best = periods.reduce<typeof periods[number] | undefined>((top, period) => !top || period.value > top.value ? period : top, undefined)
  const last = periods[periods.length - 1]
  const previous = periods[periods.length - 2]
  const change = previous && previous.value > 0 ? Math.round((last.value - previous.value) / previous.value * 100) : undefined
  const max = niceMax(Math.max(1, ...values.map(Math.abs)))
  const current = active === undefined ? undefined : periods[active]
  const unit = grain === 'day' ? 'day' : 'month'
  return <article className="panel report-chart">
    <PanelHead title={title} description={grain === 'day' ? 'Net collections per day. Click a day to filter to it.'
      : 'Net collections per month. Click a month to see its days.'}><Back title={title} onBack={onBack} /></PanelHead>
    {!periods.length ? <p className="empty">No data for this selection.</p> : <>
      <dl className="trend-summary">
        <div><dt>Total</dt><dd>{money(total)}</dd></div>
        <div><dt>Average per {unit}</dt><dd>{money(Math.round(average))}</dd></div>
        <div><dt>Best {unit}</dt><dd>{money(best!.value)}<small>{best!.label}</small></dd></div>
        <div><dt>{last.label} vs {unit} before</dt><dd className={change === undefined ? undefined : change < 0 ? 'down' : 'up'}>
          {change === undefined ? '—' : (change < 0 ? '▼ ' : '▲ ') + Math.abs(change) + '%'}<small>{money(last.value)}</small></dd></div>
      </dl>
      <p className="chart-readout" role="status">{current ? `${current.label}: ${money(current.value)}` : 'Point at a bar to see its amount.'}</p>
      <div className="trend-chart" onMouseLeave={() => setActive(undefined)}>
        <div className="trend-axis" aria-hidden="true">{[4, 3, 2, 1, 0].map((step) => <span key={step}>₱{short.format(max * step / 4)}</span>)}</div>
        {/* The newest period is the one read first, so long ranges open scrolled to the end. */}
        <div className="trend-scroll" ref={(node) => { if (node && !node.dataset.placed) { node.dataset.placed = 'true'; requestAnimationFrame(() => { node.scrollLeft = node.scrollWidth }) } }}>
          <div className="trend-plot" style={{ minWidth: periods.length * 58 }}>
            <div className="trend-grid" aria-hidden="true">{[4, 3, 2, 1, 0].map((step) => <i key={step} />)}
              {average > 0 && <u style={{ bottom: `${average / max * 100}%` }}><em>Average</em></u>}
            </div>
            <ol>{periods.map(({ key, label, value }, index) => <li key={key}>
              <button type="button" aria-label={`${label}: ${money(value)}`} onClick={() => onSelect(key)}
                onMouseEnter={() => setActive(index)} onFocus={() => setActive(index)} onBlur={() => setActive(undefined)}>
                <b className={value < 0 ? 'negative' : key === best!.key ? 'best' : undefined} style={{ height: `${Math.abs(value) / max * 100}%` }}>
                  {value !== 0 && <span>{short.format(value)}</span>}
                </b>
              </button>
              <small aria-hidden="true">{label}</small>
            </li>)}</ol>
          </div>
        </div>
      </div>
    </>}
  </article>
}

// Rounds the top of the axis up to a number that splits into four readable steps.
function niceMax(value: number) {
  const unit = 10 ** Math.floor(Math.log10(value))
  return [1, 2, 4, 6, 8, 10].map((step) => step * unit).find((step) => step >= value)!
}
