import { ArrowLeft, ArrowRight, Box, Check, Clock3, Minus, Plus, Search, ShoppingBag, Store, Truck } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import type { Product } from '../../features/catalog/products'
import { previewRules } from '../../features/checkout/preview'
import { money } from '../../utils/money'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useStorefront } from '../StorefrontContext'
import Button from '../components/Button'
import Empty from '../components/Empty'
import CatalogStatus from '../components/CatalogStatus'
import ProductGallery from '../components/ProductGallery'

function ProductDetails({ product }: { product: Product }) {
  usePageTitle(product.name)
  const navigate = useNavigate()
  const { add, items } = useStorefront()
  const [qty, setQty] = useState(1)
  const [variantId, setVariant] = useState(product.variants[0].id)
  const variant = product.variants.find((item) => item.id === variantId) ?? product.variants[0]
  const remaining = product.connected ? (variant.available ? Infinity : 0)
    : product.stock - items.reduce((sum, line) => sum + (line.productId === product.id ? line.quantity : 0), 0)
  const inStock = product.connected ? variant.available : product.stock > 0
  const oldPrice = product.connected ? variant.oldPrice : product.oldPrice
  const [added, setAdded] = useState(false)
  const selectedImage = variant.image || product.image
  const variantGallery = variant.gallery ?? []
  const variantPaths = new Set(variantGallery.map((image) => image.path))
  const gallery = [...variantGallery, ...(product.gallery ?? []).filter((image) => !variantPaths.has(image.path))]
  const primary = gallery[0] ?? { id: 'cover', path: '', url: selectedImage, alt: product.name }
  return (
    <div className="detail-page content-section">
      <button className="breadcrumb" onClick={() => navigate('/shop')}>
        <ArrowLeft size={15} /> Back to shop
      </button>
      <div className="detail-grid">
        {product.connected ? <ProductGallery key={variant.id} images={[primary, ...gallery.slice(1)]}
          name={product.name} badge={product.badge} /> : <div className="gallery">
          <div className="thumbs">
            {product.variants.map((item) => (
              <button
                key={item.id}
                className={variant.id === item.id ? 'active' : ''}
                aria-pressed={variant.id === item.id}
                onClick={() => { setVariant(item.id); setAdded(false) }}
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
          <div className="detail-price">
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
                  onClick={() => { setVariant(x.id); setAdded(false) }}
                >
                  {x.label}{x.available === false && !product.preorder && ' · Sold out'}
                </button>
              ))}
            </div>
          </fieldset>}
          <div className="stock-row">
            <span className={inStock ? 'in-stock' : 'out-stock'}>
              {inStock ? product.connected ? 'In stock' : `${product.stock <= 5 ? 'Only ' : ''}${product.stock} in sample stock`
                : product.connected && product.preorder ? 'Display only' : 'Currently unavailable'}
            </span>
            {(variant.sku || product.sku) && <span>SKU {variant.sku || product.sku}</span>}
          </div>
          <div className="buy-row">
            <div className="quantity">
              <button aria-label="Decrease quantity" disabled={qty <= 1} onClick={() => setQty(Math.max(1, qty - 1))}>
                <Minus size={15} />
              </button>
              <b>{Math.min(qty, Math.max(1, remaining))}</b>
              <button
                onClick={() => setQty(Math.min(remaining, qty + 1))}
                aria-label="Increase quantity" disabled={remaining <= qty}
              >
                <Plus size={15} />
              </button>
            </div>
            <Button
              variant="secondary"
              disabled={remaining < 1}
              onClick={() => {
                setAdded(add(product, Math.min(qty, remaining), variant.id))
              }}
            >
              <ShoppingBag size={17} />
              {inStock ? remaining ? 'Add to bag' : 'In bag' : product.connected && product.preorder ? 'Pre-order' : 'Sold out'}
            </Button>
            <Button disabled={remaining < 1} onClick={() => { if (add(product, Math.min(qty, remaining), variant.id)) navigate('/checkout') }}>
              Buy now <ArrowRight size={16} />
            </Button>
          </div>
          {added && (
            <div className="success-note">
              <Check size={16} /> Added to your bag.{' '}
              <button onClick={() => navigate('/cart')}>View bag</button>
            </div>
          )}
          <div className="perks">
            <span>
              <Truck />
              <b>
                Nationwide delivery<small>{previewRules.deliveryEstimate}</small>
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
                Free store pickup<small>Ready in {previewRules.pickupEstimate}</small>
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
  const { products, catalogStatus } = useStorefront()
  const product = products.find((item) => item.id === productId || item.slug === productId)
  if (catalogStatus !== 'ready') return <div className="content-section"><CatalogStatus /></div>
  return product ? <ProductDetails key={product.id} product={product} /> : <ProductUnavailable />
}

function ProductUnavailable() {
  usePageTitle('Product unavailable')
  const navigate = useNavigate()
  return <div className="content-section product-unavailable"><h1>Product unavailable</h1>
    <Empty icon={Search} title="We could not find this product" text="Browse the shop to see available listings." action="Back to shop" onAction={() => navigate('/shop')} />
  </div>
}
