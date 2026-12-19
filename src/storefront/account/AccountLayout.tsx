import { ChevronRight, Heart, Home, MapPin, MessageCircle, Package, ReceiptText, User, Wallet } from 'lucide-react'
import { useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router'
import { useAuth } from '../../services/auth-context'
import { signOutCustomerPreview, useCustomerPreview } from '../../features/checkout/customer-preview'

const sections = [
  { label: 'Overview', to: '/account', icon: Home },
  { label: 'Orders', to: '/account/orders', icon: Package },
  { label: 'Wishlist', to: '/account/wishlist', icon: Heart },
  { label: 'Addresses', to: '/account/addresses', icon: MapPin },
  { label: 'Profile', to: '/account/profile', icon: User },
]

export default function AccountLayout() {
  const { mode, signOut } = useAuth()
  const previewCustomer = useCustomerPreview()
  const navigate = useNavigate()
  const [failed, setFailed] = useState(false)
  const demo = mode === 'demo'
  return (
    <div className="account-page content-section">
      <div className="account-head">
        <div>
          <span className="kicker">{demo ? 'My haven · Account preview' : 'My haven'}</span>
          <h1>{demo ? 'Hi, Haven bestie.' : 'My account'}</h1>
          <p>{demo ? `${previewCustomer?.name ?? 'Customer'} · Signed in to the fictional preview. Edits last for this visit.`
            : 'Manage your orders, profile and saved addresses.'}</p>
          {failed && <p role="alert">Sign-out failed. Try again.</p>}
        </div>
        {demo ? <button type="button" className="btn btn-secondary" onClick={() => {
          signOutCustomerPreview()
          navigate('/login', { replace: true })
        }}>Sign out of customer preview</button>
          : <button className="btn btn-secondary" type="button" onClick={async () => {
            if (await signOut()) navigate('/login', { replace: true })
            else setFailed(true)
          }}>Sign out</button>}
      </div>
      <div className="account-grid">
        <nav className="account-nav" aria-label="Account">
          {sections.map(({ label, to, icon: Icon }) => (
            <NavLink key={to} end to={to}><Icon aria-hidden="true" />{label}<ChevronRight aria-hidden="true" /></NavLink>
          ))}
          {demo && <NavLink to="/account/support"><MessageCircle aria-hidden="true" />Support tickets<ChevronRight aria-hidden="true" /></NavLink>}
          {demo && <NavLink to="/account/payment-verification"><ReceiptText aria-hidden="true" />Payment proof preview<ChevronRight aria-hidden="true" /></NavLink>}
          {demo && <NavLink to="/account/wallet"><Wallet aria-hidden="true" />Store credit wallet<ChevronRight aria-hidden="true" /></NavLink>}
          {demo && <NavLink to="/account/preorders"><Package aria-hidden="true" />My pre-orders<ChevronRight aria-hidden="true" /></NavLink>}
        </nav>
        <section><Outlet /></section>
      </div>
    </div>
  )
}
