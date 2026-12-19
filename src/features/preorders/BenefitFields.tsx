import { useRef, useState } from 'react'
import { Choice, Entry, field, Notes } from '../../admin/shipments/components'
import { eventTimestamp } from '../../admin/shipments/tracking'
import { benefitKinds, benefitStatuses, type CampaignBenefit } from './benefits.ts'
import { localTime } from './WorkspaceForms'

export function readBenefits(data: FormData): CampaignBenefit[] {
  return data.getAll('benefitRow').map(value => {
    const get = (name: string) => field(data, `benefit-${value}-${name}`)
    return { kind: get('kind') as CampaignBenefit['kind'], status: get('status') as CampaignBenefit['status'],
      name: get('name'), description: get('description'), eligibility: get('eligibility'), quantity: get('quantity'),
      order: Number(get('order')), from: eventTimestamp(get('from')), through: eventTimestamp(get('through')) }
  })
}

export function BenefitFields({ existing = [] }: { existing?: readonly CampaignBenefit[] }) {
  const [rows, setRows] = useState(() => existing.map((benefit, id) => ({ id, benefit: benefit as CampaignBenefit | undefined })))
  const next = useRef(existing.length)
  return <fieldset>
    <legend>Campaign benefits</legend>
    <p>Mark a benefit available only when a quantity is documented. A benefit listing does not allocate units.</p>
    {rows.map(({ id, benefit }) => {
      const name = (key: string) => `benefit-${id}-${key}`
      return <fieldset key={id}>
        <legend>{benefit?.name ?? 'New benefit'}</legend>
        <input type="hidden" name="benefitRow" value={id} />
        <Entry name={name('name')} label="Benefit name" value={benefit?.name} required />
        <Notes name={name('description')} label="Benefit description" value={benefit?.description} required />
        <Notes name={name('eligibility')} label="Benefit eligibility" value={benefit?.eligibility} required />
        <Choice name={name('kind')} label="Benefit type" values={benefitKinds} initial={benefit?.kind} />
        <Choice name={name('status')} label="Benefit status" values={benefitStatuses} initial={benefit?.status} />
        <Entry name={name('quantity')} label="Documented benefit quantity (optional)" value={benefit?.quantity} />
        <Entry name={name('order')} label="Display order" value={String(benefit?.order ?? id + 1)} required />
        <Entry name={name('from')} label="Benefit starts in Manila" type="datetime-local" value={localTime(benefit?.from)} required />
        <Entry name={name('through')} label="Benefit ends in Manila" type="datetime-local" value={localTime(benefit?.through)} required />
        <button type="button" className="row-action" onClick={() => setRows(rows.filter(row => row.id !== id))}>Remove benefit</button>
      </fieldset>
    })}
    <button type="button" className="row-action" disabled={rows.length >= 20} onClick={() => {
      const id = next.current++
      setRows([...rows, { id, benefit: undefined }])
    }}>Add benefit</button>
  </fieldset>
}
