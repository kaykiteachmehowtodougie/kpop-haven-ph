import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import { orderClient, readOrderList, type OrderSummary } from '../../services/orders'
import { orderDate, orderStatus } from '../../features/orders/orderRules'
import { money } from '../../utils/money'
import { useStorefront } from '../StorefrontContext'

type Notification = { id: string; order_id: string; kind: string; created_at: string; read_at: string | null }

export default function ConnectedOrderHistory({ ordersOnly }: { ordersOnly: boolean }) {
  usePageTitle(ordersOnly ? 'Order history' : 'My account')
  const { wishlist } = useStorefront()
  const [state, setState] = useState<{ orders: OrderSummary[]; notifications: Notification[]; error?: boolean }>()
  const [cursor, setCursor] = useState<OrderSummary>()
  const [revision, setRevision] = useState(0)
  const [noticeError, setNoticeError] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const notifications = ordersOnly ? Promise.resolve({ data: [], error: null }) : orderClient().from('notifications')
      .select('id,order_id,kind,created_at,read_at').order('created_at', { ascending: false }).limit(12).abortSignal(controller.signal)
    void Promise.all([readOrderList({ before: cursor }, controller.signal), notifications]).then(([orders, updates]) => {
      if (!controller.signal.aborted) setState({ orders, notifications: updates.data ?? [], error: !!updates.error })
    }).catch(() => { if (!controller.signal.aborted) setState({ orders: [], notifications: [], error: true }) })
    return () => controller.abort()
  }, [cursor, ordersOnly, revision])

  return <>
    {!ordersOnly && <div className="account-stats">
      <span><Link to="/account/orders">Order history</Link></span>
      <span><b>{wishlist.length}</b><small>Wishlist items</small></span>
      <span><Link to="/account/addresses">Saved addresses</Link></span>
    </div>}
    <div className="orders-panel">
      <div className="panel-title"><div><h2>{ordersOnly ? 'Order history' : 'Recent orders'}</h2></div>
        {!ordersOnly && <Link className="btn btn-ghost" to="/account/orders">View all</Link>}
      </div>
      {!state && <p role="status">Loading orders…</p>}
      {state?.error && <p role="alert">Could not load all account activity. <button type="button" onClick={() => setRevision(revision + 1)}>Retry</button></p>}
      {state && !state.error && state.orders.length === 0 && <p>No orders on this page.</p>}
      {state?.orders.slice(0, ordersOnly ? undefined : 5).map((order) => <article className="connected-order-row" key={order.id}>
        <div><span>ORDER {order.reference}</span><b>{order.items}</b><small>{orderDate(order.placed_at)} · {order.units ?? 0} items</small></div>
        <span className="status">{orderStatus(order.fulfillment)} · {orderStatus(order.payment)}</span>
        <strong>{money(order.total_centavos / 100)}</strong>
        <Link className="btn btn-secondary" to={'/track-order?order=' + order.id}>Track</Link>
      </article>)}
      {ordersOnly && cursor && <button type="button" className="btn btn-ghost" onClick={() => { setState(undefined); setCursor(undefined) }}>Latest orders</button>}
      {ordersOnly && state?.orders.length === 30 && <button type="button" className="btn btn-ghost" onClick={() => {
        setCursor(state.orders.at(-1)); setState(undefined)
      }}>Older orders</button>}
    </div>
    {!ordersOnly && !!state?.notifications.length && <section className="orders-panel">
      <div className="panel-title"><h2>Order updates</h2></div>
      {noticeError && <p role="alert">Could not mark the update as read. Try again.</p>}
      <ul>{state.notifications.map((update) => <li key={update.id}>
        <Link to={'/track-order?order=' + update.order_id}>{orderStatus(update.kind)}</Link> · {orderDate(update.created_at)}
        {!update.read_at && <button type="button" className="btn btn-ghost" onClick={async () => {
          setNoticeError(false)
          try {
            const { error } = await orderClient().rpc('mark_order_notification_read', { p_notification: update.id })
            if (error) throw error
            setRevision((value) => value + 1)
          } catch { setNoticeError(true) }
        }}>Mark as read</button>}
      </li>)}</ul>
    </section>}
  </>
}
