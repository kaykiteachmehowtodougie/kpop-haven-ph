import { ShieldCheck } from 'lucide-react'
import type { CheckoutQuote } from '../../services/checkout'
import { money } from '../../utils/money'
import { useStorefront } from '../StorefrontContext'

export default function ConnectedCheckoutSummary({ quote }: { quote?: CheckoutQuote }) {
  const { items, subtotal } = useStorefront()
  const quoted = new Map(quote?.cart.map((item) => [item.variant_id, item]))
  const display = (centavos: number) => money(centavos / 100)
  return <aside className="summary checkout-summary" aria-label="Order summary">
    <h2>Your order</h2>
    {items.map((line) => {
      const item = quoted.get(line.variantId)
      return <div className="mini-item" key={line.key}>
        <img src={line.variant.image || line.product.image} alt="" />
        <span><b>{item?.name ?? line.product.name}</b><small>{item?.label ?? line.variant.label} · Qty {line.quantity}</small></span>
        <strong>{item ? display(item.quantity * item.price_centavos) : money(line.price * line.quantity)}</strong>
      </div>
    })}
    <div><span>Subtotal</span><b>{quote ? display(quote.subtotal) : money(subtotal)}</b></div>
    {quote?.voucher_snapshot && <div className="discount-line">
      <span>{quote.voucher_snapshot.code}</span><b>{quote.discount ? '−' + display(quote.discount) : 'Free shipping'}</b>
    </div>}
    <div><span>Shipping</span><b>{quote ? (quote.shipping ? display(quote.shipping) : 'FREE') : 'Calculated at review'}</b></div>
    {quote && <div><span>Branch</span><b>{quote.branch_name}</b></div>}
    <div className="summary-total"><span>Total</span><b>{quote ? display(quote.subtotal - quote.discount + quote.shipping) : '—'}</b></div>
    <small><ShieldCheck size={13} /> Supabase development checkout</small>
  </aside>
}
