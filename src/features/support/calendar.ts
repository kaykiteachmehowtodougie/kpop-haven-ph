const dayMs = 86_400_000
const manilaOffset = 8 * 60 * 60 * 1000

export function manilaDay(value: string | Date) {
  return new Date(new Date(value).getTime() + manilaOffset).toISOString().slice(0, 10)
}

export function manilaStart(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  const date = new Date(day + 'T00:00:00+08:00')
  return Number.isFinite(date.getTime()) && manilaDay(date) === day ? date : null
}

export function manilaDaysBetween(earlier: string | Date, later: string | Date) {
  return (Date.parse(manilaDay(later)) - Date.parse(manilaDay(earlier))) / dayMs
}

export type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly'
export function reportPeriodKey(value: string, period: ReportPeriod) {
  const day = manilaDay(value)
  if (period === 'daily') return day
  if (period === 'monthly') return day.slice(0, 7)
  if (period === 'yearly') return day.slice(0, 4)
  const utc = new Date(day + 'T00:00:00Z')
  const daysSinceMonday = (utc.getUTCDay() + 6) % 7
  return new Date(utc.getTime() - daysSinceMonday * dayMs).toISOString().slice(0, 10)
}
