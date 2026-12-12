import { ArrowLeft, ArrowRight, Check, CircleAlert, Clock3, Store, Truck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { previewRules } from '../../features/checkout/preview'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useStorefront } from '../StorefrontContext'
import Button from '../components/Button'
import Field from '../components/Field'
import OrderSummary from '../checkout/OrderSummary'

export default function CheckoutPage() {
  usePageTitle('Checkout preview')
  const navigate = useNavigate()
  const { count, fulfillment, setFulfillment, details, setDetails } = useStorefront()
  const [errors, setErrors] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (!form.checkValidity()) {
      setErrors(true)
      form.reportValidity()
      return
    }
    setDetails({ ...details, ...Object.fromEntries(new FormData(form)) })
    navigate('/payment')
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
                  <b>Nationwide delivery</b>
                  <small>{previewRules.deliveryEstimate}</small>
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
                <div className="field-grid">
                  <Field label="Barangay" name="barangay" placeholder="Barangay" defaultValue={details.barangay} />
                  <Field label="City / municipality" name="city" placeholder="City" defaultValue={details.city} />
                </div>
                <div className="field-grid">
                  <Field label="Province" name="province" placeholder="Province" defaultValue={details.province} />
                  <Field label="Postal code" name="postal" placeholder="0000" defaultValue={details.postal} />
                </div>
                <label className="field">
                  <span>
                    Preferred courier<i>*</i>
                  </span>
                  <select name="courier" required defaultValue={details.courier}>
                    <option value="">Select courier</option>
                    <option>J&T Express</option>
                    <option>LBC</option>
                  </select>
                </label>
              </>
            ) : (
              <>
                <label className="field">
                  <span>
                    Store branch<i>*</i>
                  </span>
                  <select name="branch" required defaultValue={details.branch}>
                    <option value="">Choose a branch</option>
                    {previewRules.pickupBranches.map((branch) => <option key={branch}>{branch}</option>)}
                  </select>
                </label>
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
            <Button type="submit" className="full" disabled={count < 1}>
              Continue to payment <ArrowRight size={16} />
            </Button>
          </section>
        </form>
        <OrderSummary />
      </div>
    </div>
  )
}
