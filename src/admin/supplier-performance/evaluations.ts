import type { ReportRow } from '../../features/support/analytics.ts'
import type { PoActor } from '../purchase-orders/model.ts'
import { isDay } from '../shipments/model.ts'
import { canManageSuppliers } from '../suppliers/model.ts'
import type { Analytics, Filters, Scorecard } from './analytics.ts'
import { percent } from './operations.ts'

export const criteria = ['Delivery reliability', 'Physical fulfillment', 'Inspection acceptance', 'Quote competitiveness', 'Documentation completeness'] as const
export type Criterion = typeof criteria[number]
export type Weights = Record<Criterion, number>
export const initialWeights: Weights = { 'Delivery reliability': 1, 'Physical fulfillment': 1, 'Inspection acceptance': 1,
  'Quote competitiveness': 0, 'Documentation completeness': 0 }
export type Measure = { criterion: Criterion; value?: number; numerator: string; denominator: string; samples: number; excluded: string }
export type EvaluationInput = { supplierId: string; strengths: string; weaknesses: string; references: string; recommendations: string; outcome: string }
export const reviewOutcomes = ['Recorded for review', 'Follow-up planned', 'Reviewed by Administrator'] as const
export type Evaluation = Readonly<EvaluationInput & { id: string; supplier: string; filters: Filters; weights: Weights; measures: Measure[];
  at: string; actor: string; score?: number; rows: ReportRow[] }>
export const validWeights = (weights: Weights) => criteria.every(key => Number.isInteger(weights[key]) && weights[key] >= 0 && weights[key] <= 100) &&
  criteria.some(key => weights[key] > 0)
export function filterIssue(filters: Filters, today: string) {
  return !isDay(filters.through) || filters.through > today || (filters.from && (!isDay(filters.from) || filters.from > filters.through))
    ? 'Choose a valid Manila period ending on or before today.' : ''
}

export function scoreMeasures(card: Scorecard, groups: Analytics['quote']['groups'], variant: string): Measure[] {
  const { delivery, fulfillment, quality, documents } = card
  const group = groups.find(item => item.key === variant)
  const localQuote = group?.eligible.find(row => row.quote.supplierId === card.supplier.id)
  const competitors = new Set(group?.eligible.map(row => row.quote.supplierId)).size
  const priceEligible = localQuote && localQuote.unit > 0n && group?.low !== undefined && competitors >= 2
  return [
    { criterion: 'Delivery reliability', value: delivery.rate, numerator: String(delivery.onTime), denominator: String(delivery.eligible),
      samples: delivery.eligible, excluded: String(delivery.excluded) },
    { criterion: 'Physical fulfillment', value: fulfillment.rate, numerator: String(fulfillment.physical), denominator: String(fulfillment.approved),
      samples: fulfillment.rows.length, excluded: String(fulfillment.total - fulfillment.rows.length) },
    { criterion: 'Inspection acceptance', value: quality.acceptance, numerator: String(quality.accepted), denominator: String(quality.completed),
      samples: Number(quality.completed), excluded: String(quality.excluded) },
    { criterion: 'Quote competitiveness', value: priceEligible ? percent(group.low!, localQuote.unit) : undefined,
      numerator: priceEligible ? String(group.low) : '—', denominator: priceEligible ? String(localQuote.unit) : '—',
      samples: competitors, excluded: variant ? String((group?.history.length ?? 0) - (group?.eligible.length ?? 0)) : 'Select an exact variant' },
    { criterion: 'Documentation completeness', value: documents.rate, numerator: String(documents.complete), denominator: String(documents.possible),
      samples: documents.possible, excluded: 'Independent verification unavailable' },
  ]
}

export function weightedScore(measures: readonly Measure[], weights: Weights) {
  if (!validWeights(weights)) return undefined
  const included = measures.filter(row => weights[row.criterion] > 0)
  if (!included.length || included.some(row => row.value === undefined)) return undefined
  return included.reduce((total, row) => total + row.value! * weights[row.criterion], 0) / included.reduce((total, row) => total + weights[row.criterion], 0)
}

export function recordEvaluation(history: readonly Evaluation[], input: EvaluationInput, details: Pick<Evaluation, 'id' | 'at' | 'filters' | 'weights' | 'measures' | 'rows'>,
  card: Scorecard, actor: PoActor | undefined, today: string) {
  if (!actor || !canManageSuppliers(actor)) return { error: 'Verified Administrator access is required.' } as const
  if (history.some(row => row.id === details.id) || card.supplier.id !== input.supplierId || filterIssue(details.filters, today) ||
    !validWeights(details.weights) || !input.references.trim() || !reviewOutcomes.some(value => value === input.outcome)) {
    return { error: 'Select a valid supplier, period, criteria, supporting references and review outcome.' } as const
  }
  const evaluation: Evaluation = structuredClone({ ...input, ...details, supplier: card.supplier.tradingName || card.supplier.legalName,
    actor: actor.name, score: weightedScore(details.measures, details.weights) })
  return { history: [...history, evaluation], evaluation }
}

export function periodStart(today: string, kind: string) {
  if (kind === 'Monthly') return today.slice(0, 7) + '-01'
  if (kind === 'Annual') return today.slice(0, 4) + '-01-01'
  if (kind === 'Quarterly') {
    const month = Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1
    return today.slice(0, 4) + '-' + String(month).padStart(2, '0') + '-01'
  }
  return ''
}
