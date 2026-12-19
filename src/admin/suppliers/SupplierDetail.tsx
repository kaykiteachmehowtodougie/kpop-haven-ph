import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { DataTable, PageHeading, PanelHead, Status } from '../components/Workspace'
import { useAdmin } from '../context'
import { SupplierPurchaseOrderHistory } from '../purchase-orders/PurchaseOrderDirectory'
import { SupplierShipments } from '../shipments/LinkedShipments'
import { SupplierReceiving } from '../receiving/ReceivingLinks'
import { SupplierFinanceHistory } from '../payables/PayablesLinks'
import { SupplierContactForm, SupplierDocumentForm, SupplierOfferForm, SupplierSelect } from './forms'
import { countryName, historySections, procurementEligible, supplierClassification, supplierName, supplierStatuses,
  type Supplier, type SupplierProduct, type SupplierStatus } from './model'
import type { SupplierSave } from './SupplierWorkspace'
import SupplierQuoteHistory from './SupplierQuoteHistory'

const dateTime = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })
const timestamp = (value: string) => dateTime.format(new Date(value))

export default function SupplierDetail({ supplier, products, save }: { supplier: Supplier; products: readonly SupplierProduct[]; save: SupplierSave }) {
  const { preview } = useAdmin()
  const actor = preview?.actor && { ...preview.actor, verified: preview.security.entryAllowed }
  const [editor, setEditor] = useState<{ section: 'contact' | 'offer' | 'document'; itemId?: string }>()
  const [message, setMessage] = useState('')
  const [statusError, setStatusError] = useState('')
  const [nextStatus, setNextStatus] = useState(supplier.status)
  const contact = supplier.contacts.find(row => row.id === editor?.itemId)
  const offer = supplier.offers.find(row => row.id === editor?.itemId)
  const document = supplier.documents.find(row => row.id === editor?.itemId)
  const id = supplier.id
  function closeEditor() { setEditor(undefined) }
  function complete(error: string | undefined, success: string) {
    if (error) return error
    closeEditor()
    setMessage(success)
  }
  function changeStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const error = save({ type: 'status', id, status: nextStatus, reason: String(data.get('reason') ?? '') })
    setStatusError(error ?? '')
    if (!error) {
      event.currentTarget.reset()
      setMessage('Supplier status updated.')
    }
  }
  return <>
    <PageHeading title={supplierName(supplier)} description={`${supplier.code} · ${countryName(supplier.country)} · Fictional supplier profile`}>
      <Link to="/admin/suppliers" className="row-action">Supplier directory</Link>
      <Link to={'/admin/supplier-performance?supplier=' + encodeURIComponent(id)} className="row-action">Supplier scorecard</Link>
      <Link to="edit" className="row-action primary-action">Edit supplier</Link>
    </PageHeading>
    <p className="supplier-message" role="status">{message}</p>
    <div className="supplier-summary">
      <section className="panel data-panel">
        <PanelHead title="Company information"><Status value={supplier.status} /></PanelHead>
        <Facts values={[
          ['Registered name', supplier.legalName], ['Trading name', supplier.tradingName], ['Supplier type', supplier.type],
          ['Country', countryName(supplier.country)], ['Classification', supplierClassification(supplier.country)], ['Contact person', supplier.contactPerson],
          ['Business email', supplier.email], ['Telephone', supplier.phone], ['Website', supplier.website], ['Address', supplier.address],
        ]} />
      </section>
      <section className="panel data-panel">
        <PanelHead title="Commercial and product coverage" />
        <Facts values={[
          ['Primary currency', supplier.currency], ['Accepted payment methods', supplier.paymentMethods], ['Payment terms', supplier.paymentTerms],
          ['Estimated lead time', supplier.leadDays && supplier.leadDays + ' days'], ['Minimum order quantity', supplier.minimum],
          ['Artists and groups', supplier.artists], ['Product categories', supplier.categories], ['Editions and versions', supplier.editions],
          ['Internal notes', supplier.notes],
        ]} />
      </section>
    </div>
    <section className="panel data-panel">
      <PanelHead title="Supplier status" description={procurementEligible(supplier) ? 'Eligible for future procurement selection.'
        : 'Excluded from future procurement selection. Existing history remains visible.'} />
      <form className="admin-form supplier-fields" onSubmit={changeStatus} aria-label="Supplier status form">
        <SupplierSelect name="nextStatus" label="New supplier status" options={supplierStatuses} value={nextStatus}
          onChange={value => setNextStatus(value as SupplierStatus)} />
        <label>Reason for change<input name="reason" maxLength={500} placeholder="Required for deactivation or archival" /></label>
        {statusError && <p className="supplier-error" role="alert">{statusError}</p>}
        <div className="supplier-actions"><button className="row-action primary-action" type="submit">Update supplier status</button></div>
      </form>
    </section>
    <section className="panel data-panel">
      <PanelHead title="Supplier contacts"><button className="row-action" type="button" onClick={() => setEditor({ section: 'contact' })}>Add contact</button></PanelHead>
      {editor?.section === 'contact' && <SupplierContactForm key={editor.itemId ?? 'new'} initial={contact} cancel={closeEditor} save={fields =>
        complete(save({ type: 'contact', id, entryId: editor.itemId, fields }), 'Contact saved.')} />}
      <DataTable label="Supplier contacts" columns={['Contact', 'Email or telephone', 'Preferred method', 'Status', 'Actions']}
        empty={supplier.contacts.length ? undefined : 'No supplier contacts.'}>
        {supplier.contacts.map(item => <tr key={item.id}>
          <td>{item.name}<small>{[item.position, item.primary && 'Primary contact'].filter(Boolean).join(' · ')}</small></td>
          <td>{item.email || '—'}{item.phone && <small>{item.phone}</small>}</td><td>{item.method}</td><td><Status value={item.status} /></td>
          <td><button className="row-action" type="button" aria-label={`Edit contact ${item.name}`}
            onClick={() => setEditor({ section: 'contact', itemId: item.id })}>Edit</button></td>
        </tr>)}
      </DataTable>
    </section>
    <section className="panel data-panel">
      <PanelHead title="Product and variant associations" description="Catalog relationships and Phase 15A sample quote details.">
        <button className="row-action" type="button" onClick={() => setEditor({ section: 'offer' })}>Add association</button>
      </PanelHead>
      {editor?.section === 'offer' && <SupplierOfferForm key={editor.itemId ?? 'new'} initial={offer} products={products} cancel={closeEditor}
        save={fields => complete(save({ type: 'offer', id, entryId: editor.itemId, fields }), 'Product association saved.')} />}
      <DataTable label="Supplier product associations" columns={['Product and variant', 'Supplier product code', 'Quoted unit price', 'Minimum and lead time', 'Last quoted', 'Status', 'Actions']}
        empty={supplier.offers.length ? undefined : 'No supplier product associations.'}>
        {supplier.offers.map(item => <tr key={item.id}>
          <td>{item.productName}<small>{item.variantName}</small>
            {[item.editions, item.artists, item.categories].filter(Boolean).map((value, index) => <small key={index}>{value}</small>)}</td>
          <td>{item.code}{item.description && <small>{item.description}</small>}</td>
          <td>{item.currency} {item.unitPrice}</td><td>{item.minimum || '—'} units<small>{item.leadDays || '—'} days</small></td>
          <td>{item.quotedOn}</td><td><Status value={item.status} /></td>
          <td><button className="row-action" type="button" aria-label={`Edit association ${item.code}`}
            onClick={() => setEditor({ section: 'offer', itemId: item.id })}>Edit</button></td>
        </tr>)}
      </DataTable>
    </section>
    <section className="panel data-panel">
      <PanelHead title="Supplier documentation" description="Fictional references and dates only.">
        <button className="row-action" type="button" onClick={() => setEditor({ section: 'document' })}>Add document metadata</button>
      </PanelHead>
      {editor?.section === 'document' && <SupplierDocumentForm key={editor.itemId ?? 'new'} initial={document} cancel={closeEditor} save={fields =>
        complete(save({ type: 'document', id, entryId: editor.itemId, fields }), 'Document metadata saved.')} />}
      <DataTable label="Supplier document references" columns={['Document type', 'Reference', 'Issued', 'Expires', 'Actions']}
        empty={supplier.documents.length ? undefined : 'No supplier document metadata.'}>
        {supplier.documents.map(item => <tr key={item.id}>
          <td>{item.type}</td><td>{item.reference}{item.description && <small>{item.description}</small>}</td>
          <td>{item.issuedOn || '—'}</td><td>{item.expiresOn || '—'}</td>
          <td><button className="row-action" type="button" aria-label={`Edit document ${item.reference}`}
            onClick={() => setEditor({ section: 'document', itemId: item.id })}>Edit</button></td>
        </tr>)}
      </DataTable>
    </section>
    <section className="panel data-panel">
      <PanelHead title="Supplier activity history" description={`Added ${timestamp(supplier.createdAt)} · Updated ${timestamp(supplier.updatedAt)} · Manila time`} />
      <DataTable label="Supplier activity" columns={['Time', 'Actor', 'Activity', 'Reason']}>
        {[...supplier.activity].reverse().map((event, index) => <tr key={index}><td>{timestamp(event.at)}</td>
          <td>{event.actor === 'preview-administrator' ? 'Fictional Administrator' : event.actor}</td><td>{event.action}</td><td>{event.reason || '—'}</td></tr>)}
      </DataTable>
    </section>
    <SupplierQuoteHistory supplier={supplier} />
    <SupplierPurchaseOrderHistory supplierId={supplier.id} actor={actor} />
    <SupplierShipments supplierId={supplier.id} actor={actor} />
    <SupplierReceiving supplierId={supplier.id} actor={actor} />
    <SupplierFinanceHistory supplier={supplier} actor={actor} />
    <section className="panel data-panel">
      <PanelHead title="Procurement history previews" description="Read-only sample references for future workflows." />
      <div className="supplier-history">{historySections.map(section => {
        const items = supplier.history.filter(item => item.section === section)
        return <details key={section}><summary>{section}</summary>
          {items.length ? <ul>{items.map(item => <li key={item.reference}>{item.reference} · {item.description}</li>)}</ul> : <p>No fictional history for this supplier.</p>}
        </details>
      })}</div>
    </section>
  </>
}

function Facts({ values }: { values: [string, string][] }) {
  return <dl className="supplier-facts">{values.map(([label, value]) =>
    <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}</dl>
}
