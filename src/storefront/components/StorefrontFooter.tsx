import { useState } from 'react'
import { Link } from 'react-router'
import Logo from './Logo'
import { shopPath } from '../../utils/shopPath'
import { appMode } from '../../services/supabase'

export default function StorefrontFooter() {
  const [joined, setJoined] = useState(false)
  const demo = appMode === 'demo'
  return (
    <footer>
      <div>
        <Logo />
        <p>
          Your happy place for {demo ? 'official' : 'K-pop'} albums, lightsticks, collectibles, and fan essentials—packed
          with care in the Philippines.
        </p>
      </div>
      <div>
        <b>Shop</b>
        <Link to={'/shop'}>New arrivals</Link>
        <Link to={shopPath('pre-orders')}>Pre-orders</Link>
        <Link to={shopPath('albums')}>Albums</Link>
      </div>
      <div>
        <b>Help</b>
        <Link to="/help">Shipping & pickup</Link>
        <Link to="/help?topic=returns">{demo ? 'Returns policy' : 'Returns & refunds'}</Link>
        <Link to="/track-order">Track order</Link>
      </div>
      <div>
        <b>Stay in the loop</b>
        {demo ? <>
          <p>Preview comeback alerts, drops, and voucher news.</p>
          <form className="subscribe" onSubmit={(event) => { event.preventDefault(); setJoined(true) }}>
            <input type="email" required aria-label="Newsletter email" placeholder="Email address" />
            <button type="submit">Join</button>
          </form>
          {joined && <p role="status">Newsletter preview · no subscription was saved.</p>}
        </> : <p>Newsletter sign-up is currently unavailable.</p>}
      </div>
      <small>© 2026 Kpop Haven PH{demo && ' · Demo storefront'}</small>
    </footer>
  )
}
