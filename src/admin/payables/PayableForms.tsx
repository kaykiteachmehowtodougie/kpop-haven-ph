import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { PageHeading, PanelHead } from '../components/Workspace'
import { currentVersion } from '../purchase-orders/model'
import { chargeKeys, chargeLabels, formatQuoted } from '../purchase-orders/money'
import { Choice, Entry, field, Notes, ShipmentFormAction } from '../shipments/components'
import { supplierCurrencies, type SupplierCurrency } from '../suppliers/model'
import type { PoActor } from '../purchase-orders/model'
import type { Rate } from '../suppliers/quotation'
import type { PayablesAction } from './commands'
import { invoiceBalance } from './ledger'
import { invoiceVersion, payablesPath, type Invoice, type Payables } from './model'
import { originalDecimal, type ChargeCategory } from './money'
import { approvedOrder, orderEvidence, type PayablesContext } from './reconciliation'
import { dispatchPayables } from './store'

export type WorkspacePayables = Omit<PayablesContext, 'actor' | 'key' | 'at'> & { actor: PoActor }
export type SavePayables = (command: PayablesAction) => string | undefined
export function PayableActionForm({ label, save, read, children, reset = true }: {
  label: string; save: SavePayables; read: (data: FormData) => PayablesAction; children: ReactNode; reset?: boolean
}) {
  return <ShipmentFormAction label={label} save={data => save(read(data))} success="Supplier finance update recorded." reset={reset}>
    {children}
  </ShipmentFormAction>
}

function FxField({ rates, currency, day, initial }: { rates: readonly Rate[]; currency: SupplierCurrency; day: string; initial?: string }) {
  const eligible = rates.filter(rate => rate.base === currency && rate.effectiveOn <= day)
  if (currency === 'PHP') return <p>PHP identity rate · PHP 1 per PHP</p>
  return <label>Recorded FX snapshot<select name="rateId" key={currency + ':' + day} defaultValue={initial ?? ''} required>
    <option value="">Choose fictional {currency} rate</option>
    {eligible.map(rate => <option key={rate.id} value={rate.id}>
      PHP {rate.rate} · {rate.source} · {rate.effectiveOn} · {rate.status}
    </option>)}
  </select></label>
}

const newLine = () => ({ key: crypto.randomUUID(), lineId: '', units: '', price: '' })
const newCharge = () => ({ key: crypto.randomUUID(), category: 'shipping' as ChargeCategory, amount: '', reference: '', description: '' })

