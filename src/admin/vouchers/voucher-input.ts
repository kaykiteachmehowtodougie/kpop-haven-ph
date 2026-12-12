import { amountInCentavos } from '../../features/orders/orderRules.ts'
import type { VoucherSaveArgs } from '../../services/supabase'

export type VoucherInput = VoucherSaveArgs
export type VoucherKind = VoucherInput['p_kind']

export const voucherKinds = { percentage: 'Percent', fixed: 'Fixed amount', free_shipping: 'Free shipping' } as const
const manilaOffsetMs = 8 * 60 * 60 * 1000

export function manilaVoucherInput(instant: string) {
  const localTime = new Date(Date.parse(instant) + manilaOffsetMs)
  return Number.isFinite(localTime.getTime()) ? localTime.toISOString().slice(0, 19) : ''
}

function voucherDate(value: string, saved?: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) throw new Error('Enter a start and expiry in Philippine time.')
  const localTime = value.length === 16 ? value + ':00' : value
  const parsed = new Date(localTime + '+08:00')
  if (!Number.isFinite(parsed.getTime()) || manilaVoucherInput(parsed.toISOString()) !== localTime) {
    throw new Error('Enter a valid start and expiry in Philippine time.')
  }
  return saved && manilaVoucherInput(saved) === localTime ? saved : parsed.toISOString()
}

function optionalCap(value: string) {
  if (!value) return null
  const count = Number(value)
  if (!/^\d+$/.test(value) || !Number.isInteger(count) || count < 1 || count > 2147483647) {
    throw new Error('Enter positive whole-number use limits or leave them blank for unlimited.')
  }
  return count
}

export function parseVoucherForm(data: FormData, current?: {
  id: string; starts_at: string; expires_at: string; maximum_uses: number | null; reserved: number; redeemed: number
}): VoucherInput {
  const value = (name: string) => String(data.get(name) ?? '').trim()
  const code = value('code').toUpperCase()
  if (!code) throw new Error('Enter a voucher code.')
  const kind = value('kind') as VoucherKind
  if (!Object.hasOwn(voucherKinds, kind)) throw new Error('Choose a discount type.')
  const amount = kind === 'free_shipping' ? 0 : amountInCentavos(value('amount'))
  if (kind === 'percentage' && (amount < 1 || amount > 10000)) throw new Error('Enter a percentage from 0.01 to 100.')
  if (kind === 'fixed' && amount < 1) throw new Error('Enter a fixed discount greater than ₱0.')
  const starts = voucherDate(value('starts'), current?.starts_at)
  const expires = voucherDate(value('expires'), current?.expires_at)
  if (Date.parse(expires) <= Date.parse(starts)) throw new Error('Expiry must be after the start.')
  const max = optionalCap(value('maximum'))
  if (current && max !== null && max !== current.maximum_uses && max < current.reserved + current.redeemed) {
    throw new Error('Maximum uses cannot be below reserved and redeemed uses.')
  }
  return { p_voucher: current?.id ?? null, p_code: code, p_kind: kind, p_amount: amount,
    p_minimum: amountInCentavos(value('minimum')), p_starts: starts, p_expires: expires, p_max: max,
    p_per_customer: optionalCap(value('per_customer')), p_categories: data.getAll('category').map(String),
    p_enabled: value('enabled') === 'enabled' }
}
