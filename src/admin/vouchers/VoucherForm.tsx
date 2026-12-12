import { useState, type FormEvent } from 'react'
import { voucherStatuses, voucherTypes, type Voucher } from '../model'

export default function VoucherForm({ item, existing, close, save }: {
  item?: Voucher; existing: Voucher[]; close: () => void; save: (value: Voucher) => void
}) {
  const [type, setType] = useState<Voucher['type']>(item?.type ?? 'Percent')
  const [error, setError] = useState('')
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const code = String(data.get('code')).trim().toUpperCase()
    const value = type === 'Free shipping' ? 0 : Number(data.get('value'))
    const minimum = Number(data.get('minimum'))
    const limit = Number(data.get('limit'))
    const uses = item?.uses ?? 0
    if (!/^[A-Z0-9][A-Z0-9-]*$/.test(code) || existing.some((entry) => entry.id !== item?.id && entry.code === code)) {
      setError('Use a unique sample code with letters, numbers or hyphens.'); return
    }
    if (![value, minimum].every((number) => Number.isFinite(number) && number >= 0) ||
      (type === 'Percent' && value > 100) || !Number.isSafeInteger(limit) || limit < uses) {
      setError('Enter valid sample values. The limit cannot be below the recorded uses.'); return
    }
    save({ id: item?.id ?? crypto.randomUUID(), code, type, value, minimum, uses, limit, status: data.get('status') as Voucher['status'] })
  }
  return <form className="add-form admin-form" aria-label="Sample voucher editor" onSubmit={submit}>
    <p className="sample-label">Changes affect this preview list. No voucher is issued or redeemed.</p>
    <label>Voucher code<input name="code" required defaultValue={item?.code} /></label>
    <label>Discount type<select value={type} onChange={(event) => setType(event.target.value as Voucher['type'])}>
      {voucherTypes.map((value) => <option key={value}>{value}</option>)}
    </select></label>
    {type !== 'Free shipping' && <label>Discount value<input name="value" type="number" min="0" max={type === 'Percent' ? 100 : undefined}
      step="0.01" defaultValue={item?.value ?? 0} required /></label>}
    <label>Minimum spend<input name="minimum" type="number" min="0" step="0.01" defaultValue={item?.minimum ?? 0} required /></label>
    <label>Use limit<input name="limit" type="number" min={item?.uses ?? 0} step="1" defaultValue={item?.limit ?? 50} required /></label>
    <label>Status<select name="status" defaultValue={item?.status ?? 'Scheduled'}>
      {voucherStatuses.map((value) => <option key={value}>{value}</option>)}
    </select></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="row-action" type="button" onClick={close}>Cancel</button>
    <button className="primary" type="submit">Save voucher</button>
  </form>
}
