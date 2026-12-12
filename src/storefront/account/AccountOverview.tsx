import { Link } from 'react-router'
import { products } from '../../features/catalog/products'
import { money } from '../../utils/money'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useStorefront } from '../StorefrontContext'
import { useAuth } from '../../services/auth-context'

export default function AccountOverview({ ordersOnly = false }: { ordersOnly?: boolean }) {
  usePageTitle(ordersOnly ? 'Order history preview' : 'My account preview')
  const { addresses, wishlist, cancelled } = useStorefront()
  const { mode } = useAuth()
  const sample = products[0]
  return (
    <>
              {!ordersOnly && <div className="account-stats">
                <span>
                  <b>{cancelled ? 0 : 1}</b>
                  <small>Active order</small>
                </span>
                <span>
                  <b>{wishlist.length}</b>
                  <small>Wishlist items</small>
                </span>
                {mode === 'demo' ? <span>
                  <b>{addresses.length}</b>
                  <small>Saved addresses</small>
                </span> : <span><Link to="/account/addresses">Saved addresses</Link></span>}
              </div>}
              <div className="orders-panel">
                <div className="panel-title">
                  <div>
                    <h2>{ordersOnly ? 'Order history' : 'Recent orders'}</h2>
                    <p>{mode === 'demo' ? 'Track and manage your purchases.' : 'Sample orders for the preview.'}</p>
                  </div>
                  {!ordersOnly && <Link className="btn btn-ghost" to="/account/orders">View all</Link>}
                </div>
                <article>
                  <img src={sample.image} alt="" />
                  <div>
                    <span>ORDER KPH-2026-0418</span>
                    <b>{sample.name}</b>
                    <small>Placed May 10 · 1 item</small>
                  </div>
                  <span className={`status ${cancelled ? 'cancelled' : 'processing'}`}>
                    {cancelled ? 'Cancelled' : 'Processing'}
                  </span>
                  <strong>{money(sample.price)}</strong>
                  <Link className="btn btn-secondary" to="/track-order">Track</Link>
                </article>
              </div>
    </>
  )
}
