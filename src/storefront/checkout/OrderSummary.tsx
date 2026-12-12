import { ShieldCheck } from 'lucide-react'
import { money } from '../../utils/money'
import { previewRules, shippingQuote, voucherDiscount } from '../../features/checkout/preview'
import { useStorefront } from '../StorefrontContext'

export default function OrderSummary() {
  const { items, subtotal, fulfillment, voucherState } = useStorefront()
  const shipping = shippingQuote(subtotal, fulfillment)
  const discount = voucherDiscount(subtotal, voucherState)
  return (
    <aside className="summary checkout-summary">
      <h2>Your order</h2>
      {items.length === 0 && <p>Your bag is empty.</p>}
      {items.map(({ product, variant, quantity, key }) => (
        <div className="mini-item" key={key}>
          <img src={variant.image || product.image} alt="" />
          <span>
            <b>{product.name}</b>
            <small>
              {variant.label} · Qty {quantity}
            </small>
          </span>
          <strong>{money(product.price * quantity)}</strong>
        </div>
      ))}
      <div>
        <span>Subtotal</span>
        <b>{money(subtotal)}</b>
      </div>
      <div>
        <span>Shipping</span>
        <b>{items.length ? (shipping ? money(shipping) : 'FREE') : '—'}</b>
      </div>
      {discount > 0 && <div className="discount-line"><span>{previewRules.voucher.code}</span><b>−{money(discount)}</b></div>}
      <div className="summary-total">
        <span>Total</span>
        <b>{money(items.length ? subtotal - discount + shipping : 0)}</b>
      </div>
      <small>
        <ShieldCheck size={13} /> Provisional totals · Demo only
      </small>
    </aside>
  )
}
