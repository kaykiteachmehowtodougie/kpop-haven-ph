import { useRef, useState } from 'react'
import { Heart, Plus, X } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router'
import type { Product } from '../../features/catalog/products'
import { money } from '../../utils/money'
import { useStorefront } from '../StorefrontContext'
import Button from './Button'
import QuickAddDialog from './QuickAddDialog'
import { flyToBag } from './fly-to-bag'
import { catalogImagePlaceholder } from '../../services/catalog-media'

export default function ProductCard({ product }: { product: Product }) {
  const { add, wishlist, toggleWishlist, bagBusy, catalogStale, canShop } = useStorefront()
  const navigate = useNavigate()
  const saved = wishlist.includes(product.id)
  const path = '/products/' + product.id
  const { pathname, search } = useLocation()
  const state = pathname === '/shop' ? { shopSearch: search } : undefined
  const variant = product.variants[0]
  const picture = useRef<HTMLImageElement>(null)
  const [asking, setAsking] = useState(false)
  const chosen = product.variants.find((item) => item.available !== false) ?? variant
  const variantCover = product.connected && !product.gallery?.length ? variant.image : undefined
  const image = variantCover || product.image
  const alt = variantCover ? variant.gallery?.[0]?.alt || `${product.name} — ${variant.label}` : product.gallery?.[0]?.alt || product.name
  return (
    <article className="product-card">
      <Link className="product-image" to={path} state={state} aria-label={image === catalogImagePlaceholder ? product.name : undefined}>
        <img ref={picture} src={image} alt={image === catalogImagePlaceholder ? '' : alt} loading="lazy" />
        {product.badge && <span className={'badge ' + (product.stock === 0 && !product.preorder ? 'sold' : '')}>{product.badge}</span>}
      </Link>
      <button className="wish" type="button" aria-label={'Save ' + product.name + ' to wishlist'} aria-pressed={saved}
        onClick={() => toggleWishlist(product.id)}><Heart size={17} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" /></button>
      <div className="product-copy">
        <span>{product.artist} · {product.category}</span>
        <Link to={path} state={state}>{product.name}</Link>
        <div>
          <strong>{money(product.price)}</strong>
          {product.oldPrice && <del>{money(product.oldPrice)}</del>}
          <Button variant="icon" icon={product.stock ? Plus : X} disabled={!product.stock || bagBusy || catalogStale}
            aria-label={'Quick add ' + product.name} onClick={() => canShop ? setAsking(true) : navigate('/login?next=' + encodeURIComponent(pathname + search))} />
        </div>
      </div>
      {asking && <QuickAddDialog name={product.name} variant={chosen.label} image={chosen.image || image}
        price={chosen.price ?? product.price} onClose={() => setAsking(false)}
        onAdd={(quantity) => {
          setAsking(false)
          if (add(product, quantity, chosen.id)) flyToBag(picture.current)
        }} />}
    </article>
  )
}
