import { branches, type Branch, type Order, type OrderLine, type StockRow } from './model.ts'

export const periods = ['Last 7 days', 'Last 30 days', 'This year', 'All time'] as const
export type Period = (typeof periods)[number]
export const lowStockThreshold = 5

export function manilaToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

export function shiftDay(day: string, offset: number) {
  const date = new Date(day + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

export function displayDate(day: string) {
  return new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(day + 'T00:00:00Z'))
}

export function lineTotal(line: OrderLine) {
  return Math.round(line.price * 100) * line.quantity / 100
}

export function orderTotal(order: Order) {
  return order.lines.reduce((total, line) => total + Math.round(lineTotal(line) * 100), 0) / 100
}

export function displayStatus(order: Order) {
  return order.status === 'Pending' && order.payment === 'Paid' ? 'Paid' : order.status
}

export function needsAction(order: Order) {
  return order.status !== 'Shipped' && order.status !== 'Cancelled'
}

export function saleOrders(orders: Order[], from = '', to = '', branch = 'All') {
  return orders.filter((order) =>
    !['Pending', 'Cancelled'].includes(displayStatus(order)) &&
    (!from || order.date >= from) && (!to || order.date <= to) &&
    (branch === 'All' || (order.branch ?? 'Unassigned') === branch),
  )
}

export function periodStart(period: Period, today: string) {
  if (period === 'This year') return today.slice(0, 4) + '-01-01'
  if (period === 'All time') return ''
  return shiftDay(today, period === 'Last 7 days' ? -6 : -29)
}

export function chartBuckets(orders: Order[], period: Period, today: string) {
  const daily = period === 'Last 7 days' || period === 'Last 30 days'
  const year = today.slice(0, 4)
  const count = period === 'Last 7 days' ? 7 : 30
  const keys = daily
    ? Array.from({ length: count }, (_, index) => shiftDay(today, index + 1 - count))
    : period === 'This year'
      ? Array.from({ length: Number(today.slice(5, 7)) }, (_, index) => year + '-' + String(index + 1).padStart(2, '0'))
      : [...new Set(orders.map((order) => order.date.slice(0, 7)))].sort()
  return keys.map((date) => ({
    date,
    label: daily ? date.slice(5) : date,
    total: orders.filter((order) => order.date.startsWith(date)).reduce((sum, order) => sum + orderTotal(order), 0),
  }))
}

export function productStock(stock: StockRow[], productId: string, branch?: Branch) {
  return stock.reduce((sum, row) => sum + (row.productId === productId && (!branch || row.branch === branch) ? row.quantity : 0), 0)
}

export function stockByProduct(stock: StockRow[], branch?: Branch) {
  const products = new Map<string, { total: number; rows: StockRow[] }>()
  for (const row of stock) {
    if (branch && row.branch !== branch) continue
    const balance = products.get(row.productId)
    if (balance) {
      balance.total += row.quantity
      balance.rows.push(row)
    } else {
      products.set(row.productId, { total: row.quantity, rows: [row] })
    }
  }
  return products
}

export function setStock(stock: StockRow[], target: Omit<StockRow, 'quantity'>, quantity: number) {
  if (!Number.isSafeInteger(quantity) || quantity < 0 || !branches.includes(target.branch)) return stock
  const matches = (row: StockRow) => row.productId === target.productId && row.variantId === target.variantId && row.branch === target.branch
  if (stock.some(matches)) return stock.map((row) => matches(row) ? { ...row, quantity } : row)
  return [...stock, { ...target, quantity }]
}

export function rankLines(orders: Order[], nameFor: (line: OrderLine) => string) {
  const entries = new Map<string, { units: number; value: number }>()
  for (const line of orders.flatMap((order) => order.lines)) {
    const name = nameFor(line)
    const current = entries.get(name) ?? { units: 0, value: 0 }
    entries.set(name, { units: current.units + line.quantity, value: current.value + lineTotal(line) })
  }
  return [...entries].sort((a, b) => b[1].units - a[1].units || b[1].value - a[1].value)
    .map(([name, totals]) => [name, totals.units, totals.value])
}
