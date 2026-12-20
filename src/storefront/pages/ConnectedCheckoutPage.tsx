import Skeleton from '../../admin/components/Skeleton'
import { ArrowLeft, ArrowRight, Check, Store, Truck } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useAuth } from '../../services/auth-context'
import { orderingUnavailable, readCheckoutOptions, type CheckoutMethod, type CheckoutOptions } from '../../services/checkout'
import { useStorefront, type SavedAddress } from '../StorefrontContext'
import AddressBook from '../account/AddressBook'
import { phoneDigits } from '../../utils/phone'
import { pageCache } from '../../services/page-cache'
import { readAddresses, saveAddress } from '../account/ConnectedAccount'
import { recoverOrder, saveAttempt } from '../checkout/checkout-request'
import ConnectedCheckoutSummary from '../checkout/ConnectedCheckoutSummary'
import Button from '../components/Button'

export default function ConnectedCheckoutPage() {
  usePageTitle('Checkout')
  const navigate = useNavigate()
  const { session, access } = useAuth()
  const { bag, bagRevision, bagBusy, bagReview, selection, setSelection, voucher, setVoucher, retryBag, reviewError } = useStorefront()
  const customer = access?.customerId
  const identity = session?.user.id
  const [data, setData] = useState(() => pageCache.get('checkout:' + customer) as { options: CheckoutOptions; addresses: SavedAddress[] } | undefined)
  const [loadFailed, setLoadFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [method, setMethod] = useState<CheckoutMethod>(selection?.method ?? 'delivery')
  const [addressId, setAddress] = useState(selection?.address ?? '')
  const [branch, setBranch] = useState(selection?.branch ?? '')
  const [date, setDate] = useState(selection?.date ?? '')
  const [name, setName] = useState(selection?.name)
  const [phone, setPhone] = useState(selection?.phone)
  const [notes, setNotes] = useState(selection?.notes ?? '')
  const [issue, setIssue] = useState('')
  const picked = data?.addresses.find((item) => item.id === addressId) ?? (!addressId ? data?.addresses[0] : undefined)
  const bagReady = bag.length > 0 && bagReview?.length === bag.length && bagReview.every((row) => row.availability === 'available')
  const availableBranch = data?.options.pickup.some((item) => item.id === branch)

  useEffect(() => {
    if (!customer) return
    const controller = new AbortController()
    void Promise.all([readCheckoutOptions(controller.signal), readAddresses(customer, controller.signal)]).then(
      ([options, addresses]) => { if (!controller.signal.aborted) { pageCache.set('checkout:' + customer, { options, addresses }); setData({ options, addresses }); setLoadFailed(false) } },
      () => { if (!controller.signal.aborted) setLoadFailed(true) },
    )
    return () => controller.abort()
  }, [customer, reload])

  useEffect(() => {
    if (!identity) return
    let active = true
    void recoverOrder(identity).then((id) => {
      if (active && id) {
        saveAttempt(identity)
        navigate('/order-confirmation?order=' + id, { replace: true })
      }
    }).catch(() => {})
    return () => { active = false }
  }, [identity, navigate])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!data?.options.placement_allowed || !bagReady || bagRevision == null || bagBusy) return
    if (method === 'delivery' ? !picked : !availableBranch) {
      setIssue(method === 'delivery' ? 'Select a saved delivery address.' : 'Select a pickup branch.')
      return
    }
    const recipient = name ?? data.options.recipient
    const number = phone ?? data.options.phone ?? ''
    if (method === 'pickup' && (!recipient.trim() || !number.trim())) {
      setIssue('Enter a recipient name and phone number for pickup.')
      return
    }
    setSelection({
      revision: bagRevision, method, payment: 'gcash', address: method === 'delivery' ? picked?.id : undefined,
      branch: method === 'pickup' ? branch : undefined, date: method === 'pickup' ? date : undefined,
      name: recipient, phone: number, notes, voucher,
    })
    navigate('/payment')
  }

  if (!data) return <div className="content-section">
    {loadFailed ? <p role="alert">Checkout details could not be loaded. <Button onClick={() => setReload((n) => n + 1)}>Retry</Button></p>
      : <Skeleton label="Loading checkout details…" />}
  </div>

  const { placement_allowed: placementAllowed } = data.options

  return <div className="checkout-page content-section">
    <Button variant="ghost" onClick={() => navigate('/cart')}><ArrowLeft size={15} /> Back to bag</Button>
    <div className="checkout-title">
      <span className="kicker">Checkout</span>
      <h1>How should we get it to you?</h1>
      {!placementAllowed && <p role="status" className="error-box">{orderingUnavailable}</p>}
      <div className="steps"><span className="active">1 Details</span><i /><span>2 Payment</span><i /><span>3 Done</span></div>
    </div>
    <div className="checkout-layout">
      <div>
        <form id="connected-checkout" onSubmit={submit}>
          <section className="form-card">
            <div className="form-title"><span>1</span><div><h2>Delivery method</h2><p>Choose delivery or free store pickup.</p></div></div>
            <div className="method-grid">
              <button type="button" aria-pressed={method === 'delivery'} className={method === 'delivery' ? 'selected' : ''} onClick={() => { setIssue(''); setMethod('delivery') }}>
                <Truck /><span><b>Delivery</b><small>Eligible addresses</small></span><i>{method === 'delivery' && <Check />}</i>
              </button>
              <button type="button" aria-pressed={method === 'pickup'} className={method === 'pickup' ? 'selected' : ''} onClick={() => { setIssue(''); setMethod('pickup') }}>
                <Store /><span><b>Store pickup</b><small>From an eligible branch</small></span><i>{method === 'pickup' && <Check />}</i>
              </button>
            </div>
          </section>
          <section className="form-card">
            <div className="form-title"><span>2</span><div><h2>{method === 'delivery' ? 'Recipient & address' : 'Pickup details'}</h2></div></div>
            {method === 'delivery' ? <>
              <label className="field"><span>Saved address</span>
                <select value={picked?.id ?? ''} onChange={(event) => { setAddress(event.target.value); setIssue('') }} required>
                  <option value="">Choose an address</option>
                  {data.addresses.map((address) => <option key={address.id} value={address.id}>{address.label} · {address.city}</option>)}
                </select>
              </label>
              {picked && <p>{picked.recipient} · {picked.street}, {picked.city}, {picked.province} {picked.postalCode}</p>}
            </> : <>
              <div className="field-grid">
                <label className="field"><span>Recipient name</span><input required value={name ?? data.options.recipient} onChange={(event) => setName(event.target.value)} /></label>
                <label className="field"><span>Mobile number</span><input required type="tel" inputMode="numeric" value={phone ?? data.options.phone ?? ''} onChange={(event) => setPhone(phoneDigits(event.target.value))} /></label>
              </div>
              <label className="field"><span>Store branch</span>
                <select value={branch} onChange={(event) => { setIssue(''); setBranch(event.target.value) }} required>
                  <option value="">Choose a branch</option>
                  {data.options.pickup.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <label className="field"><span>Preferred pickup date <small>Optional</small></span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
            </>}
            <label className="field"><span>Order notes <small>Optional</small></span><textarea maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
          </section>
        </form>
        {method === 'delivery' && <section className="form-card">
          <AddressBook addOnly addresses={[]} onSave={async (address) => {
            const saved = await saveAddress(address, false)
            setData((current) => current && ({ ...current, addresses: [...current.addresses, saved] }))
            setAddress(saved.id)
            setIssue('')
          }} />
        </section>}
        <section className="form-card">
          <label className="field"><span>Voucher code <small>Optional</small></span><input value={voucher} onChange={(event) => setVoucher(event.target.value)} /></label>
          {issue && <p role="alert" className="error-box">{issue}</p>}
          {!bagReady && <p role="status">{reviewError ? 'Could not check this bag.' : 'Review your bag and available quantities before checkout.'}</p>}
          {reviewError && <Button onClick={retryBag}>Check availability</Button>}
          <Button type="submit" form="connected-checkout" className="full" disabled={!placementAllowed || !bagReady || bagBusy || (method === 'delivery' && !picked)}>
            Continue to payment <ArrowRight size={16} />
          </Button>
        </section>
      </div>
      <ConnectedCheckoutSummary />
    </div>
  </div>
}
