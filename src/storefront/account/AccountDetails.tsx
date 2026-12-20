import { Heart } from 'lucide-react'
import { Link } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import ProductCard from '../components/ProductCard'
import { useStorefront } from '../StorefrontContext'
import { ConnectedAddresses, ConnectedProfile } from './ConnectedAccount'
import { useAuth } from '../../services/auth-context'
import CatalogStatus from '../components/CatalogStatus'
import Button from '../components/Button'

export function AccountProfile() {
  const { access } = useAuth()
  usePageTitle('My profile')
  return access?.customerId
    ? <ConnectedProfile key={access.customerId} customerId={access.customerId} /> : <p role="status">Profile unavailable.</p>
}

export function AccountAddresses() {
  const { access } = useAuth()
  usePageTitle('Saved addresses')
  return access?.customerId
    ? <ConnectedAddresses key={access.customerId} customerId={access.customerId} /> : <p role="status">Saved addresses unavailable.</p>
}

export function AccountWishlist() {
  usePageTitle('Wishlist')
  const { wishlist, products, catalogStatus, catalogStale, removeUnavailableWishlist } = useStorefront()
  const saved = products.filter((product) => wishlist.includes(product.id))
  const unavailable = catalogStatus === 'ready' && !catalogStale ? wishlist.length - saved.length : 0

  if (!wishlist.length) {
    return (
      <div className="account-section">
        <span><Heart aria-hidden="true" /></span>
        <h2>Your wishlist</h2>
        <p>Use the hearts in the shop to save products during this visit.</p>
        <Link className="btn" to="/shop">Browse the shop</Link>
      </div>
    )
  }

  return (
    <>
      <h2>Your wishlist</h2>
      <p>Saved for this visit.</p>
      <CatalogStatus />
      {unavailable > 0 && <p role="status">{unavailable} saved {unavailable === 1 ? 'product is' : 'products are'} unavailable.{' '}
        <Button variant="ghost" onClick={removeUnavailableWishlist}>Remove unavailable products</Button></p>}
      <div className="product-grid shop-grid wishlist-grid">
        {saved.map((product) => <ProductCard key={product.id} product={product} />)}
      </div>
    </>
  )
}
