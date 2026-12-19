import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { PageHeading, PanelHead } from '../components/Workspace'
import { procurementEligible, supplierName } from '../suppliers/model'
import { canAccessDestination, currentVersion, destinations, purchaseOrderPath, quoteIssue,
  type PoActor, type PoContext, type PoLineInput, type PurchaseOrder } from './model'
import { dispatchPo } from './store'

export type WorkspacePoContext = Omit<PoContext, 'key' | 'at' | 'actor'> & { actor: PoActor }

type FormLine = PoLineInput & { key: string }
const blankLine = (): FormLine => ({ key: crypto.randomUUID(), quoteId: '', units: '' })
const field = (data: FormData, key: string) => String(data.get(key) ?? '')

export default function PurchaseOrderForm({ context, order }: { context: WorkspacePoContext; order?: PurchaseOrder }) {
  const prior = order && currentVersion(order)
  const [supplierId, setSupplierId] = useState(order?.supplier.id ?? '')
  const [lines, setLines] = useState<FormLine[]>(() => prior?.lines.map(line => ({
    key: line.id, quoteId: line.quote.id, units: String(line.units),
  })) ?? [blankLine()])
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const back = order ? purchaseOrderPath + '/' + order.id : purchaseOrderPath
  const eligible = context.procurement.quotes.filter(quote => quote.supplierId === supplierId && !quoteIssue(context, quote))
  const supplier = context.suppliers.find(item => item.id === supplierId)

  function updateLine(key: string, update: Partial<PoLineInput>) {
    setLines(current => current.map(line => line.key === key ? { ...line, ...update } : line))
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const details = { requestedOn: field(fields, 'requestedOn'), notes: field(fields, 'notes'),
      internalNotes: field(fields, 'internalNotes'), supportReference: field(fields, 'supportReference') }
    const result = dispatchPo(order ? { type: 'revise', id: order.id, expectedEvents: order.events.length, details, lines,
      reason: field(fields, 'revisionReason') } : { type: 'create', input: { ...details, lines,
      reference: field(fields, 'reference'), supplierId, destination: field(fields, 'destination') } }, context)
    if ('error' in result) setError(result.error)
    else navigate(purchaseOrderPath + '/' + result.id)
  }

  return <>
    <PageHeading title={order ? 'Revise ' + order.reference : 'Prepare purchase order'}
      description="Fictional draft using recorded supplier quotations.">
      <Link className="row-action" to={back}>Back</Link>
    </PageHeading>
    <form className="panel data-panel admin-form po-form" onSubmit={submit}>
      <PanelHead title="Order details" />
      <div className="po-fields">
        {order ? <p>{order.supplier.name} · {order.destination}</p> : <>
          <label>PO reference<input name="reference" required maxLength={32} placeholder="DEMO-PO-01" /></label>
          <label>Supplier<select name="supplier" required value={supplierId} onChange={event => {
            setSupplierId(event.target.value)
            setLines([blankLine()])
          }}>
            <option value="">Select active supplier</option>
            {context.suppliers.filter(procurementEligible).map(item => <option key={item.id} value={item.id}>{supplierName(item)}</option>)}
          </select></label>
          <label>Destination branch<select name="destination" required defaultValue={context.actor.branch ?? ''}>
            <option value="">Select destination</option>
            {destinations.filter(item => canAccessDestination(context.actor, item)).map(item => <option key={item}>{item}</option>)}
          </select></label>
        </>}
        <label>Requested delivery date<input type="date" name="requestedOn" defaultValue={prior?.requestedOn ?? context.today} required /></label>
        <label>Supporting quotation reference<input name="supportReference" defaultValue={prior?.supportReference} maxLength={200} /></label>
        <label>Procurement notes<textarea name="notes" defaultValue={prior?.notes} maxLength={2000} /></label>
        <label>Internal procurement notes<textarea name="internalNotes" defaultValue={prior?.internalNotes} maxLength={2000} /></label>
        {order && <label>Revision reason<textarea name="revisionReason" required maxLength={500} /></label>}
      </div>
      <PanelHead title="Quoted products and quantities" description="Select exact product and variant quotations from one supplier and one currency." />
      {supplier && eligible.length === 0 && <p role="status">This supplier has no currently eligible quotations.</p>}
      {lines.map((line, index) => {
        const historic = prior?.lines.find(item => item.quote.id === line.quoteId)?.quote
        const quote = historic ?? eligible.find(item => item.id === line.quoteId)
        const choices = historic && !eligible.some(item => item.id === historic.id) ? [historic, ...eligible] : eligible
        return <fieldset className="po-line" key={line.key}>
          <legend>Line {index + 1}</legend>
          <div className="po-fields">
            <label>Quotation version {index + 1}<select required value={line.quoteId}
              onChange={event => updateLine(line.key, { quoteId: event.target.value })}>
              <option value="">Select quotation</option>
              {choices.map(item => <option key={item.id} value={item.id}>
                {item.reference} · {item.productName} · {item.variantName} · {item.currency} {item.unitPrice}
                {quoteIssue(context, item) ? ' · Review required' : ''}
              </option>)}
            </select></label>
            <label>Quantity {index + 1}<input required inputMode="numeric" pattern="[0-9]{1,8}" value={line.units}
              onChange={event => updateLine(line.key, { units: event.target.value })} /></label>
          </div>
          {quote && <p>{quote.supplierCode} · MOQ {quote.minimum} · Available {quote.available || 'unspecified'}</p>}
          {quote && quoteIssue(context, quote) && <p role="status">{quoteIssue(context, quote)}</p>}
          <button type="button" className="row-action" disabled={lines.length === 1}
            onClick={() => setLines(current => current.filter(item => item.key !== line.key))}>Remove line {index + 1}</button>
        </fieldset>
      })}
      <div className="po-actions">
        <button type="button" className="row-action" onClick={() => setLines(current => [...current, blankLine()])}>Add line</button>
        <button type="submit" className="row-action primary-action">{order ? 'Save revision' : 'Save draft'}</button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </form>
  </>
}
