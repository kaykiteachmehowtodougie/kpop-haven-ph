import Skeleton from '../../admin/components/Skeleton'
import { Check, Package } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { useEffect, useState } from 'react'
import { usePageTitle } from '../../hooks/usePageTitle'
import { supabase } from '../../services/supabase'
import { money } from '../../utils/money'

type Receipt = { reference: string; payment: string; paidBy: string; method: string; fulfillment: string; cents: number }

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
      const { data, error } = await client.from('orders').select('reference,payment,method,fulfillment,total_centavos,payments(method)')
        .eq('id', id).eq('walk_in', false).abortSignal(controller.signal).maybeSingle()
      if (controller.signal.aborted) return
      if (error || !data || data.total_centavos == null) setResult({ id })
      else setResult({ id, receipt: { reference: data.reference, method: data.method, paidBy: data.payments?.method ?? '', payment: data.payment, fulfillment: data.fulfillment, cents: data.total_centavos } })
    }
    void load().catch(() => { if (!controller.signal.aborted) setResult({ id }) })
    return () => controller.abort()
  }, [id, valid])

  if (!valid || result?.id === id && !receipt) return <div className="confirmation-page"><div className="confirmation-card">
    <h1>Order unavailable</h1><p>Open the confirmation link for an order placed from your own account.</p>
    <Link className="btn" to="/shop">Continue shopping</Link>
  </div></div>
  if (!receipt) return <div className="content-section"><Skeleton label="Loading your order…" /></div>
  const placed = receipt.fulfillment === 'placed'
  const paid = receipt.payment === 'paid'
  const cash = receipt.paidBy === 'cod' ? 'Pay on delivery' : receipt.paidBy === 'cash_pickup' ? 'Pay at pickup' : ''
  const message = !placed ? 'Order status: ' + receipt.fulfillment.replaceAll('_', ' ') + '.'
    : paid ? 'Payment received. Follow its progress from your order page.'
    : receipt.paidBy === 'cod' ? 'Please have the exact amount ready when your order arrives.'
    : receipt.paidBy === 'cash_pickup' ? 'Pay in cash when you collect your order.'
    : 'Stock is reserved. Send your payment proof from your order page.'
  return <div className="confirmation-page"><div className="confirmation-card">
    <span className="success-icon">{placed ? <Check /> : <Package />}</span>
    <span className="kicker">Order confirmation</span>
    <h1>Your order{placed ? ' is placed.' : ''}</h1>
    <p>{message}</p>
    <dl className="receipt">
      <div><dt>Total</dt><dd className="receipt__total">{money(receipt.cents / 100)}</dd></div>
      <div><dt>Payment</dt><dd><span className={'receipt__pill' + (paid ? ' is-paid' : '')}>
        {paid ? 'Paid' : cash || receipt.payment.replaceAll('_', ' ')}</span></dd></div>
      <div><dt>Receive by</dt><dd>{receipt.method === 'pickup' ? 'Store pickup' : 'Delivery'}</dd></div>
      <div className="receipt__reference"><dt>Order reference</dt><dd>{receipt.reference}</dd></div>
    </dl>
    <Link className="btn full" to={'/track-order?order=' + id}>View order</Link>
    <Link className="btn btn-ghost full" to="/shop">Continue shopping</Link>
  </div></div>
}
