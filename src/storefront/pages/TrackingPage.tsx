import { BadgeCheck, Check, CircleAlert, Clock3, Home, MapPin, Package, Truck } from 'lucide-react'
import { useRef, useState, useSyncExternalStore } from 'react'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useStorefront } from '../StorefrontContext'
import Button from '../components/Button'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { deliveryPreview } from '../../features/delivery/service'
import { modeLabel } from '../../features/delivery/model'
import { money } from '../../utils/money'
import { sampleOrderOwner, useCustomerPreview } from '../../features/checkout/customer-preview'
import { changePreviewOrders, ownedPreviewOrder, readPlacedOrders, readPreviewOrders, subscribePreviewOrders } from '../../features/checkout/preview-orders'

export default function TrackingPage() {
  usePageTitle('Track order')
  const navigate = useNavigate()
  const { cancelled, cancelOrder } = useStorefront()
  const cancelDialog = useRef<HTMLDialogElement>(null)
  const [search, setSearch] = useSearchParams()
  const activeReference = search.get('ref') ?? 'KPH-2026-0418'
  const [reference, setReference] = useState(activeReference)
  const customer = useCustomerPreview()
  const entry = ownedPreviewOrder(customer?.id, activeReference, useSyncExternalStore(subscribePreviewOrders, readPlacedOrders))
  const placed = useSyncExternalStore(subscribePreviewOrders, readPreviewOrders).find(order => order.id === entry?.order.id)
  const shipments = useSyncExternalStore(deliveryPreview.subscribe, deliveryPreview.getShipments)
  const shipment = shipments.find(record => record.reference === entry?.shipmentReference)
  const found = activeReference === 'KPH-2026-0418' && customer?.id === sampleOrderOwner
  return (
    <div className="tracking-page content-section">
      <div className="tracking-hero">
        <span className="kicker">Sample order tracking</span>
        <h1>
          Follow your haul,
          <br />
          every step of the way.
        </h1>
        <form className="track-search" onSubmit={(event) => { event.preventDefault(); setSearch({ ref: reference.trim().toUpperCase() }) }}>
          <input
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            aria-label="Order reference"
            placeholder="Enter order reference"
          />
          <Button type="submit">Track order</Button>
        </form>
        {!found && !entry && (
          <p className="track-error" role="status">
            <CircleAlert size={15} /> We couldn’t find that reference for your account.{customer?.id === sampleOrderOwner ? ' Try KPH-2026-0418.' : ''}
          </p>
        )}
        <p className="delivery-guidance"><Link to="/delivery-exceptions">Try the delivery issue tracking preview</Link></p>
      </div>
      {entry?.order.branch && <section className="tracking-card">
        <div className="tracking-head"><div><span>ORDER {entry.order.id}</span>
          <h2>{placed?.status === 'Cancelled' ? 'This order has been cancelled' : 'Pickup at ' + entry.order.branch + ' Branch'}</h2>
          <p>Fictional pickup · {placed?.status}</p></div></div>
        {placed?.status === 'Pending' && <div className="policy-strip">
          <p>Cancel this fictional pickup.</p>
          <Button variant="danger" onClick={() => cancelDialog.current?.showModal()}>Cancel order</Button>
        </div>}
      </section>}
      {shipment && <section className="tracking-card">
        <div className="tracking-head">
          <div><span className="delivery-reference">ORDER {shipment.reference}</span>
            <h2>{shipment.status === 'Cancelled' ? 'This order has been cancelled' : shipment.status}</h2>
            <p>Delivery preview · Placed {shipment.placedOn} Manila</p>
          </div>
        </div>
        <div className="tracking-details">
          <span><MapPin /><b>Destination<small>{shipment.quote.destination.city}, {shipment.quote.destination.province} {shipment.quote.destination.postal}</small></b></span>
          <span><Truck /><b>{shipment.quote.courier.name}<small>{modeLabel(shipment.quote.courier.mode)} · {shipment.tracking ?? 'Tracking pending'}</small></b></span>
          <span><Package /><b>Shipping {money(shipment.quote.shipping / 100)}<small>Accepted rate version {shipment.quote.version}</small></b></span>
        </div>
        {shipment.status === 'Preparing' && <div className="policy-strip">
          <CircleAlert /><p>This fictional delivery can be cancelled before dispatch.</p>
          <Button variant="danger" onClick={() => cancelDialog.current?.showModal()}>Cancel order</Button>
        </div>}
        <p className="delivery-guidance"><Link to="/admin/delivery">Open delivery management preview</Link></p>
      </section>}
      {found && (
        <section className="tracking-card">
          <div className="tracking-head">
            <div>
              <span>ORDER KPH-2026-0418</span>
              <h2>
                {cancelled ? 'This order has been cancelled' : 'Your order is being prepared'}
              </h2>
              <p>
                {cancelled
                  ? 'No further fulfillment will take place.'
                  : 'Estimated delivery: May 14–17'}
              </p>
            </div>
            <span className={`status ${cancelled ? 'cancelled' : 'processing'}`}>
              {cancelled ? 'Cancelled' : 'Processing'}
            </span>
          </div>
          {!cancelled && (
            <div className="tracking-timeline">
              {[
                ['Placed', 'May 10 · 2:14 PM', Check, true],
                ['Paid', 'May 10 · 2:16 PM', BadgeCheck, true],
                ['Processing', 'May 11 · 9:20 AM', Package, true],
                ['Shipped', 'Waiting for courier', Truck, false],
                ['Completed', 'Estimated May 14–17', Home, false],
              ].map(([label, text, Icon, active], i) => {
                const C = Icon as typeof Check
                return (
                  <div className={active ? 'active' : ''} key={String(label)}>
                    <span>
                      <C />
                    </span>
                    {i < 4 && <i />}
                    <b>{String(label)}</b>
                    <small>{String(text)}</small>
                  </div>
                )
              })}
            </div>
          )}
          <div className="tracking-details">
            <span>
              <MapPin />
              <b>
                Delivery address<small>Quezon City, Metro Manila</small>
              </b>
            </span>
            <span>
              <Truck />
              <b>
                Courier<small>J&T Express · Tracking pending</small>
              </b>
            </span>
            <span>
              <Clock3 />
              <b>
                Processing time<small>1–2 business days</small>
              </b>
            </span>
          </div>
          <div className="policy-strip">
            <CircleAlert />
            <p>
              Try cancelling this fictional order. Cancellation and claim policies are pending approval.
            </p>
            {cancelled ? (
              <Button variant="secondary" onClick={() => navigate('/shop')}>
                Shop again
              </Button>
            ) : (
              <Button variant="danger" onClick={() => cancelDialog.current?.showModal()}>
                Cancel order
              </Button>
            )}
          </div>
        </section>
      )}
      <dialog ref={cancelDialog} className="preview-dialog" aria-labelledby="cancel-title">
        <h2 id="cancel-title">Cancel sample order?</h2>
        <p>This only changes the tracking preview for this visit.</p>
        <form method="dialog">
          <Button type="submit" variant="secondary" autoFocus>Keep sample order</Button>
          <Button variant="danger" onClick={() => {
            if (shipment) deliveryPreview.cancel(shipment.reference)
            else if (entry?.order.branch) changePreviewOrders(rows => rows.map(row =>
              row.id === entry.order.id && row.status === 'Pending' ? { ...row, status: 'Cancelled' } : row))
            else if (found) cancelOrder()
            cancelDialog.current?.close()
          }}>Cancel sample order</Button>
        </form>
      </dialog>
    </div>
  )
}
