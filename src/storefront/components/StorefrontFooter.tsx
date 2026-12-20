import { Link } from 'react-router'
import Logo from './Logo'
import { shopPath } from '../../utils/shopPath'

export default function StorefrontFooter() {
  return (
    <footer>
      <div>
        <Logo />
        <p>
          Your happy place for K-pop albums, lightsticks, collectibles, and fan essentials—packed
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
        <Link to="/help?topic=returns">Returns &amp; refunds</Link>
        <Link to="/track-order">Track order</Link>
      </div>
      <div>
        <b>Stay in the loop</b>
        <p>Newsletter sign-up is currently unavailable.</p>
      </div>
      <small>© 2026 Kpop Haven PH</small>
    </footer>
  )
}
