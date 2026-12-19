import { Link } from 'react-router'
import { products } from '../../features/catalog/products'
import { money } from '../../utils/money'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useStorefront } from '../StorefrontContext'
import { useAuth } from '../../services/auth-context'
import { useSyncExternalStore } from 'react'
import { sampleOrderOwner, useCustomerPreview } from '../../features/checkout/customer-preview'
import { readPlacedOrders, readPreviewOrders, subscribePreviewOrders } from '../../features/checkout/preview-orders'

export default function AccountOverview({ ordersOnly = false }: { ordersOnly?: boolean }) {
  usePageTitle(ordersOnly ? 'Order history preview' : 'My account preview')
  const { addresses, wishlist, cancelled } = useStorefront()
  const { mode } = useAuth()
  const customer = useCustomerPreview()
  const ownOrders = useSyncExternalStore(subscribePreviewOrders, readPlacedOrders)
    .filter(row => row.owner === customer?.id)
  const currentOrders = useSyncExternalStore(subscribePreviewOrders, readPreviewOrders)
  const ownsSample = customer?.id === sampleOrderOwner
  const listed = ordersOnly ? ownOrders : ownOrders.slice(-3)
  const sample = products[0]
  return (
    <>
              {!ordersOnly && <div className="account-stats">
                <span>
                  <b>{ownOrders.length + Number(ownsSample && !cancelled)}</b>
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
                {[...listed].reverse().map(({ order }) => <article key={order.id}>
                  <div><span>ORDER {order.id}</span><b>{order.lines.map(line => line.name).join(', ')}</b>
                    <small>{order.branch ? 'Pickup at ' + order.branch + ' Branch' : 'Delivery'}</small></div>
                  <span className="status pending">{currentOrders.find(row => row.id === order.id)?.status ?? order.status}</span>
                  <Link className="btn btn-secondary" to={'/track-order?ref=' + encodeURIComponent(order.id)}>Track</Link>
                </article>)}
                {ownsSample && <article>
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
                </article>}
                {!ownsSample && !listed.length && <p>You have no orders in this preview.</p>}
              </div>
    </>
  )
}
