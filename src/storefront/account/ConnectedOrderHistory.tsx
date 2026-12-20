import Skeleton from '../../admin/components/Skeleton'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import { orderClient, readOrderList, type OrderSummary } from '../../services/orders'
import { orderDate, orderStatus } from '../../features/orders/orderRules'
import { pageCache } from '../../services/page-cache'
import { money } from '../../utils/money'
import { useStorefront } from '../StorefrontContext'
import Button from '../components/Button'

type Notification = { id: string; order_id: string; kind: string; created_at: string; read_at: string | null }

export default function ConnectedOrderHistory({ ordersOnly }: { ordersOnly: boolean }) {
  usePageTitle(ordersOnly ? 'Order history' : 'My account')
  const { wishlist } = useStorefront()
  const [orders, setOrders] = useState<{ rows: OrderSummary[] } | { error: true }>()
  const [cursor, setCursor] = useState<OrderSummary>()
  const [revision, setRevision] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    void readOrderList({ before: cursor }, controller.signal).then(
      (rows) => {
        if (controller.signal.aborted) return
        pageCache.set('my-orders:' + (cursor?.id ?? ''), rows)
        setOrders({ rows })
      },
      () => { if (!controller.signal.aborted) setOrders({ error: true }) },
    )
    return () => controller.abort()
  }, [cursor, revision])
  const cacheKey = 'my-orders:' + (cursor?.id ?? '')
  const rows = orders && 'rows' in orders ? orders.rows : orders ? undefined : pageCache.get(cacheKey) as OrderSummary[] | undefined

  function changePage(next?: OrderSummary) {
    setOrders(undefined)
    setCursor(next)
    heading.current?.focus()
  }

  return <>
    {!ordersOnly && <div className="account-stats">
      <span><Link to="/account/orders">Order history</Link></span>
      <span><Link to="/account/wishlist"><b>{wishlist.length}</b> <small>Wishlist items</small></Link></span>
      <span><Link to="/account/addresses">Saved addresses</Link></span>
    </div>}
    <div className="orders-panel">
      <div className="panel-title"><div><h2 ref={heading} tabIndex={-1}>{ordersOnly ? 'Order history' : 'Recent orders'}</h2></div>
        {!ordersOnly && <Link className="btn btn-ghost" to="/account/orders">View all</Link>}
      </div>
      {!orders && !rows && <Skeleton label="Loading orders…" />}
      {orders && 'error' in orders && <p role="alert">Could not load your orders.{' '}
        <Button variant="ghost" onClick={() => { setOrders(undefined); setRevision((value) => value + 1); heading.current?.focus() }}>Retry orders</Button></p>}
      {rows?.length === 0 && <p>{cursor ? 'No older orders on this page.' : 'No orders yet.'}</p>}
      {rows?.slice(0, ordersOnly ? undefined : 5).map((order) => <article className="connected-order-row" key={order.id}>
        <div><span>ORDER {order.reference}</span>{order.items && <b>{order.items}</b>}
          <small>{orderDate(order.placed_at)}{order.units != null && ` · ${order.units} ${order.units === 1 ? 'item' : 'items'}`}</small></div>
        <span className="status">{orderStatus(order.fulfillment)} · Payment {orderStatus(order.payment)}</span>
        <strong>{money(order.total_centavos / 100)}</strong>
        <Link className="btn btn-secondary" aria-label={`Track order ${order.reference}`} to={'/track-order?order=' + order.id}>Track</Link>
      </article>)}
      {ordersOnly && cursor && <Button variant="ghost" onClick={() => changePage()}>Latest orders</Button>}
      {ordersOnly && rows?.length === 30 && <Button variant="ghost" onClick={() => changePage(rows.at(-1))}>Older orders</Button>}
    </div>
    {!ordersOnly && <OrderUpdates />}
  </>
}

function OrderUpdates() {
  const [notifications, setNotifications] = useState<Notification[] | undefined>(() => pageCache.get('my-notices') as Notification[] | undefined)
  const [revision, setRevision] = useState(0)
  const [loadError, setLoadError] = useState(false)
  const [acknowledging, setAcknowledging] = useState<string>()
  const [noticeError, setNoticeError] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const { data, error } = await orderClient().from('notifications')
          .select('id,order_id,kind,created_at,read_at').order('created_at', { ascending: false }).limit(12).abortSignal(controller.signal)
        if (error) throw error
        if (!controller.signal.aborted) { pageCache.set('my-notices', data); setNotifications(data); setLoadError(false) }
      } catch { if (!controller.signal.aborted) setLoadError(true) }
      finally { if (!controller.signal.aborted) setAcknowledging(undefined) }
    }
    void load()
    return () => controller.abort()
  }, [revision])

  async function acknowledge(id: string) {
    setAcknowledging(id)
    setNoticeError(false)
    try {
      const { error } = await orderClient().rpc('mark_order_notification_read', { p_notification: id })
      if (error) throw error
      setRevision((value) => value + 1)
    } catch { setNoticeError(true); setAcknowledging(undefined) }
  }

  return <section className="orders-panel">
    <div className="panel-title"><h2>Order updates</h2></div>
    {loadError ? <p role="alert">Could not load order updates.{' '}
      <Button variant="ghost" onClick={() => { setLoadError(false); setRevision((value) => value + 1) }}>Retry updates</Button></p>
      : !notifications ? <Skeleton label="Loading order updates…" /> : !notifications.length && <p>No order updates yet.</p>}
    {noticeError && <p role="alert">Could not mark the update as read. Try again.</p>}
    {!!notifications?.length && <ul>{notifications.map((update) => <li key={update.id}>
      <Link to={'/track-order?order=' + update.order_id}>{orderStatus(update.kind)}</Link> · {orderDate(update.created_at)}
      {!update.read_at && <Button variant="ghost" disabled={!!acknowledging} onClick={() => void acknowledge(update.id)}>
        {acknowledging === update.id ? 'Marking as read…' : 'Mark as read'}
      </Button>}
    </li>)}</ul>}
  </section>
}