export default function InvoiceForm({ context, state, invoice }: { context: WorkspacePayables; state: Payables; invoice?: Invoice }) {
  const [query] = useSearchParams()
  const prior = invoice && invoiceVersion(invoice)
  const orders = context.orders.filter(approvedOrder)
  const initialOrder = orders.find(item => item.id === (invoice?.orderId ?? query.get('po')))
  const [orderId, setOrderId] = useState(initialOrder?.id ?? '')
  const [currency, setCurrency] = useState<SupplierCurrency>(prior?.total.currency ?? (initialOrder ? currentVersion(initialOrder).currency : 'PHP'))
  const [day, setDay] = useState(prior?.invoiceDay ?? context.today)
  const [lines, setLines] = useState(prior?.lines.map(item => ({ key: item.lineId, lineId: item.lineId, units: String(item.units),
    price: originalDecimal(item.price, prior.total.currency) })) ?? [newLine()])
  const [charges, setCharges] = useState(prior?.charges.map((item, index) => ({
    key: String(index), ...item, amount: originalDecimal(item.amount, prior.total.currency),
  })) ?? [])
  const [shipmentIds, setShipmentIds] = useState<string[]>([...prior?.shipmentIds ?? []])
  const [issue, setIssue] = useState('')
  const navigate = useNavigate()
  const order = orders.find(item => item.id === orderId)
  const version = order && currentVersion(order)
  const { shipments, receipts } = order && version ? orderEvidence(context, order, version.id) : { shipments: [], receipts: [] }
  const back = invoice ? payablesPath + '/invoices/' + invoice.id : payablesPath
  const changeLine = (key: string, update: Partial<ReturnType<typeof newLine>>) =>
    setLines(current => current.map(row => row.key === key ? { ...row, ...update } : row))
  const changeCharge = (key: string, update: Partial<ReturnType<typeof newCharge>>) =>
    setCharges(current => current.map(row => row.key === key ? { ...row, ...update } : row))
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const input = { supplierReference: field(data, 'supplierReference'), invoiceDay: day, dueDay: field(data, 'dueDay'),
      terms: field(data, 'terms'), notes: field(data, 'notes'), currency, rateId: field(data, 'rateId'),
      shipmentIds, receiptIds: data.getAll('receiptIds').map(String),
      lines: lines.map(({ lineId, units, price }) => ({ lineId, units, price })),
      charges: charges.map(({ category, amount, reference, description }) => ({ category, amount, reference, description })),
    }
    const result = dispatchPayables(invoice ? { type: 'revise', invoiceId: invoice.id, input, reason: field(data, 'reason') }
      : { type: 'invoice', orderId, versionId: version?.id ?? '', reference: field(data, 'reference'), input }, state.audit.length, context)
    if ('error' in result) setIssue(result.error)
    else navigate(payablesPath + '/invoices/' + result.id)
  }
  return <>
    <PageHeading title={invoice ? 'Revise supplier invoice' : 'Register supplier invoice'} description="Draft supplier invoice for an approved PO version.">
      <Link to={back} className="row-action">Back</Link>
    </PageHeading>
    <form onSubmit={submit} className="panel data-panel admin-form shipment-action-form">
      <PanelHead title="Invoice and purchasing evidence" />
      <div className="shipment-fields">
        {invoice ? <><p>{invoice.reference} · {invoice.orderReference} · {invoice.supplier.name}</p><Notes name="reason" label="Invoice revision reason" required /></> :
          <><Entry name="reference" label="Invoice reference" required />
            <label>Approved purchase order<select name="orderId" required value={orderId} onChange={event => {
              const selected = orders.find(item => item.id === event.target.value)
              setOrderId(event.target.value)
              setCurrency(selected ? currentVersion(selected).currency : 'PHP')
              setLines([newLine()])
              setShipmentIds([])
            }}>
              <option value="">Select approved PO</option>
              {orders.map(item => <option key={item.id} value={item.id}>{item.reference} · {item.supplier.name} · {item.destination}</option>)}
            </select></label></>}
        <Entry name="supplierReference" label="Supplier invoice reference" value={prior?.supplierReference} required />
        <label>Invoice date<input name="invoiceDay" type="date" value={day} onChange={event => setDay(event.target.value)} required /></label>
        <Entry name="dueDay" label="Invoice due date" type="date" value={prior?.dueDay ?? context.today} required />
        <label>Original invoice currency<select name="invoiceCurrency" value={currency} onChange={event => setCurrency(event.target.value as SupplierCurrency)}>
          {supplierCurrencies.map(item => <option key={item}>{item}</option>)}
        </select></label>
        <FxField rates={context.rates} currency={currency} day={day} initial={prior?.total.fx.id} />
        <Entry name="terms" label="Supplier payment terms" value={prior?.terms} />
        <Notes label="Internal invoice notes" value={prior?.notes} />
      </div>
      <fieldset className="shipment-line">
        <legend>Linked shipment and receiving references</legend>
        {!shipments.length && <p>No dispatched shipment evidence for this PO version.</p>}
        {shipments.map(item => <div key={item.id} className="payable-source">
          <label><input type="checkbox" name="shipmentIds" value={item.id} checked={shipmentIds.includes(item.id)}
            onChange={event => {
              const enabled = event.target.checked
              setShipmentIds(ids => enabled ? [...ids, item.id] : ids.filter(id => id !== item.id))
            }} /> Shipment {item.reference}</label>
          {shipmentIds.includes(item.id) && receipts.filter(receipt => receipt.shipmentId === item.id).map(receipt =>
            <label key={receipt.id}><input type="checkbox" name="receiptIds" value={receipt.id} defaultChecked={prior?.receiptIds.includes(receipt.id)} />
              {' '}Receipt {receipt.reference}</label>)}
        </div>)}
      </fieldset>
      <PanelHead title="Invoiced merchandise" description="Enter the fictional invoice quantity and unit price. Reconciliation compares them with the approved PO." />
      {lines.map((item, index) => <fieldset className="shipment-line payable-invoice-line" key={item.key}>
        <legend>Invoice line {index + 1}</legend><div className="shipment-fields">
          <label>Approved PO line<select required value={item.lineId} onChange={event => changeLine(item.key, { lineId: event.target.value })}>
            <option value="">Select PO line</option>
            {version?.lines.map(line => <option key={line.id} value={line.id}>{line.quote.productName} · {line.quote.variantName} · {String(line.units)} ordered</option>)}
          </select></label>
          <label>Invoiced quantity<input data-invoice="units" inputMode="numeric" value={item.units} required
            onChange={event => changeLine(item.key, { units: event.target.value })} /></label>
          <label>Invoice unit price<input data-invoice="price" inputMode="decimal" value={item.price} required
            onChange={event => changeLine(item.key, { price: event.target.value })} /></label>
        </div>
        <button type="button" className="row-action" disabled={lines.length === 1} onClick={() => setLines(current => current.filter(row => row.key !== item.key))}>
          Remove invoice line {index + 1}</button>
      </fieldset>)}
      <button type="button" className="row-action" onClick={() => setLines(current => [...current, newLine()])}>Add invoice line</button>
      <PanelHead title="Documented additional charges" />
      {charges.map((item, index) => <fieldset className="shipment-line" key={item.key}>
        <legend>Charge {index + 1}</legend><div className="shipment-fields">
          <label>Charge category<select value={item.category} onChange={event => changeCharge(item.key, { category: event.target.value as ChargeCategory })}>
            {chargeKeys.map(key => <option key={key} value={key}>{chargeLabels[key]}</option>)}
          </select></label>
          <label>Charge amount<input required value={item.amount} onChange={event => changeCharge(item.key, { amount: event.target.value })} /></label>
          <label>Evidence reference<input required value={item.reference} onChange={event => changeCharge(item.key, { reference: event.target.value })} /></label>
          <label>Charge description<input required value={item.description} onChange={event => changeCharge(item.key, { description: event.target.value })} /></label>
        </div>
        <button type="button" className="row-action" onClick={() => setCharges(current => current.filter(row => row.key !== item.key))}>Remove charge {index + 1}</button>
      </fieldset>)}
      <div className="shipment-actions">
        <button type="button" className="row-action" onClick={() => setCharges(current => [...current, newCharge()])}>Add documented charge</button>
        <button type="submit" className="row-action primary-action">{invoice ? 'Save invoice revision' : 'Save invoice draft'}</button>
      </div>
      {issue && <p role="alert" className="error">{issue}</p>}
    </form>
  </>
}

