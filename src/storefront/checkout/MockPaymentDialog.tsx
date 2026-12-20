import { useEffect, useRef } from 'react'
import { money } from '../../utils/money'
import { X } from 'lucide-react'
import Button from '../components/Button'

/** Simulated payment. Nothing typed here is stored or sent anywhere. */
export default function MockPaymentDialog({ method, total, onClose, onPaid }:
  { method: string; total: number; onClose: () => void; onPaid: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const bank = method === 'Bank transfer'
  return <dialog ref={dialog} className="preview-dialog mock-payment" aria-labelledby="mock-payment-title" onClose={onClose}>
    <button type="button" className="dialog-x" aria-label="Close dialog" onClick={() => dialog.current?.close()}><X size={18} aria-hidden="true" /></button>
    <h2 id="mock-payment-title">Pay with {method}</h2>
    <form onSubmit={(event) => { event.preventDefault(); onPaid() }}>
      <label>{bank ? 'Account number' : method + ' mobile number'}
        <input required inputMode="numeric" autoComplete="off" pattern={bank ? '[0-9]{6,16}' : '09[0-9]{9}'}
          placeholder={bank ? '000000' : '09XXXXXXXXX'} />
      </label>
      <Button type="submit" className="full">Pay {money(total)}</Button>
      <Button variant="ghost" className="full" onClick={() => dialog.current?.close()}>Cancel</Button>
    </form>
  </dialog>
}
