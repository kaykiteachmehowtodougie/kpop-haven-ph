import { ChevronRight, Heart, Home, MapPin, Package, User } from 'lucide-react'
import { useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router'
import { useAuth } from '../../services/auth-context'

const sections = [
  { label: 'Overview', to: '/account', icon: Home },
  { label: 'Orders', to: '/account/orders', icon: Package },
  { label: 'Wishlist', to: '/account/wishlist', icon: Heart },
  { label: 'Addresses', to: '/account/addresses', icon: MapPin },
  { label: 'Profile', to: '/account/profile', icon: User },
]

export default function AccountLayout() {
  const { mode, signOut } = useAuth()
  const navigate = useNavigate()
  const [failed, setFailed] = useState(false)
  const demo = mode === 'demo'
  return (
    <div className="account-page content-section">
      <div className="account-head">
        <div>
          <span className="kicker">{demo ? 'My haven · Account preview' : 'My haven · Connected development'}</span>
          <h1>{demo ? 'Hi, Haven bestie.' : 'My account'}</h1>
          <p>{demo ? 'Use fictional details to try the sample account. Edits last for this visit.'
            : 'Manage your orders, profile and saved addresses.'}</p>
          {failed && <p role="alert">Sign-out failed. Try again.</p>}
        </div>
        {demo ? <Link className="btn btn-secondary" to="/">Exit preview</Link>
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
        </nav>
        <section><Outlet /></section>
      </div>
    </div>
  )
}
