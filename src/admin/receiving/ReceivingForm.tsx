import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { DataTable, PageHeading, PanelHead } from '../components/Workspace'
import type { PoActor } from '../purchase-orders/model'
import { Choice, Entry, field, manilaClock, Notes } from '../shipments/components'
import type { ReceivingContext, CountInput } from './commands'
import { currentCounts, readyAt, receivingBalance, receivingPath, type Receipt } from './model'
import { dispatchReceiving } from './store'

export type WorkspaceReceiving = Omit<ReceivingContext, 'key' | 'at' | 'actor'> & { actor: PoActor; employees: Record<string, string> }
const amount = (value: bigint) => String(value)

export default function ReceivingForm({ context, receipts, receipt }: {
  context: WorkspaceReceiving; receipts: readonly Receipt[]; receipt?: Receipt
}) {
  const [query] = useSearchParams()
  const [shipmentId, setShipmentId] = useState(receipt?.shipmentId ?? query.get('shipment') ?? '')
  const [issue, setIssue] = useState('')
  const navigate = useNavigate()
  const eligible = context.shipments.filter(item => readyAt(item) &&
    item.manifest.some(line => receivingBalance(receipts, item.id, line, receipt?.id).remaining > 0n))
  const shipment = eligible.find(item => item.id === shipmentId)
  const lines = shipment?.manifest.map(line => ({ line, balance: receivingBalance(receipts, shipment.id, line, receipt?.id) })) ?? []
  const back = receipt ? receivingPath + '/' + receipt.id : receivingPath

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const counts: CountInput[] = lines.filter(({ line, balance }) => balance.remaining > 0n &&
      ['physical', 'damaged', 'incorrect', 'missing'].some(name => field(data, line.id + name).trim() && Number(field(data, line.id + name)) !== 0))
      .map(({ line }) => ({ lineId: line.id, physical: field(data, line.id + 'physical'), damaged: field(data, line.id + 'damaged'),
        incorrect: field(data, line.id + 'incorrect'), missing: field(data, line.id + 'missing'), evidence: field(data, line.id + 'evidence'),
        notes: field(data, line.id + 'notes') }))
    const result = dispatchReceiving(receipt
      ? { type: 'count', id: receipt.id, expected: receipt.audit.length, counts, reason: field(data, 'reason') }
      : { type: 'register', reference: field(data, 'reference'), shipmentId, receivedAt: field(data, 'receivedAt'),
        deliveryReference: field(data, 'deliveryReference'), manifestReference: field(data, 'manifestReference'), notes: field(data, 'notes'), counts }, context)
    if ('error' in result) setIssue(result.error)
    else navigate(receivingPath + '/' + result.id)
  }

  return <>
    <PageHeading title={receipt ? 'Correct receiving quantities' : 'Register goods receipt'}
      description="Count fictional goods from a shipment ready for receiving.">
      <Link className="row-action" to={back}>Back to receiving</Link>
    </PageHeading>
    <form className="admin-form panel data-panel shipment-action-form" onSubmit={submit}>
      <div className="shipment-fields">
        {receipt ? <><p>{receipt.reference} · {receipt.shipmentReference}</p><Notes name="reason" label="Count correction reason" required /></> : <>
          <Entry name="reference" label="Receiving reference" required />
          <label>Ready shipment<select name="shipmentId" value={shipmentId} required onChange={event => setShipmentId(event.target.value)}>
            <option value="">Select shipment</option>
            {eligible.map(item => <option key={item.id} value={item.id}>{item.reference} · {item.supplierName} · {item.branch}</option>)}
          </select></label>
          <Entry name="receivedAt" label="Receiving date and time (Manila)" value={manilaClock()} type="datetime-local" required />
          <Entry key={shipmentId + '-delivery'} name="deliveryReference" label="Expected delivery reference" required
            value={shipment?.domestic.at(-1)?.tracking || shipment?.registration.tracking} />
          <Entry key={shipmentId + '-manifest'} name="manifestReference" label="Manifest reference" required
            value={shipment?.registration.commercialReference || shipment?.reference} />
          <Notes label="Receiving notes" />
        </>}
      </div>
      <PanelHead title="Verify shipment manifest" description="Counted units enter inspection. Missing quantities are recorded separately from physical custody." />
      <DataTable label="Receiving manifest balances" columns={['Purchase order and line', 'Product and variant', 'Supplier code', 'PO qty', 'Dispatched',
        'Previously received', 'Remaining receivable', 'Reported missing']}
        empty={lines.length ? undefined : 'Select an eligible shipment with remaining quantities.'}>
        {lines.map(({ line, balance }) => <tr key={line.id}><td>{line.orderReference}<small>{line.lineId}</small></td>
          <td>{line.product} · {line.variant}</td><td>{line.supplierCode}</td><td>{amount(line.ordered)}</td>
          <td>{amount(line.units)}</td><td>{amount(balance.received)}</td><td>{amount(balance.remaining)}</td><td>{amount(balance.missing)}</td></tr>)}
      </DataTable>
      {lines.filter(item => item.balance.remaining > 0n).map(({ line }, index) => {
        const prior = receipt && currentCounts(receipt).find(item => item.allocation.id === line.id)
        return <fieldset className="shipment-line receiving-count" key={line.id}>
          <legend>{line.orderReference} · {line.product} · {line.variant}</legend>
          <div className="shipment-fields">
            {([['physical', 'Physical quantity counted'], ['damaged', 'Damaged at count'],
              ['incorrect', 'Incorrect at count'], ['missing', 'New missing quantity']] as const).map(([name, label]) =>
              <label key={name}>{label} {index + 1}<input name={line.id + name} data-count={name} inputMode="numeric"
                pattern="[0-9]{1,8}" defaultValue={prior ? amount(prior[name]) : ''} /></label>)}
            <Entry name={line.id + 'evidence'} label={'Count evidence reference ' + (index + 1)} value={prior?.evidence} />
            <Notes name={line.id + 'notes'} label={'Count notes ' + (index + 1)} value={prior?.notes} />
          </div>
        </fieldset>
      })}
      <button type="submit" className="row-action primary-action">{receipt ? 'Save count correction' : 'Record goods receipt'}</button>
      {issue && <p role="alert" className="error">{issue}</p>}
    </form>
  </>
}

export function ManifestChoice({ context, shipmentId, name, label }: { context: WorkspaceReceiving; shipmentId: string; name: string; label: string }) {
  const lines = context.shipments.find(item => item.id === shipmentId)?.manifest ?? []
  return <Choice name={name} label={label} values={lines.map(item => item.id)}
    display={id => {
      const item = lines.find(line => line.id === id)!
      return item.orderReference + ' · ' + item.product + ' · ' + item.variant
    }} />
}
