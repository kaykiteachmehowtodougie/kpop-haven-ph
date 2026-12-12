import { Heart, Plus, X } from 'lucide-react'
import { Link } from 'react-router'
import type { Product } from '../../features/catalog/products'
import { money } from '../../utils/money'
import { useStorefront } from '../StorefrontContext'
import Button from './Button'

export default function ProductCard({ product }: { product: Product }) {
  const { add, wishlist, toggleWishlist } = useStorefront()
  const saved = wishlist.includes(product.id)
  const path = '/products/' + product.id
  return (
    <article className="product-card">
      <Link className="product-image" to={path}>
        <img src={product.connected && !product.gallery?.length ? product.variants[0].image || product.image : product.image}
          alt={product.gallery?.[0]?.alt || product.name} loading="lazy" />
        {product.badge && <span className={'badge ' + (product.stock === 0 && !product.preorder ? 'sold' : '')}>{product.badge}</span>}
      </Link>
      <button className="wish" type="button" aria-label={'Save ' + product.name + ' to wishlist'} aria-pressed={saved}
        onClick={() => toggleWishlist(product.id)}><Heart size={17} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" /></button>
      <div className="product-copy">
        <span>{product.artist} · {product.category}</span>
        <Link to={path}>{product.name}</Link>
        <div>
          <strong>{money(product.price)}</strong>
          {product.oldPrice && <del>{money(product.oldPrice)}</del>}
          <Button variant="icon" icon={product.stock ? Plus : X} disabled={!product.stock}
            aria-label={'Quick add ' + product.name} onClick={() => add(product)} />
        </div>
      </div>
    </article>
  )
}
