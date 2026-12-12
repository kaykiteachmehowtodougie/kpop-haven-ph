import { Heart } from 'lucide-react'
import { Link } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import ProductCard from '../components/ProductCard'
import { useStorefront } from '../StorefrontContext'
import AddressBook from './AddressBook'
import ProfileEditor from './ProfileEditor'
import { ConnectedAddresses, ConnectedProfile } from './ConnectedAccount'
import { useAuth } from '../../services/auth-context'

export function AccountProfile() {
  const { mode, access } = useAuth()
  usePageTitle(mode === 'demo' ? 'Profile preview' : 'My profile')
  const { profile, setProfile } = useStorefront()
  if (mode !== 'demo') return access?.customerId
    ? <ConnectedProfile key={access.customerId} customerId={access.customerId} /> : null
  return <ProfileEditor profile={profile} onSave={setProfile} />
}

export function AccountAddresses() {
  const { mode, access } = useAuth()
  usePageTitle(mode === 'demo' ? 'Address book preview' : 'Saved addresses')
  const { addresses, setAddresses } = useStorefront()
  if (mode !== 'demo') return access?.customerId
    ? <ConnectedAddresses key={access.customerId} customerId={access.customerId} /> : null
  return <AddressBook addresses={addresses} onSave={(next) => {
    setAddresses(addresses.some((address) => address.id === next.id)
      ? addresses.map((address) => address.id === next.id ? next : address)
      : [...addresses, next])
  }} onRemove={(id) => setAddresses(addresses.filter((address) => address.id !== id))} />
}

export function AccountWishlist() {
  usePageTitle('Wishlist preview')
  const { wishlist, products } = useStorefront()
  const saved = products.filter((product) => wishlist.includes(product.id))

  if (!saved.length) {
    return (
      <div className="account-section">
        <span><Heart aria-hidden="true" /></span>
        <h2>Your wishlist</h2>
        <p>Use the hearts in the shop to save products during this visit.</p>
        <Link className="btn" to="/shop">Browse saved picks</Link>
      </div>
    )
  }

  return (
    <>
      <h2>Your wishlist</h2>
      <div className="product-grid shop-grid wishlist-grid">
        {saved.map((product) => <ProductCard key={product.id} product={product} />)}
      </div>
    </>
  )
}
