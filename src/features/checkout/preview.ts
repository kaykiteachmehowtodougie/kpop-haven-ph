export type Fulfillment = 'delivery' | 'pickup'
export type VoucherState = 'idle' | 'valid' | 'invalid' | 'expired'
export type CheckoutDetails = {
  name: string
  phone: string
  street: string
  barangay: string
  city: string
  province: string
  postal: string
  courier: string
  branch: string
  date: string
  notes: string
}

export const previewRules = {
  shippingFee: 180,
  freeShippingFrom: 2500,
  codLimit: 3000,
  voucher: { code: 'HAVEN10', percent: 10, expiredCode: 'OLDERA', expiredOn: 'Jan 31' },
  pickupBranches: ['Quezon City', 'Makati', 'Cebu City'],
  deliveryEstimate: '3–7 business days',
  pickupEstimate: '1–2 days',
  pickupHoldDays: 3,
  claimDays: 3,
  unpaidHours: 24,
} as const

export const blankDetails: CheckoutDetails = {
  name: '', phone: '', street: '', barangay: '', city: '', province: '', postal: '',
  courier: '', branch: '', date: '', notes: '',
}

export function shippingQuote(subtotal: number, fulfillment: Fulfillment) {
  return fulfillment === 'pickup' || subtotal >= previewRules.freeShippingFrom ? 0 : previewRules.shippingFee
}

export function checkVoucher(code: string): VoucherState {
  const normalized = code.trim().toUpperCase()
  if (normalized === previewRules.voucher.code) return 'valid'
  if (normalized === previewRules.voucher.expiredCode) return 'expired'
  return 'invalid'
}

export function voucherDiscount(subtotal: number, status: VoucherState) {
  return status === 'valid' ? Math.round(subtotal * previewRules.voucher.percent / 100) : 0
}
