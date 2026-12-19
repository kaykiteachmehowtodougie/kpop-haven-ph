import type { SupplierCurrency } from '../suppliers/model.ts'
import { convertCentavos, formatCentavos } from '../suppliers/quote-money.ts'
import type { PoLine, PoPolicy, PoVersion } from './model.ts'

export const chargeKeys = ['shipping', 'packaging', 'handling', 'other'] as const
export const chargeLabels = { shipping: 'Shipping', packaging: 'Packaging', handling: 'Handling or combined', other: 'Other quoted costs' }

export function formatQuoted(amount: bigint, currency: SupplierCurrency) {
  if (currency === 'KRW') return 'KRW ' + amount.toLocaleString('en-PH')
  return formatCentavos(amount).replace('PHP', currency)
}

export function lineAmounts(line: PoLine, policy: PoPolicy) {
  const { quote, units } = line
  const scale = quote.currency === 'KRW' ? 100n : 1n
  const original = (amount: string, quantity = 1n) => convertCentavos(amount, '1', quantity) / scale
  const php = (amount: string, quantity = 1n) => convertCentavos(amount, quote.fx.rate, quantity, policy.rounding)
  return {
    merchandise: original(quote.unitPrice, units),
    phpMerchandise: php(quote.unitPrice, units),
    charges: chargeKeys.map(key => {
      const amount = quote[key]
      return { key, amount: amount ? original(amount) : undefined, php: amount ? php(amount) : undefined }
    }),
  }
}

export function poTotals(version: PoVersion) {
  let merchandise = 0n
  let quoted = 0n
  let php = 0n
  let missing = 0
  for (const line of version.lines) {
    const amounts = lineAmounts(line, version.policy)
    merchandise += amounts.merchandise
    quoted += amounts.merchandise
    php += amounts.phpMerchandise
    for (const charge of amounts.charges) {
      quoted += charge.amount ?? 0n
      php += charge.php ?? 0n
      if (charge.amount === undefined) missing++
    }
  }
  return { merchandise, quoted, php, missing, estimate: missing === 0 ? php : undefined }
}