export function PaymentForm({ context, state }: { context: WorkspacePayables; state: Payables }) {
  const [params] = useSearchParams()
  const outstanding = state.invoices.filter(item => invoiceBalance(state, item).outstanding > 0n)
  const [invoiceId, setInvoiceId] = useState(params.get('invoice') ?? '')
  const [day, setDay] = useState(context.today)
  const invoice = outstanding.find(item => item.id === invoiceId)
  const currency = invoice ? invoiceVersion(invoice).total.currency : 'PHP'
  const navigate = useNavigate()
  return <>
    <PageHeading title="Record supplier payment" description="Fictional transaction reference for verification and later allocation.">
      <Link className="row-action" to={payablesPath}>Back to accounts payable</Link>
    </PageHeading>
    <section className="panel data-panel"><ShipmentFormAction label="Record fictional payment" save={data => {
      const result = dispatchPayables({ type: 'payment', invoiceId, reference: field(data, 'paymentReference'),
        transaction: field(data, 'transaction'), date: day, currency, rateId: field(data, 'rateId'), amount: field(data, 'paymentAmount'),
        method: field(data, 'method'), notes: field(data, 'notes') }, state.audit.length, context)
      if ('error' in result) return result.error
      navigate(payablesPath + '/payments/' + result.id)
    }}>
      <Entry name="paymentReference" label="Payment reference" required />
      <label>Related approved invoice<select name="paymentInvoice" value={invoiceId} required onChange={event => setInvoiceId(event.target.value)}>
        <option value="">Choose invoice</option>
        {outstanding.map(item => <option key={item.id} value={item.id}>{item.reference} · {item.supplier.name} · {formatQuoted(invoiceBalance(state, item).outstanding, invoiceVersion(item).total.currency)}</option>)}
      </select></label>
      <label>Payment date<input type="date" name="paymentDate" value={day} onChange={event => setDay(event.target.value)} required /></label>
      <p>Original payment currency · {invoice ? currency : 'Choose an invoice'}</p>
      <FxField rates={context.rates} currency={currency} day={day} />
      <Choice name="method" label="Fictional payment method" values={context.methods} />
      <Entry name="paymentAmount" label="Payment amount" required />
      <Entry name="transaction" label="Transaction reference" required />
      <Notes label="Payment notes" />
    </ShipmentFormAction></section>
  </>
}
