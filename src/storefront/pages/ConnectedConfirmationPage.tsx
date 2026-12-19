import { Check, Package } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { useEffect, useState } from 'react'
import { usePageTitle } from '../../hooks/usePageTitle'
import { configuredEnvironment, supabase } from '../../services/supabase'
import { money } from '../../utils/money'

type Receipt = { reference: string; payment: string; method: string; fulfillment: string; cents: number }

export default function ConnectedConfirmationPage() {
  usePageTitle('Order confirmation')
  const [params] = useSearchParams()
  const id = params.get('order') ?? ''
  const valid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
  const [result, setResult] = useState<{ id: string; receipt?: Receipt }>()
  const receipt = result?.id === id ? result?.receipt : undefined
  useEffect(() => {
    if (!valid || !supabase) return
    const client = supabase
    const controller = new AbortController()
    async function load() {
      const { data, error } = await client.from('orders').select('reference,payment,method,fulfillment,total_centavos')
        .eq('id', id).eq('walk_in', false).abortSignal(controller.signal).maybeSingle()
      if (controller.signal.aborted) return
      if (error || !data || data.total_centavos == null) setResult({ id })
      else setResult({ id, receipt: { reference: data.reference, method: data.method, payment: data.payment, fulfillment: data.fulfillment, cents: data.total_centavos } })
    }
    void load().catch(() => { if (!controller.signal.aborted) setResult({ id }) })
    return () => controller.abort()
  }, [id, valid])

  if (!valid || result?.id === id && !receipt) return <div className="confirmation-page"><div className="confirmation-card">
    <h1>Order unavailable</h1><p>Open the confirmation link for an order placed from your own account.</p>
    <Link className="btn" to="/shop">Continue shopping</Link>
  </div></div>
  if (!receipt) return <div className="content-section" role="status">Loading your order…</div>
  const environment = configuredEnvironment === 'development' || configuredEnvironment === 'staging' ? configuredEnvironment : null
  const placed = receipt.fulfillment === 'placed'
  return <div className="confirmation-page"><div className="confirmation-card">
    <span className="success-icon">{placed ? <Check /> : <Package />}</span>
    <span className="kicker">Order confirmation</span>
    <h1>Your {environment ? environment + ' ' : ''}order{placed ? ' is placed.' : ''}</h1>
    <p>{placed && receipt.payment === 'unpaid' ? `Stock is reserved for this ${environment ? 'fictional ' : ''}order.` :
      'Order status: ' + receipt.fulfillment.replaceAll('_', ' ') + '.'} View the order for payment status and updates.</p>
    <div className="order-reference">
      <span><small>Order reference</small><b>{receipt.reference}</b></span>
      <span><small>Payment status</small><b className="status pending">{receipt.payment.replaceAll('_', ' ')}</b></span>
    </div>
    <div className="order-reference">
      <span><Package size={16} /><small>{receipt.method === 'pickup' ? 'Store pickup' : 'Delivery'}</small></span>
      <span><small>Total</small><b>{money(receipt.cents / 100)}</b></span>
    </div>
    <Link className="btn full" to={'/track-order?order=' + id}>View order</Link>
    <Link className="btn btn-ghost full" to="/shop">Continue shopping</Link>
  </div></div>
}
