import { chargeKeys } from '../purchase-orders/money.ts'
import type { ChangeIdentity } from '../shipments/model.ts'
import type { SupplierCurrency } from '../suppliers/model.ts'
import { convertCentavos, validMoney } from '../suppliers/quote-money.ts'
import type { Rate } from '../suppliers/quotation.ts'
import type { MoneySnapshot } from './model.ts'

export type ChargeCategory = typeof chargeKeys[number]
export const sum = <T>(items: readonly T[], value: (item: T) => bigint) => items.reduce((total, item) => total + value(item), 0n)
export const minimum = (left: bigint, right: bigint) => left < right ? left : right
export const minorAmount = (value: string, currency: SupplierCurrency, positive = true) =>
  validMoney(value, currency, positive) ? convertCentavos(value, '1') / (currency === 'KRW' ? 100n : 1n) : undefined
export function originalDecimal(value: bigint, currency: SupplierCurrency) {
  return currency === 'KRW' ? String(value) : String(value / 100n) + '.' + String(value % 100n).padStart(2, '0')
}
export function snapshotMoney(amount: bigint, fx: Rate): MoneySnapshot {
  return { amount, currency: fx.base, fx: structuredClone(fx), php: convertCentavos(originalDecimal(amount, fx.base), fx.rate), rounding: 'half-up' }
}
export function findRate(rates: readonly Rate[], currency: SupplierCurrency, id: string, day: string, entry: ChangeIdentity) {
  if (id && id !== 'identity-php') return rates.find(rate => rate.id === id && rate.base === currency && rate.target === 'PHP' && rate.effectiveOn <= day)
  if (currency !== 'PHP') return undefined
  return { id: 'identity-php', base: 'PHP', rate: '1', target: 'PHP', effectiveOn: day, recordedAt: entry.at, actor: entry.actor,
    source: 'PHP identity', evidence: 'Same-currency comparison', status: 'Active' } satisfies Rate
}
