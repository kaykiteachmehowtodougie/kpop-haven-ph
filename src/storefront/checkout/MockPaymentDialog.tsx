import { useEffect, useRef, useState } from 'react'
import { toDataURL } from 'qrcode'
import { X } from 'lucide-react'
import { money } from '../../utils/money'
import Button from '../components/Button'

/** No payment provider is contacted. Card details are never sent or saved; only a reference goes with the order. */
export default function MockPaymentDialog({ method, card, total, onClose, onPaid }: {
  method: string; card: boolean; total: number; onClose: () => void; onPaid: (reference: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [reference, setReference] = useState('')
  const [code, setCode] = useState('')
  const [holder, setHolder] = useState('')
  const [number, setNumber] = useState('')
  const [expiry, setExpiry] = useState('')
  const [security, setSecurity] = useState('')
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    if (card) return
    let active = true
    void toDataURL(`KPOP HAVEN PH|${method}|${total.toFixed(2)}`, { width: 220, margin: 1 })
      .then((url) => { if (active) setCode(url) }, () => {})
    return () => { active = false }
  }, [card, method, total])
  const digits = (value: string, length: number) => value.replace(/\D/g, '').slice(0, length)
  const validCard = holder.trim().length >= 2 && digits(number, 16).length === 16
    && /^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry) && security.length >= 3

  return <dialog ref={dialog} className="preview-dialog mock-payment" aria-labelledby="mock-payment-title" onClose={onClose}>
    <button type="button" className="dialog-x" aria-label="Close dialog" onClick={() => dialog.current?.close()}><X size={18} aria-hidden="true" /></button>
    <h2 id="mock-payment-title">{card ? 'Card payment' : `Pay with ${method}`}</h2>
    <p>{card ? `Enter your card details to pay ${money(total)}.`
      : `Scan the code with your ${method} app, pay ${money(total)}, then enter the reference number from your receipt.`}</p>
    {!card && code && <img className="mock-payment__code" src={code} width="220" height="220" alt={`${method} payment QR code`} />}
    <form onSubmit={(event) => {
      event.preventDefault()
      if (!card) onPaid(reference.replace(/\s/g, '').toUpperCase())
      else if (validCard) onPaid('CARD-' + crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase())
    }}>
      {card ? <>
        <label>Name on card
          <input required autoComplete="off" placeholder="Juan Dela Cruz" value={holder} onChange={(event) => setHolder(event.target.value)} />
        </label>
        <label>Card number
          <input required inputMode="numeric" autoComplete="off" placeholder="1234 5678 9012 3456" value={number}
            onChange={(event) => setNumber(digits(event.target.value, 16).replace(/(.{4})/g, '$1 ').trim())} />
        </label>
        <div className="mock-payment__row">
          <label>Expiry
            <input required inputMode="numeric" autoComplete="off" placeholder="MM/YY" value={expiry}
              onChange={(event) => setExpiry(digits(event.target.value, 4).replace(/^(\d{2})(\d)/, '$1/$2'))} />
          </label>
          <label>Security code
            <input required inputMode="numeric" autoComplete="off" placeholder="123" value={security}
              onChange={(event) => setSecurity(digits(event.target.value, 4))} />
          </label>
        </div>
      </> : <label>{method} reference number
        <input required autoComplete="off" autoCapitalize="characters" maxLength={30} pattern="[A-Za-z0-9\-]{8,30}"
          title="8 to 30 letters or numbers" placeholder="e.g. 1234567890AB" value={reference}
          onChange={(event) => setReference(event.target.value)} />
      </label>}
      <Button type="submit" className="full" disabled={card && !validCard}>{card ? 'Confirm payment' : 'Complete payment'}</Button>
      <Button variant="ghost" className="full" onClick={() => dialog.current?.close()}>Cancel</Button>
    </form>
  </dialog>
}
