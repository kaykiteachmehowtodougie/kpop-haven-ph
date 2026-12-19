import { money } from '../../utils/money'
import { chartBuckets, type Period } from '../metrics'
import type { Order } from '../model'

export default function SalesChart({ orders, period, today }: { orders: Order[]; period: Period; today: string }) {
  const buckets = chartBuckets(orders, period, today)
  const max = Math.max(1, ...buckets.map((bucket) => bucket.total))
  if (!buckets.some((bucket) => bucket.total > 0)) return <p className="empty">No sales in this period.</p>

  return <>
    <div className="admin-chart" aria-hidden="true">
      {buckets.map(({ date, label, total }, index) => <div className="chart-column" key={date} title={date + ': ' + money(total)}>
        {buckets.length <= 12 && total > 0 && <small className="chart-value">{money(total)}</small>}
        <div className="chart-bar" style={{ height: (total / max * 80) + '%' }} />
        <small>{buckets.length <= 12 || index % 5 === 0 ? label : '\u00a0'}</small>
      </div>)}
    </div>
    <details className="chart-alternative">
      <summary>View chart data</summary>
      <ul tabIndex={0} aria-label="Sales chart data">{buckets.map(({ date, total }) => <li key={date}>{date} · {money(total)}</li>)}</ul>
    </details>
  </>
}
