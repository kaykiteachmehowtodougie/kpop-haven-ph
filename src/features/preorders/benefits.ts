import { isDay } from '../../admin/shipments/model.ts'

export const benefitKinds = ['Exclusive photocards', 'Limited inclusions', 'Special merchandise', 'Bundle benefits', 'Early-bird benefits', 'Other'] as const
export const benefitStatuses = ['Draft', 'Available', 'Unavailable'] as const
export const campaignDateFields = [
  ['official', 'Official product release date'],
  ['dispatch', 'Supplier dispatch estimate'],
  ['international', 'International arrival estimate'],
  ['customs', 'Customs clearance estimate'],
  ['branch', 'Branch arrival estimate'],
] as const

export type CampaignDates = Partial<Record<typeof campaignDateFields[number][0], string>>
export type CampaignBenefit = {
  kind: typeof benefitKinds[number]; status: typeof benefitStatuses[number]
  name: string; description: string; eligibility: string; quantity: string; order: number; from: string; through: string
}

export const validCampaignDates = (dates?: CampaignDates) => campaignDateFields.every(([key]) => !dates?.[key] || isDay(dates[key]!))
const instant = (value: string) => Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
const text = (value: string) => typeof value === 'string' && value.trim().length > 0 && value.length <= 300

export function normalizeBenefits(rows: readonly CampaignBenefit[], opens: string, closes: string, cap: bigint) {
  if (!Array.isArray(rows) || rows.length > 20 || new Set(rows.map(row => row?.order)).size !== rows.length) return
  for (const row of rows) {
    if (!row || !benefitKinds.includes(row.kind) || !benefitStatuses.includes(row.status) ||
      !text(row.name) || !text(row.description) || !text(row.eligibility) ||
      !Number.isInteger(row.order) || row.order < 1 || row.order > 999 ||
      !instant(row.from) || !instant(row.through) || row.from < opens || row.from >= row.through || row.through > closes ||
      (row.quantity ? !/^[1-9]\d{0,7}$/.test(row.quantity) || BigInt(row.quantity) > cap : row.status === 'Available')) return
  }
  return rows.map(row => ({ ...row, name: row.name.trim(), description: row.description.trim(), eligibility: row.eligibility.trim() }))
    .sort((left, right) => left.order - right.order)
}
