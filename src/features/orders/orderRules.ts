import type { Fulfillment, OrderDetail, PaymentMethod } from '../../services/orders'

export const electronicMethods = ['gcash', 'maya', 'bank_transfer'] as const
export function isElectronic(method: PaymentMethod): method is (typeof electronicMethods)[number] {
  return electronicMethods.some((value) => value === method)
}

export function paymentLabel(method: PaymentMethod) {
  return { gcash: 'GCash', maya: 'Maya', bank_transfer: 'Bank transfer', cod: 'Cash on delivery', cash_pickup: 'Cash on pickup' }[method]
}

export function orderStatus(value: string) {
  return value.replaceAll('_', ' ').replace(/^./, (first) => first.toUpperCase())
}

export function orderDate(value: string) {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(value))
}

export function nextFulfillment(order: OrderDetail): Fulfillment | undefined {
  switch (order.fulfillment) {
    case 'placed': return isElectronic(order.payment_method) && order.payment !== 'paid' ? undefined : 'processing'
    case 'processing': return 'packed'
    case 'packed': return order.method === 'delivery' ? 'shipped' : 'ready_for_pickup'
    case 'shipped':
    case 'ready_for_pickup': return order.payment === 'paid' ? 'completed' : undefined
  }
}

export function canSettleCash(order: OrderDetail) {
  return order.payment === 'unpaid' && (order.payment_method === 'cod' && order.fulfillment === 'shipped'
    || order.payment_method === 'cash_pickup' && order.fulfillment === 'ready_for_pickup')
}

export function canSubmitProof(order: OrderDetail, now = Date.now()) {
  return isElectronic(order.payment_method) && order.fulfillment === 'placed'
    && (order.payment === 'unpaid' || order.payment === 'failed')
    && order.deadline != null && Date.parse(order.deadline) > now
}

export function amountInCentavos(value: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim())
  const amount = match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : NaN
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Enter a peso amount with up to two decimal places.')
  return amount
}

export function refundableBalance(receipt: OrderDetail['receipts'][number], refunds: OrderDetail['refunds']) {
  const committed = refunds.filter((refund) => refund.receipt_id === receipt.id && refund.state !== 'declined')
    .reduce((total, refund) => total + refund.amount_centavos, 0)
  return Math.max(0, receipt.amount_centavos - committed)
}

export function paymentInstructions(method: (typeof electronicMethods)[number]) {
  return {
    gcash: import.meta.env.VITE_DEV_GCASH_INSTRUCTIONS || 'Use your fictional GCash proof and a test transaction reference.',
    maya: import.meta.env.VITE_DEV_MAYA_INSTRUCTIONS || 'Use your fictional Maya proof and a test transaction reference.',
    bank_transfer: import.meta.env.VITE_DEV_BANK_INSTRUCTIONS || 'Use your fictional bank transfer proof and a test transaction reference.',
  }[method]
}
