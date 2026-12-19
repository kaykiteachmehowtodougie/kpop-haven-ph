import { ArrowLeft, ArrowRight, Box, Check, Clock3, Heart, Minus, Plus, Search, ShoppingBag, Store, Truck } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import type { Product } from '../../features/catalog/products'
import { previewRules } from '../../features/checkout/preview'
import { money } from '../../utils/money'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useStorefront } from '../StorefrontContext'
import Button from '../components/Button'
import Empty from '../components/Empty'
import CatalogStatus from '../components/CatalogStatus'
import ProductGallery from '../components/ProductGallery'
import { useAuth } from '../../services/auth-context'

function ProductDetails({ product }: { product: Product }) {
  usePageTitle(product.name)
  const navigate = useNavigate()
  const { add, items, bag, bagBusy, bagError, catalogStale, wishlist, toggleWishlist } = useStorefront()
  const { state } = useLocation()
  const { access, previousAccess } = useAuth()
  const accountBag = product.connected && (access ?? previousAccess)?.role === 'customer'
  const [qty, setQty] = useState(1)
  const [variantId, setVariant] = useState(product.variants[0].id)
  const variant = product.variants.find((item) => item.id === variantId) ?? product.variants[0]
  const variantQuantity = bag.find((line) => line.productId === product.id && line.variantId === variant.id)?.quantity ?? 0
  const remaining = product.connected ? (variant.available ? 1000 - variantQuantity : 0)
    : product.stock - items.reduce((sum, line) => sum + (line.productId === product.id ? line.quantity : 0), 0)
  const inStock = product.connected ? variant.available : product.stock > 0
  const oldPrice = product.connected ? variant.oldPrice : product.oldPrice
  const [added, setAdded] = useState(false)
  const selectedImage = variant.image || product.image
  const variantGallery = variant.gallery ?? []
  const variantPaths = new Set(variantGallery.map((image) => image.path))
  const gallery = [...variantGallery, ...(product.gallery ?? []).filter((image) => !variantPaths.has(image.path))]
  const primary = gallery[0] ?? { id: 'cover', path: '', url: selectedImage, alt: product.name }
  const backToShop = typeof state?.shopSearch === 'string' && state.shopSearch.startsWith('?') ? '/shop' + state.shopSearch : '/shop'
  const selectedQuantity = Math.min(qty, Math.max(1, remaining))
  const buyingUnavailable = remaining < 1 || bagBusy || catalogStale
  function selectVariant(id: string) {
    setVariant(id)
    setQty(1)
    setAdded(false)
  }
  return (
    <div className="detail-page content-section">
      <Link className="breadcrumb" to={backToShop}>
        <ArrowLeft size={15} /> Back to shop
      </Link>
      <CatalogStatus />
      <div className="detail-grid">
        {product.connected ? <ProductGallery key={variant.id} images={[primary, ...gallery.slice(1)]}
          name={product.name} badge={product.badge} /> : <div className="gallery">
          <div className="thumbs">
            {product.variants.map((item) => (
              <button
                key={item.id}
                className={variant.id === item.id ? 'active' : ''}
                aria-pressed={variant.id === item.id}
                onClick={() => selectVariant(item.id)}
              >
                <img src={item.image || product.image} alt={`${item.label} version`} />
              </button>
            ))}
          </div>
          <div className="main-image">
            <img src={selectedImage} alt={`${product.name} — ${variant.label}`} />
            {product.badge && <span className="badge">{product.badge}</span>}
          </div>
        </div>}
        <div className="detail-copy">
          <span className="kicker">
            {product.artist} · {product.category}
          </span>
          <h1>{product.name}</h1>
          {!product.connected && <div className="review">
            ★★★★★ <span>4.9 · 128 sample reviews</span>
          </div>}
          <div className="detail-price" aria-live="polite">
            <strong>{money(variant.price ?? product.price)}</strong>
            {oldPrice != null && <del>{money(oldPrice)}</del>}
          </div>
          <p>{product.description}</p>
          {product.preorder && (
            <div className="info-box">
              <Clock3 size={18} />
              <span>
                <b>Pre-order item</b>
                <small>{product.connected ? 'Available to browse.' : 'Sample pre-order. Release and cancellation terms are pending approval.'}</small>
              </span>
            </div>
          )}
          {(!product.connected || product.variants.length > 1) && <fieldset>
            <legend>
              Choose version <b>{variant.label}</b>
            </legend>
            <div className="option-row">
              {product.variants.map((x) => (
                <button
                  className={variant.id === x.id ? 'selected' : ''}
                  key={x.id}
                  aria-pressed={variant.id === x.id}
                  onClick={() => selectVariant(x.id)}
                >
                  {x.label}{x.available === false && !product.preorder && ' · Sold out'}
                </button>
              ))}
            </div>
          </fieldset>}
          <div className="stock-row">
            <span className={inStock ? 'in-stock' : 'out-stock'}>
              {catalogStale ? 'Availability unconfirmed' : inStock ? product.connected ? 'In stock' : `${product.stock <= 5 ? 'Only ' : ''}${product.stock} in sample stock`
                : product.connected && product.preorder ? 'Display only' : 'Currently unavailable'}
            </span>
            {(variant.sku || product.sku) && <span>SKU {variant.sku || product.sku}</span>}
            <Button variant="icon" icon={Heart} className="detail-wishlist" aria-label={`Save ${product.name} to wishlist`} aria-pressed={wishlist.includes(product.id)}
              onClick={() => toggleWishlist(product.id)} />
          </div>
          <div className="buy-row">
            <div className="quantity">
              <button type="button" aria-label="Decrease quantity" disabled={buyingUnavailable || selectedQuantity <= 1} onClick={() => setQty(selectedQuantity - 1)}>
                <Minus size={15} />
              </button>
              <b>{selectedQuantity}</b>
              <button
                type="button" onClick={() => setQty(selectedQuantity + 1)}
                aria-label="Increase quantity" disabled={buyingUnavailable || remaining <= selectedQuantity}
              >
                <Plus size={15} />
              </button>
            </div>
            <Button
              variant="secondary"
              disabled={buyingUnavailable}
              onClick={() => {
                setAdded(add(product, selectedQuantity, variant.id))
              }}
            >
              <ShoppingBag size={17} />
              {catalogStale ? 'Availability unconfirmed' : inStock ? remaining ? 'Add to bag' : 'In bag' : product.connected && product.preorder ? 'Pre-order' : 'Sold out'}
            </Button>
            <Button disabled={buyingUnavailable} onClick={() => setAdded(add(product, selectedQuantity, variant.id, () => navigate('/checkout')))}>
              Buy now <ArrowRight size={16} />
            </Button>
          </div>
          {added && (accountBag && bagBusy ? <p role="status">Updating your bag…</p>
            : accountBag && bagError ? <p role="alert">{bagError}</p>
            : <div className="success-note" role="status">
              <Check size={16} /> Added to your bag.{' '}
              <button onClick={() => navigate('/cart')}>View bag</button>
            </div>)}
          <div className="perks">
            <span>
              <Truck />
              <b>
                {product.connected ? <>Delivery<small><Link to="/help">Shipping information</Link></small></>
                  : <>Delivery preview<small>Check location and fees at checkout</small></>}
              </b>
            </span>
            <span>
              <Box />
              <b>
                Extra-safe packing<small>For albums & lightsticks</small>
              </b>
            </span>
            <span>
              <Store />
              <b>
                {product.connected ? <>Store pickup<small><Link to="/help">Pickup information</Link></small></>
                  : <>Free store pickup<small>Ready in {previewRules.pickupEstimate}</small></>}
              </b>
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
export default function ProductPage() {
  const { productId } = useParams()
  const { products, catalogStatus, catalogStale } = useStorefront()
  const product = products.find((item) => item.id === productId || item.slug === productId)
  if (catalogStatus !== 'ready' || (!product && catalogStale)) return <div className="content-section"><CatalogStatus /></div>
  return product ? <ProductDetails key={product.id} product={product} /> : <ProductUnavailable />
}

function ProductUnavailable() {
  usePageTitle('Product unavailable')
  const navigate = useNavigate()
  return <div className="content-section product-unavailable"><h1>Product unavailable</h1>
    <Empty icon={Search} title="We could not find this product" text="Browse the shop to see available listings." action="Back to shop" onAction={() => navigate('/shop')} />
  </div>
}
