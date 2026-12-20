import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, X } from 'lucide-react'
import { money } from '../../utils/money'
import Button from './Button'

export default function QuickAddDialog({ name, variant, image, price, onClose, onAdd }:
  { name: string; variant: string; image: string; price: number; onClose: () => void; onAdd: (quantity: number) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [quantity, setQuantity] = useState(1)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className="preview-dialog quick-add" aria-label={'Add ' + name} onClose={onClose}>
    <button type="button" className="dialog-x" aria-label="Close dialog" onClick={() => dialog.current?.close()}><X size={18} aria-hidden="true" /></button>
    <div className="quick-add-item">
      <img src={image} alt="" />
      <div><h2>{name}</h2><span>{variant}</span><strong>{money(price * quantity)}</strong></div>
    </div>
    <form onSubmit={(event) => { event.preventDefault(); onAdd(quantity) }}>
      <div className="quantity" role="group" aria-label="Quantity">
        <button type="button" aria-label="Decrease quantity" disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)}><Minus size={16} /></button>
        <b key={quantity} aria-live="polite">{quantity}</b>
        <button type="button" aria-label="Increase quantity" disabled={quantity >= 99} onClick={() => setQuantity(quantity + 1)}><Plus size={16} /></button>
      </div>
      <Button type="submit" className="full">Add to bag</Button>
      <Button variant="ghost" className="full" onClick={() => dialog.current?.close()}>Cancel</Button>
    </form>
  </dialog>
}
