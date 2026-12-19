import { BenefitFields, readBenefits } from './BenefitFields'
import { campaignDateFields } from './benefits.ts'
import { useState } from 'react'
import { formatQuoted } from '../../admin/purchase-orders/money'
import { originalDecimal } from '../../admin/payables/money'
import { branches } from '../../admin/model'
import { Choice, Entry, field, Notes, ShipmentFormAction } from '../../admin/shipments/components'
import { eventTimestamp } from '../../admin/shipments/tracking'
import { exceptionReasons, versionOf, type Campaign, type Context, type Reservation } from './model'
import type { CampaignInput, Command } from './commands'

export type Save = (command: Command) => string | undefined
export const pesos = (value: bigint) => formatQuoted(value, 'PHP')
const manila = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
export const localTime = (at?: string) => at ? manila.format(new Date(at)).replace(' ', 'T') : undefined

export function CampaignForm({ existing, catalog, save }: { existing?: Campaign; catalog: Context['catalog']; save: Save }) {
  const version = existing && versionOf(existing)
  const terms = version?.terms
  const [productId, setProduct] = useState(existing?.productId ?? '')
  const [variantId, setVariant] = useState(existing?.variantId ?? '')
  const [arrangement, setArrangement] = useState<TermsArrangement>(terms?.arrangement ?? 'Full payment')
  const product = catalog.find(item => item.id === productId)
  const variant = product?.variants.find(item => item.id === variantId)
  return <ShipmentFormAction label={existing ? 'Save campaign revision' : 'Create campaign draft'} save={data => {
    const read = (name: string) => field(data, name)
    const input: CampaignInput = { productId, variantId, arrangement, reference: read('campaignRef'), name: read('campaignName'),
      description: read('campaignDescription'), notes: read('campaignNotes'), price: read('campaignPrice'), cap: read('campaignCap'), perCustomer: read('perCustomer'),
      opens: eventTimestamp(read('campaignOpens')), closes: eventTimestamp(read('campaignCloses')), supplierDay: read('supplierDay'),
      dates: { official: read('official'), dispatch: read('dispatch'), international: read('international'), customs: read('customs'), branch: read('branch') },
      benefits: readBenefits(data),
      fulfillFrom: read('fulfillFrom'), fulfillThrough: read('fulfillThrough'), down: read('down'), initialDeadline: eventTimestamp(read('initialDeadline')),
      balanceDeadline: eventTimestamp(read('balanceDeadline')), policy: read('paymentPolicy'), supplementary: data.has('supplementary'),
      branches: branches.filter(branch => data.has('branch-' + branch)), modes: (['Pickup', 'Delivery'] as const).filter(mode => data.has('mode-' + mode)) }
    return save({ type: 'campaign', id: existing?.id, input, reason: read('editReason') })
  }} success={existing ? 'Campaign revision recorded.' : 'Campaign draft created.'}>
    <label>Catalog product<select name="campaignProduct" value={productId} disabled={Boolean(existing)} required onChange={event => { setProduct(event.target.value); setVariant('') }}>
      <option value="">Choose product</option>{catalog.filter(item => !item.archived && item.published !== false).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <label>Catalog variant<select name="campaignVariant" value={variantId} disabled={Boolean(existing)} required onChange={event => setVariant(event.target.value)}>
      <option value="">Choose variant</option>{product?.variants.filter(item => item.available !== false && item.sellable !== false).map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
    <Entry name="campaignRef" label="Campaign reference" value={existing?.reference} required />
    <Entry name="campaignName" label="Campaign name" value={version?.name} required />
    <Notes name="campaignDescription" label="Public campaign description" value={version?.description} required />
    <Notes name="campaignNotes" label="Administrator notes" value={version?.notes} />
    <Entry key={variantId} name="campaignPrice" label="Campaign unit price PHP" value={terms ? originalDecimal(terms.price, 'PHP') : product && String(variant?.price ?? product.price)} required />
    <Entry name="campaignCap" label="Campaign reservation cap" value={terms && String(terms.cap)} required />
    <Entry name="perCustomer" label="Optional cap per customer" value={terms?.perCustomer ? String(terms.perCustomer) : undefined} />
    <Entry name="campaignOpens" label="Opens in Manila" type="datetime-local" value={localTime(terms?.opens)} required />
    <Entry name="campaignCloses" label="Closes in Manila" type="datetime-local" value={localTime(terms?.closes)} required />
    <Entry name="supplierDay" label="Legacy supplier fulfillment estimate (optional)" type="date" value={terms?.supplierDay} />
    {campaignDateFields.map(([key, label]) => <Entry key={key} name={key} label={label} type="date" value={terms?.dates?.[key]} />)}
    <BenefitFields existing={terms?.benefits} />
    <Entry name="fulfillFrom" label="Estimated customer fulfillment from" type="date" value={terms?.fulfillFrom} required />
    <Entry name="fulfillThrough" label="Estimated customer fulfillment through" type="date" value={terms?.fulfillThrough} required />
    <label>Fictional payment arrangement<select name="arrangement" value={arrangement} onChange={event => setArrangement(event.target.value as TermsArrangement)}>
      <option>Full payment</option><option>Down payment</option></select></label>
    <Entry name="paymentPolicy" label="Fictional approved terms reference" value={terms?.policy} required />
    <Entry name="initialDeadline" label="Initial payment deadline in Manila" type="datetime-local" value={localTime(terms?.initialDeadline)} required />
    {arrangement === 'Down payment' && <><Entry name="down" label="Configured down payment per unit PHP" value={terms?.down ? originalDecimal(terms.down, 'PHP') : undefined} required />
      <Entry name="balanceDeadline" label="Remaining balance deadline in Manila" type="datetime-local" value={localTime(terms?.balanceDeadline)} required /></>}
    <label><input type="checkbox" name="supplementary" defaultChecked={terms?.supplementary} /> Permit supplementary verification within each installment</label>
    <fieldset><legend>Eligible branches</legend>{branches.map(branch => <label key={branch}><input type="checkbox" name={'branch-' + branch}
      defaultChecked={terms?.branches.includes(branch)} /> {branch}</label>)}</fieldset>
    <fieldset><legend>Accepted fulfillment options</legend>{(['Pickup', 'Delivery'] as const).map(mode => <label key={mode}><input type="checkbox" name={'mode-' + mode}
      defaultChecked={terms?.modes.includes(mode)} /> {mode}</label>)}</fieldset>
    <Notes name="editReason" label="Creation or revision reason" required />
  </ShipmentFormAction>
}
type TermsArrangement = CampaignInput['arrangement']

export function ExceptionRequest({ row, save }: { row: Reservation; save: Save }) {
  return <details><summary>Request an exception review</summary>
    <p>Pre-orders are non-refundable once placed. An Administrator can review exceptional circumstances through the existing customer protection policies.</p>
    <ShipmentFormAction label="Request pre-order review" save={data => save({ type: 'review', id: row.id,
      category: field(data, 'exceptionCategory') as typeof exceptionReasons[number], detail: field(data, 'exceptionDetail') })} reset success="Fictional exception request recorded.">
      <Choice name="exceptionCategory" label="Review category" values={exceptionReasons} />
      <Notes name="exceptionDetail" label="Supporting circumstances or fictional reference" required />
    </ShipmentFormAction>
  </details>
}
