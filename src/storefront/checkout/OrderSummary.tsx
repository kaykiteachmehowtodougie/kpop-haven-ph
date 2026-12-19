import { ShieldCheck } from 'lucide-react'
import { money } from '../../utils/money'
import { previewRules, voucherDiscount } from '../../features/checkout/preview'
import type { DeliveryQuote } from '../../features/delivery/model'
import { useStorefront } from '../StorefrontContext'

export default function OrderSummary({ delivery }: { delivery?: DeliveryQuote }) {
  const { items, subtotal, fulfillment, voucherState } = useStorefront()
  const discount = voucherDiscount(subtotal, voucherState)
  return (
    <aside className="summary checkout-summary">
      <h2>Your order</h2>
      {items.length === 0 && <p>Your bag is empty.</p>}
      {items.map(({ product, variant, quantity, key, price }) => (
        <div className="mini-item" key={key}>
          <img src={variant.image || product.image} alt="" />
          <span>
            <b>{product.name}</b>
            <small>
              {variant.label} · Qty {quantity}
            </small>
          </span>
          <strong>{money(price * quantity)}</strong>
        </div>
      ))}
      <div>
        <span>Subtotal</span>
        <b>{money(subtotal)}</b>
      </div>
      <div>
        <span>{delivery ? 'Standard shipping' : 'Shipping'}</span>
        <b>{delivery ? money(delivery.standard / 100) : fulfillment === 'pickup' ? 'FREE' : 'Awaiting quote'}</b>
      </div>
      {delivery && <>
        {delivery.waiver > 0 && <div className="discount-line"><span>Standard shipping waiver</span><b>−{money(delivery.waiver / 100)}</b></div>}
        {delivery.heavy > 0 && <div><span>Heavy parcel surcharge</span><b>{money(delivery.heavy / 100)}</b></div>}
        {delivery.oversized > 0 && <div><span>Oversized parcel surcharge</span><b>{money(delivery.oversized / 100)}</b></div>}
      </>}
      {discount > 0 && <div className="discount-line"><span>{previewRules.voucher.code}</span><b>−{money(discount)}</b></div>}
      <div className="summary-total">
        <span>Total</span>
        <b>{delivery ? money(delivery.total / 100) : fulfillment === 'pickup' ? money(subtotal - discount) : '—'}</b>
      </div>
      <small>
        <ShieldCheck size={13} /> Provisional totals · Demo only
      </small>
    </aside>
  )
}
