import { useState } from 'react'
import { Link } from 'react-router'
import Logo from './Logo'
import { shopPath } from '../../utils/shopPath'

export default function StorefrontFooter() {
  const [joined, setJoined] = useState(false)
  return (
    <footer>
      <div>
        <Logo />
        <p>
          Your happy place for official albums, lightsticks, collectibles, and fan essentials—packed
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
        <Link to="/help?topic=returns">Returns policy</Link>
        <Link to="/track-order">Track order</Link>
      </div>
      <div>
        <b>Stay in the loop</b>
        <p>Get comeback alerts, drops, and voucher news.</p>
        <form className="subscribe" onSubmit={(event) => { event.preventDefault(); setJoined(true) }}>
          <input type="email" required aria-label="Newsletter email" placeholder="Email address" />
          <button type="submit">Join</button>
        </form>
        {joined && <p role="status">Newsletter preview · no subscription was saved.</p>}
      </div>
      <small>© 2026 Kpop Haven PH · Demo storefront</small>
    </footer>
  )
}
