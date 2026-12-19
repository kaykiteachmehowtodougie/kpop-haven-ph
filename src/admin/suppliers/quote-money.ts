import type { SupplierCurrency } from './model.ts'

// Keep the entered amounts as decimal text and compute centavos with integers.
function decimal(value: string) {
  const [whole, fraction = ''] = value.split('.')
  return { coefficient: BigInt(whole + fraction), divisor: 10n ** BigInt(fraction.length) }
}

export function validMoney(value: string, currency: SupplierCurrency, positive = false) {
  const shape = currency === 'KRW' ? /^\d{1,10}$/ : /^\d{1,10}(?:\.\d{1,2})?$/
  return shape.test(value) && (!positive || decimal(value).coefficient > 0n)
}

export const validRate = (value: string) =>
  /^\d{1,8}(?:\.\d{1,10})?$/.test(value) && decimal(value).coefficient > 0n

export function convertCentavos(amount: string, rate: string, units = 1n, rounding: 'half-up' | 'half-even' = 'half-up') {
  const price = decimal(amount)
  const fx = decimal(rate)
  const numerator = price.coefficient * fx.coefficient * units * 100n
  const denominator = price.divisor * fx.divisor
  const whole = numerator / denominator
  const remainder = (numerator % denominator) * 2n
  return remainder > denominator || (remainder === denominator && (rounding === 'half-up' || whole % 2n === 1n))
    ? whole + 1n : whole
}

export function formatCentavos(cents: bigint) {
  return 'PHP ' + (cents / 100n).toLocaleString('en-PH') + '.' + (cents % 100n).toString().padStart(2, '0')
}
