import { ArrowLeft, ArrowRight, Check, CircleAlert, Clock3, Store, Truck } from 'lucide-react'
import { useState, useSyncExternalStore, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { previewRules } from '../../features/checkout/preview'
import { destinations } from '../../features/delivery/fixtures'
import { deliveryZones, modeLabel, type AddressLocation } from '../../features/delivery/model'
import { deliveryOptions, manilaDeliveryDay, quoteDelivery, resolveDestination } from '../../features/delivery/pricing'
import { activeDeliveryVersion, deliveryPreview, deliveryReviewKey } from '../../features/delivery/service'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useStorefront } from '../StorefrontContext'
import Button from '../components/Button'
import Field from '../components/Field'
import OrderSummary from '../checkout/OrderSummary'
import { previewDeliveryInput } from '../checkout/delivery-preview'
import { pickupBranch, pickupBranches, pickupReviewKey, pickupStockIssue, readPreviewStock, subscribePreviewOrders } from '../../features/checkout/preview-orders'
import { getCustomerPreview } from '../../features/checkout/customer-preview'

export default function CheckoutPage() {
  usePageTitle('Checkout preview')
  const navigate = useNavigate()
  const { count, fulfillment, setFulfillment, details, setDetails, items, subtotal, voucherState } = useStorefront()
  const [errors, setErrors] = useState(false)
  const [deliveryError, setDeliveryError] = useState('')
  const [address, setAddress] = useState<AddressLocation>({ city: details.city, province: details.province, postal: details.postal })
  const [courier, setCourier] = useState(details.courier)
  const stock = useSyncExternalStore(subscribePreviewOrders, readPreviewStock)
  const branch = pickupBranch(details.branch)
  const unavailable = branch && pickupStockIssue(branch, items, stock)
  const versions = useSyncExternalStore(deliveryPreview.subscribe, deliveryPreview.getVersions)
  const version = activeDeliveryVersion(versions, manilaDeliveryDay())
  const options = deliveryOptions(version, address)
  const matched = resolveDestination(address)
  const services = options.status === 'available' ? options.couriers : []
  const selectedCourier = services.some(service => service.id === courier) ? courier : ''
  const { input, bagKey } = previewDeliveryInput(address, selectedCourier, items, subtotal, voucherState)
  const quote = fulfillment === 'delivery' ? quoteDelivery(version, input) : undefined
  const guidance = {
    available: options.status === 'available' ? deliveryZones[options.destination.zone] : '',
    incomplete: 'Enter the city, province and postal code to check delivery coverage.',
    conflict: 'The city, province and postal code do not match a preview location. Check the address or choose a sample.',
    unsupported: 'This location is outside the preview list. Choose a sample location or store pickup.',
    closed: 'Delivery is currently disabled for this zone.',
    'no-service': 'No delivery service is available for this zone.',
  }[options.status]

  function updateAddress(next: AddressLocation) {
    setAddress(next)
    setCourier('')
    setDeliveryError('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const customer = getCustomerPreview()
    if (!customer?.verified) return
    if (!form.checkValidity()) {
      setErrors(true)
      form.reportValidity()
      return
    }
    if (fulfillment === 'pickup' && (!branch || pickupStockIssue(branch, items))) {
      setErrors(true)
      return
    }
    const currentVersion = activeDeliveryVersion(deliveryPreview.getVersions(), manilaDeliveryDay())
    const currentQuote = fulfillment === 'delivery' ? quoteDelivery(currentVersion, input) : undefined
    if (fulfillment === 'delivery' && (!currentQuote || currentQuote.version !== quote?.version)) {
      setDeliveryError(currentQuote ? 'Delivery pricing changed. Review the updated quote and continue again.'
        : 'Choose an eligible delivery service and check that your bag and address can be quoted.')
      return
    }
    setDetails({ ...details, ...Object.fromEntries(new FormData(form)) })
    navigate('/payment', currentQuote ? {
      state: { owner: customer.id, deliveryReview: { id: crypto.randomUUID(), key: deliveryReviewKey(currentQuote, bagKey) } },
    } : branch ? { state: { owner: customer.id, pickupReview: { id: crypto.randomUUID(), key: pickupReviewKey(branch, items) } } } : undefined)
  }
  return (
    <div className="checkout-page content-section">
      <button className="back-link" onClick={() => navigate('/cart')}>
        <ArrowLeft size={15} /> Back to bag
      </button>
      <div className="checkout-title">
        <span className="kicker">Checkout preview</span>
        <h1>How should we get it to you?</h1>
        <p>Use fictional information to review the demo flow.</p>
        <div className="steps">
          <span className="active">1 Details</span>
          <i />
          <span>2 Payment</span>
          <i />
          <span>3 Done</span>
        </div>
      </div>
      <div className="checkout-layout">
        <form onSubmit={submit} noValidate>
          <section className="form-card">
            <div className="form-title">
              <span>1</span>
              <div>
                <h2>Delivery method</h2>
                <p>Choose delivery or free store pickup.</p>
              </div>
            </div>
            <div className="method-grid">
              <button
                type="button"
                className={fulfillment === 'delivery' ? 'selected' : ''}
                onClick={() => setFulfillment('delivery')}
              >
                <Truck />
                <span>
                  <b>Delivery</b>
                  <small>Check coverage and pricing by location</small>
                </span>
                <i>{fulfillment === 'delivery' && <Check />}</i>
              </button>
              <button
                type="button"
                className={fulfillment === 'pickup' ? 'selected' : ''}
                onClick={() => setFulfillment('pickup')}
              >
                <Store />
                <span>
                  <b>Store pickup</b>
                  <small>Ready in {previewRules.pickupEstimate}</small>
                </span>
                <i>{fulfillment === 'pickup' && <Check />}</i>
              </button>
            </div>
          </section>
          <section className="form-card">
            <div className="form-title">
              <span>2</span>
              <div>
                <h2>{fulfillment === 'delivery' ? 'Recipient & address' : 'Pickup details'}</h2>
                <p>We’ll use these details for order updates.</p>
              </div>
            </div>
            <div className="field-grid">
              <Field label="Recipient name" name="name" placeholder="Juan Dela Cruz" defaultValue={details.name} />
              <Field label="Mobile number" name="phone" placeholder="+63 9XX XXX XXXX" defaultValue={details.phone} />
            </div>
            {fulfillment === 'delivery' ? (
              <>
                <Field
                  label="Street address"
                  name="street"
                  placeholder="House no., street, subdivision" defaultValue={details.street} />
                <label className="field">
                  <span>Sample delivery location <small>Optional</small></span>
                  <select value={matched.status === 'matched' ? matched.destination.id : ''} onChange={(event) => {
                    const row = destinations.find(destination => destination.id === event.target.value)
                    updateAddress(row ?? { city: '', province: '', postal: '' })
                  }}>
                    <option value="">Enter a location manually</option>
                    {destinations.map(row => <option key={row.id} value={row.id}>{row.city}, {row.province} ({row.postal})</option>)}
                  </select>
                </label>
                <div className="field-grid">
                  <Field label="Barangay" name="barangay" placeholder="Barangay" defaultValue={details.barangay} />
                  <Field label="City / municipality" name="city" placeholder="City" value={address.city}
                    onChange={(city) => updateAddress({ ...address, city })} />
                </div>
                <div className="field-grid">
                  <Field label="Province" name="province" placeholder="Province" value={address.province}
                    onChange={(province) => updateAddress({ ...address, province })} />
                  <Field label="Postal code" name="postal" placeholder="0000" value={address.postal}
                    onChange={(postal) => updateAddress({ ...address, postal })} />
                </div>
                <p className="delivery-guidance" role="status">{guidance}</p>
                <label className="field">
                  <span>
                    Delivery service<i>*</i>
                  </span>
                  <select name="courier" required disabled={!services.length} value={selectedCourier} onChange={(event) => {
                    setCourier(event.target.value)
                    setDeliveryError('')
                  }}>
                    <option value="">Select delivery service</option>
                    {services.map(service => <option key={service.id} value={service.id}>{service.name} · {modeLabel(service.mode)}</option>)}
                  </select>
                </label>
                {deliveryError && <p className="delivery-guidance" role="alert">{deliveryError}</p>}
              </>
            ) : (
              <>
                <label className="field">
                  <span>
                    Store branch<i>*</i>
                  </span>
                  <select name="branch" required value={branch ?? ''} onChange={event => {
                    setErrors(false)
                    setDetails({ ...details, branch: pickupBranch(event.target.value) ?? '' })
                  }}>
                    <option value="">Choose a branch</option>
                    {pickupBranches.map(name => <option key={name} value={name}>{name} Branch</option>)}
                  </select>
                </label>
                {unavailable && <p role="alert">The selected branch has insufficient stock for this bag. Choose another branch or adjust your bag.</p>}
                <Field label="Preferred pickup date" name="date" type="date" placeholder="" defaultValue={details.date} />
                <div className="info-box">
                  <Clock3 size={17} />
                  <span>
                    <b>Pickup reminder</b>
                    <small>
                      Bring your order number and valid ID. Orders are held for {previewRules.pickupHoldDays} days after the
                      ready notice.
                    </small>
                  </span>
                </div>
              </>
            )}
            <label className="field">
              <span>
                Order notes <small>Optional</small>
              </span>
              <textarea name="notes" defaultValue={details.notes} placeholder="Packing requests or delivery notes" />
            </label>
            {errors && (
              <div className="error-box">
                <span>
                  <CircleAlert size={15} />
                  Please complete all required information before continuing.
                </span>
              </div>
            )}
            {count < 1 && <p role="status">Add an item to your bag to continue.</p>}
            <Button type="submit" className="full" disabled={count < 1 || fulfillment === 'pickup' && unavailable}>
              Continue to payment <ArrowRight size={16} />
            </Button>
            <p className="delivery-guidance"><Link to="/checkout/reservations" state={{ fromCheckout: true, fulfillment, address, courier: selectedCourier }}>
              Try the stock reservation checkout preview
            </Link></p>
          </section>
        </form>
        <OrderSummary delivery={quote} />
      </div>
    </div>
  )
}
