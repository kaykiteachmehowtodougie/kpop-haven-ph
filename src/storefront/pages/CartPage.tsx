import { ArrowLeft, ArrowRight, CircleAlert, Heart, Minus, Plus, ShieldCheck, ShoppingBag, TicketPercent, Trash2, User } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { money } from '../../utils/money'
import { usePageTitle } from '../../hooks/usePageTitle'
import { appMode } from '../../services/supabase'
import { useAuth } from '../../services/auth-context'
import { useStorefront } from '../StorefrontContext'
import Button from '../components/Button'
import { previewRules, voucherDiscount } from '../../features/checkout/preview'
import Empty from '../components/Empty'

export default function CartPage() {
  usePageTitle('Shopping bag')
  const navigate = useNavigate()
  const { access } = useAuth()
  const { bag, items, subtotal, count, update, voucher, setVoucher, voucherState, applyVoucher, wishlist, toggleWishlist,
    bagBusy, bagError, bagReview, reviewError, retryBag, catalogStatus, retryCatalog, catalogError } = useStorefront()
  const connected = appMode === 'connected'
  const discount = connected ? 0 : voucherDiscount(subtotal, voucherState)
  const reviewByVariant = new Map((bagReview ?? []).map((row) => [row.variant_id, row]))
  const activeSubtotal = connected ? items.reduce((sum, line) => {
    const review = reviewByVariant.get(line.variantId)
    return sum + (review?.availability === 'unavailable' ? 0 : (review?.price_centavos ?? Math.round(line.price * 100)) * line.quantity)
  }, 0) / 100 : subtotal
  const missing = connected ? bag.filter((line) => !items.some((item) => item.variantId === line.variantId)) : []
  const ready = !connected || Boolean(bagReview && bagReview.length === bag.length && bagReview.every((row) => row.availability === 'available'))
  if (connected && (catalogStatus === 'loading' || (bagBusy && !bag.length))) return <div className="content-section" role="status">Loading your bag…</div>
  if (connected && catalogStatus === 'error') return <div className="content-section" role="alert">{catalogError} <Button onClick={retryCatalog}>Retry catalog</Button></div>
  if (connected && bagError && !bag.length) return <div className="content-section" role="alert">{bagError} <Button onClick={retryBag}>Retry</Button></div>
  if (!count)
    return (
      <div className="cart-page content-section">
        <Empty
          icon={ShoppingBag}
          title="Your bag is waiting"
          text="Fill it with an album, lightstick, or a little something for your bias."
          action="Explore the shop"
          onAction={() => navigate('/shop')}
        />
      </div>
    )
  return (
    <div className="cart-page content-section">
      <div className="page-heading">
        <span className="kicker">Your bag</span>
        <h1>Almost yours</h1>
        <p>{count} item(s) {connected && access?.role === 'customer' ? 'saved to your account.' : 'saved in this browser.'}</p>
      </div>
      <div className="cart-layout">
        <div className="cart-list">
          {connected && (bagError || reviewError) && <p role="alert">{bagError || 'Availability could not be checked.'} <Button variant="ghost" onClick={retryBag}>Check again</Button></p>}
          {items.map((line) => {
            const review = reviewByVariant.get(line.variantId)
            const price = connected && review?.price_centavos != null ? review.price_centavos / 100 : line.price
            return <article className="cart-item" key={line.key}>
              <img src={line.variant.image || line.product.image} alt={line.product.name} />
              <div className="cart-item-copy">
                <span>{line.product.artist}</span>
                <b>{line.product.name}</b>
                <small>Version: {line.variant.label}{connected && ' · ' + money(price) + ' each'}</small>
                {connected && review?.availability === 'sold_out' && <small role="status">Sold out</small>}
                {connected && review?.availability === 'insufficient' && <small role="status">Reduce the quantity. This many units are unavailable at a single branch.</small>}
                {connected && review?.availability === 'unavailable' && <small role="status">This item is unavailable.</small>}
                {connected && review?.price_centavos != null && line.priceAtAdd != null && line.priceAtAdd !== review.price_centavos &&
                  <small role="status">Price updated from {money(line.priceAtAdd / 100)}.</small>}
                <button onClick={() => { if (!wishlist.includes(line.productId)) toggleWishlist(line.productId); update(line, 0) }}>
                  <Heart size={14} /> Move to wishlist
                </button>
              </div>
              <div className="quantity">
                <button aria-label={"Decrease " + line.variant.label + " quantity"} disabled={bagBusy} onClick={() => update(line, line.quantity - 1)}>
                  <Minus size={14} />
                </button>
                <b>{line.quantity}</b>
                <button aria-label={"Increase " + line.variant.label + " quantity"}
                  disabled={bagBusy || (connected && (line.quantity >= 1000 || review?.availability !== 'available')) || !line.product.connected && items.reduce((sum, item) => sum + (item.productId === line.productId ? item.quantity : 0), 0) >= line.product.stock}
                  onClick={() => update(line, line.quantity + 1)}>
                  <Plus size={14} />
                </button>
              </div>
              <strong>{review?.availability === 'unavailable' ? '—' : money(price * line.quantity)}</strong>
              <Button variant="icon" icon={Trash2} aria-label={"Remove " + line.variant.label + " from bag"} onClick={() => update(line, 0)} />
            </article>
          })}
          {missing.map((line) => <article className="cart-item" key={line.variantId}>
            <div className="cart-item-copy"><b>Unavailable item</b><small>Qty {line.quantity}</small></div>
            <Button variant="icon" icon={Trash2} aria-label="Remove unavailable item" disabled={bagBusy} onClick={() => update(line, 0)} />
          </article>)}
          <button className="back-link" onClick={() => navigate('/shop')}>
            <ArrowLeft size={15} /> Continue shopping
          </button>
        </div>
        <aside className="summary">
          <h2>Order summary</h2>
          <div>
            <span>Subtotal</span>
            <b>{money(activeSubtotal)}</b>
          </div>
          <div>
            <span>Shipping</span>
            <b>{!connected && subtotal >= previewRules.freeShippingFrom ? 'FREE' : 'Calculated next'}</b>
          </div>
          {discount > 0 && (
            <div className="discount-line">
              <span>{previewRules.voucher.code}</span>
              <b>−{money(discount)}</b>
            </div>
          )}
          <div className="voucher">
            <span>
              <TicketPercent size={16} /> Voucher code
            </span>
            <div>
              <input
                value={voucher}
                aria-label="Voucher code"
                onChange={(e) => setVoucher(e.target.value)}
                placeholder={connected ? 'Enter voucher code' : 'Try ' + previewRules.voucher.code}
              />
              {!connected && <Button variant="secondary" onClick={applyVoucher}>Apply</Button>}
            </div>
          </div>
          {connected && voucher.trim() && <small>Voucher eligibility is checked at checkout.</small>}
          {!connected && voucherState !== 'idle' && (
            <p className={`voucher-message ${voucherState}`}>
              <CircleAlert size={14} />
              {voucherState === 'valid'
                ? previewRules.voucher.percent + '% sample discount applied.'
                : voucherState === 'expired'
                  ? 'This sample voucher expired on ' + previewRules.voucher.expiredOn + '.'
                  : 'This code is invalid or not eligible.'}
            </p>
          )}
          <div className="summary-total">
            <span>Estimated total</span>
            <b>{money(activeSubtotal - discount)}</b>
          </div>
          <p className="login-note"><User size={15} /> {connected ? 'A verified customer account is required to place an order.' : 'Checkout is open for local preview.'}</p>
          {connected && !ready ? <Button className="full" disabled>Continue to checkout <ArrowRight size={16} /></Button>
            : <Link className="btn full" to="/checkout">Continue to checkout <ArrowRight size={16} /></Link>}
          <small>
            <ShieldCheck size={13} /> {connected ? 'Stock and prices are checked again before placing the order.' : 'Secure demo checkout · No real charge'}
          </small>
        </aside>
      </div>
    </div>
  )
}
