import { branches, type Branch } from '../../admin/model.ts'
import { checkVoucher, shippingQuote, voucherDiscount, type Fulfillment } from '../checkout/preview.ts'

export const walletOwners = [
  { id: 'fixture-payment-owner', name: 'Demo Customer A' },
  { id: 'different-fixture-owner', name: 'Demo Customer B' },
] as const

export const walletLabels = {
  issuance: 'Credit issued', reservation: 'Credit reserved', release: 'Reservation released',
  consumption: 'Reserved credit consumed', restoration: 'Eligible credit restored',
  'corrective-credit': 'Corrective credit', 'corrective-debit': 'Corrective debit',
} as const
export type WalletKind = keyof typeof walletLabels
export type CheckoutOption = 'standard' | 'large'
const merchandise = { standard: 1200, large: 2600 } as const
export type QuoteRequest = { branch: Branch; fulfillment: Fulfillment; basket: CheckoutOption; voucher: string; credit: number }

export function walletMoney(value: number) {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Enter a positive credit amount in whole centavos.')
  return value
}

export function walletQuote(input: QuoteRequest, available: number) {
  if (!branches.includes(input.branch) || !Object.hasOwn(merchandise, input.basket)
    || (input.fulfillment !== 'delivery' && input.fulfillment !== 'pickup')) throw new Error('Choose a fictional branch, basket and fulfillment method.')
  const code = input.voucher.trim().toUpperCase()
  const status = code ? checkVoucher(code) : 'idle'
  if (status === 'expired' || status === 'invalid') throw new Error(status === 'expired' ? 'This fictional voucher has expired.' : 'Use one eligible fictional voucher.')
  const subtotal = merchandise[input.basket]
  const freight = shippingQuote(subtotal, input.fulfillment)
  const discount = voucherDiscount(subtotal, status)
  const total = (subtotal - discount + freight) * 100
  if (input.credit !== 0) walletMoney(input.credit)
  if (input.credit > total || input.credit > available) throw new Error('Applied credit cannot exceed the available credit or order total.')
  return {
    branch: input.branch, fulfillment: input.fulfillment, basket: input.basket, voucher: code,
    merchandise: subtotal * 100, shipping: freight * 100, discount: discount * 100, total,
    wallet: input.credit, externalDue: total - input.credit,
  }
}

export type WalletQuote = ReturnType<typeof walletQuote>
export type PricedWalletQuote = Omit<WalletQuote, 'basket'>
export type CreditSource = { id: string; order: string; owner: string; amount: number; kind: 'refund' | 'overpayment' }
export type Adjustment = { kind: 'corrective-credit' | 'corrective-debit'; amount: number; reason: string; evidence: string; confirmed: boolean }
export type CheckoutRecord = { id: string; quote: PricedWalletQuote; state: 'reserved' | 'released' | 'consumed' | 'restored' }
export type WalletEntry = {
  id: string; kind: WalletKind; amount: number; walletChange: number; reservedChange: number
  running: number; runningReserved: number; at: string; actor: string; related: string
  reason?: string; evidence?: string; source?: CreditSource['kind']; sourceId?: string; consentAt?: string
}
