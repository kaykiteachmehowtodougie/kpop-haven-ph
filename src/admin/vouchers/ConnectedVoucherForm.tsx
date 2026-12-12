import { useState, type FormEvent } from 'react'
import type { ConnectedVoucher, VoucherCategory } from './voucher-api'
import { manilaVoucherInput, parseVoucherForm, voucherKinds, type VoucherInput, type VoucherKind } from './voucher-input'

export default function ConnectedVoucherForm({ voucher, categories, busy, error, close, save }: {
  voucher?: ConnectedVoucher; categories: VoucherCategory[]; busy: boolean; error: string;
  close: () => void; save: (input: VoucherInput) => void
}) {
  const [kind, setKind] = useState<VoucherKind>(voucher?.kind ?? 'percentage')
  const [validation, setValidation] = useState('')
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    try {
      const input = parseVoucherForm(new FormData(event.currentTarget), voucher)
      setValidation('')
      save(input)
    } catch (failure) {
      setValidation(failure instanceof Error ? failure.message : 'Check the voucher settings.')
    }
  }

  return <form className="add-form admin-form" aria-label="Voucher editor" onSubmit={submit}>
    <label>Voucher code<input name="code" required defaultValue={voucher?.code} /></label>
    <label>Discount type<select name="kind" value={kind} onChange={(event) => setKind(event.target.value as VoucherKind)}>
      {Object.entries(voucherKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    {kind !== 'free_shipping' && <label>Discount value {kind === 'percentage' ? '(%)' : '(₱)'}
      <input key={kind} name="amount" type="number" step="0.01" min="0.01" max={kind === 'percentage' ? 100 : undefined}
        required defaultValue={voucher?.kind === kind ? voucher.amount / 100 : undefined} />
    </label>}
    <label>Minimum spend (₱)<input name="minimum" type="number" step="0.01" min="0" required
      defaultValue={(voucher?.minimum_centavos ?? 0) / 100} /></label>
    <label>Starts (Philippine time)<input name="starts" type="datetime-local" step="1" required
      defaultValue={manilaVoucherInput(voucher?.starts_at ?? new Date().toISOString())} /></label>
    <label>Expires (Philippine time)<input name="expires" type="datetime-local" step="1" required
      defaultValue={voucher && manilaVoucherInput(voucher.expires_at)} /></label>
    <label>Total use limit<input name="maximum" type="number" min="1" step="1" placeholder="Unlimited"
      defaultValue={voucher?.maximum_uses ?? undefined} /></label>
    <label>Per-customer use limit<input name="per_customer" type="number" min="1" step="1" placeholder="Unlimited"
      defaultValue={voucher?.per_customer_uses ?? undefined} /></label>
    <fieldset className="voucher-category-options">
      <legend>Eligible categories</legend>
      <small>Leave all unchecked for all merchandise categories.</small>
      {categories.map((category) => <label key={category.id}>
        <input type="checkbox" name="category" value={category.id} defaultChecked={voucher?.category_ids.includes(category.id)} />
        {category.name}
      </label>)}
    </fieldset>
    <label>Availability<select name="enabled" defaultValue={voucher?.enabled ? 'enabled' : ''}>
      <option value="">Disabled</option><option value="enabled">Enabled during its validity period</option>
    </select></label>
    {(validation || error) && <p className="form-error" role="alert">{validation || error}</p>}
    <div className="dialog-actions">
      <button type="button" className="row-action" onClick={close} disabled={busy}>Cancel</button>
      <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save voucher'}</button>
    </div>
  </form>
}
