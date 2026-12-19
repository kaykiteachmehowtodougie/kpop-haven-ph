import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { DataTable, PageHeading, PanelHead, Status } from '../components/Workspace'
import { SupplierField, SupplierSelect } from './forms'
import { supplierCurrencies, supplierName } from './model'
import { ProcurementFeedback, ProcurementLinks, ProductVariantFields, useProcurementForm } from './ProcurementLinks'
import { dispatchProcurement, useProcurement, type WorkspaceProcurement } from './procurement-store'
import { effectiveQuoteStatus, quoteStatuses, type Quote, type QuoteInput } from './quotation'
import { convertCentavos, formatCentavos } from './quote-money'

export default function Quotations({ context }: { context: WorkspaceProcurement }) {
  const state = useProcurement()
  const [params] = useSearchParams()
  const [filter, setFilter] = useState({ supplier: params.get('supplier') ?? '', product: '', variant: '', currency: '', from: '', to: '' })
  const [editor, setEditor] = useState<Quote | 'new'>()
  const [selected, select] = useState<Quote>()
  const visible = state.quotes.filter(quote => (!filter.supplier || filter.supplier === quote.supplierId) &&
    (!filter.product || filter.product === quote.productId) && (!filter.variant || filter.variant === quote.variantId) &&
    (!filter.currency || filter.currency === quote.currency) && (!filter.from || filter.from <= quote.quotedOn) &&
    (!filter.to || filter.to >= quote.quotedOn)).slice().reverse()
  const historyCatalog = new Map(context.catalog.map(product => [product.id, { ...product, variants: [...product.variants] }]))
  for (const quote of state.quotes) {
    const item = historyCatalog.get(quote.productId) ?? { id: quote.productId, name: quote.productName, variants: [] }
    if (!item.variants.some(variant => variant.id === quote.variantId)) item.variants.push({ id: quote.variantId, label: quote.variantName })
    historyCatalog.set(item.id, item)
  }
  return <>
    <PageHeading title="Supplier quotations" description="Manage fictional quotations and inspect earlier versions.">
      <button type="button" className="row-action primary-action" onClick={() => setEditor('new')}>New quotation</button>
    </PageHeading>
    <ProcurementLinks />
    {editor && <QuoteEditor key={editor === 'new' ? editor : editor.id} context={context}
      previous={editor === 'new' ? undefined : editor} initialSupplier={filter.supplier} close={() => setEditor(undefined)} />}
    <section className="panel data-panel">
      <PanelHead title="Quotation history" />
      <div className="admin-form supplier-fields">
        <label>Supplier<select name="historySupplier" value={filter.supplier} onChange={event => setFilter({ ...filter, supplier: event.target.value })}>
          <option value="">All suppliers</option>{context.suppliers.map(supplier => <option key={supplier.id} value={supplier.id}>{supplierName(supplier)}</option>)}
        </select></label>
        <ProductVariantFields catalog={[...historyCatalog.values()]} productId={filter.product} variantId={filter.variant} filter
          namePrefix="history" change={(product, variant) => setFilter({ ...filter, product, variant })} />
        <SupplierSelect name="historyCurrency" label="Currency" options={supplierCurrencies} value={filter.currency}
          onChange={currency => setFilter({ ...filter, currency })} empty="All currencies" />
        <label>Quoted from<input type="date" value={filter.from} onChange={event => setFilter({ ...filter, from: event.target.value })} /></label>
        <label>Quoted through<input type="date" value={filter.to} onChange={event => setFilter({ ...filter, to: event.target.value })} /></label>
      </div>
      {filter.from && filter.to && filter.from > filter.to && <p role="alert">The start date must be on or before the end date.</p>}
      <DataTable label="Supplier quotation history" columns={['Reference', 'Supplier', 'Catalog variant', 'Unit quote', 'PHP unit', 'Quotation date', 'Validity', 'Status', 'Actions']}
        empty={visible.length ? undefined : 'No quotations match these filters.'}>
        {visible.map(quote => <tr key={quote.id}>
          <td>{quote.reference}<small>Version {quote.version}</small></td><td>{quote.supplierName}</td>
          <td>{quote.productName}<small>{quote.variantName} · {quote.supplierCode}</small></td>
          <td>{quote.currency} {quote.unitPrice}</td><td>{formatCentavos(convertCentavos(quote.unitPrice, quote.fx.rate))}</td>
          <td>{quote.quotedOn}</td><td>{quote.validFrom}<small>through {quote.validUntil}</small></td>
          <td><Status value={effectiveQuoteStatus(state, quote, context.today)} /></td>
          <td><div className="supplier-actions"><button className="row-action" type="button" onClick={() => select(quote)}>Inspect</button>
            {!state.quotes.some(item => item.family === quote.family && item.version > quote.version) &&
              <button className="row-action" type="button" onClick={() => setEditor(quote)}>Revise</button>}</div></td>
        </tr>)}
      </DataTable>
    </section>
    {selected && <QuoteDetails quote={selected} previous={state.quotes.find(quote => quote.id === selected.priorId)} />}
  </>
}

function QuoteEditor({ context, previous, initialSupplier, close }: {
  context: WorkspaceProcurement; previous?: Quote; initialSupplier: string; close: () => void
}) {
  const { rates } = useProcurement()
  const [supplierId, setSupplier] = useState(previous?.supplierId ?? initialSupplier)
  const [association, setAssociation] = useState(previous?.relationshipId ?? '')
  const [currency, setCurrency] = useState(previous?.currency ?? 'PHP')
  const [rateId, setRate] = useState(previous?.rateId ?? '')
  const [saved, setSaved] = useState(false)
  const supplier = context.suppliers.find(item => item.id === supplierId)
  const relation = supplier?.offers.find(item => item.id === association)
  const form = useProcurementForm(data => {
    const fields = { ...Object.fromEntries(data), supplierId, relationshipId: association, currency, rateId,
      reference: previous?.reference ?? String(data.get('reference') ?? '') } as QuoteInput
    const issue = dispatchProcurement(context, { type: 'quote', fields, priorId: previous?.id })
    if (!issue) setSaved(true)
    return issue
  }, 'Quotation version recorded.')
  return <section className="panel data-panel">
    <PanelHead title={previous ? 'Revise ' + previous.reference : 'New quotation'} />
    {!saved && <form className="supplier-editor" onSubmit={form.submit} aria-label="Supplier quotation form">
      <fieldset className="admin-form supplier-fields"><legend>Quotation and association</legend>
        {!previous && <SupplierField name="reference" label="Quotation reference" required max={32} />}
        <label>Supplier<select name="quoteSupplier" disabled={Boolean(previous)} value={supplierId} required onChange={event => {
          setSupplier(event.target.value); setAssociation('')
        }}><option value="">Choose supplier</option>
          {context.suppliers.map(item => <option key={item.id} value={item.id}>{supplierName(item)} · {item.status}</option>)}
        </select></label>
        <label>Product and variant association<select name="quoteRelationship" value={association} required disabled={Boolean(previous)}
          onChange={event => setAssociation(event.target.value)}>
          <option value="">Choose association</option>{supplier?.offers.map(item => <option key={item.id} value={item.id}>
            {item.productName} · {item.variantName} · {item.code}</option>)}
        </select></label>
        <label>Supplier product code<input readOnly value={relation?.code ?? ''} /></label>
        <SupplierSelect name="status" label="Quotation status" options={quoteStatuses} value={previous?.status ?? 'Draft'} />
        <SupplierField name="quotedOn" label="Quotation date" type="date" required value={previous?.quotedOn ?? context.today} />
        <SupplierField name="validFrom" label="Valid from" type="date" required value={previous?.validFrom ?? context.today} />
        <SupplierField name="validUntil" label="Valid until" type="date" required value={previous?.validUntil ?? context.today} />
      </fieldset>
      <fieldset className="admin-form supplier-fields"><legend>Price, quantities and charges</legend>
        <SupplierField name="unitPrice" label="Quoted unit price" required value={previous?.unitPrice} />
        <SupplierSelect name="quoteCurrency" label="Quote currency" options={supplierCurrencies} value={currency} onChange={value => {
          setCurrency(value as QuoteInput['currency']); setRate('')
        }} />
        <label>Recorded FX rate<select name="quoteRate" required={currency !== 'PHP'} value={rateId} onChange={event => setRate(event.target.value)}>
          <option value="">{currency === 'PHP' ? 'PHP identity (1)' : 'Choose recorded FX rate'}</option>
          {rates.filter(rate => rate.base === currency).map(rate => <option key={rate.id} value={rate.id}>
            {rate.rate} on {rate.effectiveOn} · {rate.source} · {rate.evidence} · {rate.status}</option>)}
        </select></label>
        <SupplierField name="minimum" label="Minimum order quantity" type="number" required value={previous?.minimum} />
        <SupplierField name="available" label="Available quantity" type="number" value={previous?.available} />
        <SupplierField name="leadDays" label="Estimated lead time in days" type="number" value={previous?.leadDays} />
        <SupplierField name="terms" label="Payment terms" value={previous?.terms} />
        <SupplierField name="shippingInfo" label="Shipping information" value={previous?.shippingInfo} />
        <SupplierField name="shipping" label="Shipping charge" value={previous?.shipping} />
        <SupplierField name="packaging" label="Separate packaging charge" value={previous?.packaging} />
        <SupplierField name="handling" label="Handling or legacy combined charge" value={previous?.handling} />
        <SupplierField name="other" label="Other quoted charge" value={previous?.other} />
        <SupplierField name="otherInfo" label="Other quoted charge description" value={previous?.otherInfo} />
        <p>Enter 0 only for a confirmed zero charge. Leave unspecified costs blank.</p>
      </fieldset>
      <fieldset className="admin-form supplier-fields"><legend>Authenticity and notes</legend>
        <label>Authenticity document<select name="documentReference" key={supplierId} defaultValue={previous?.documentReference ?? ''}>
          <option value="">No reference supplied</option>{supplier?.documents.filter(item => item.type === 'Authenticity certificate' ||
            item.type === 'Product authenticity').map(item => <option key={item.id} value={item.reference}>{item.reference}</option>)}
        </select></label>
        <label>Supplier notes<textarea name="supplierNotes" defaultValue={previous?.supplierNotes} maxLength={500} /></label>
        <label>Internal evaluation notes<textarea name="evaluationNotes" defaultValue={previous?.evaluationNotes} maxLength={500} /></label>
      </fieldset>
      <div className="supplier-actions">
        <button type="button" className="row-action" onClick={close}>Cancel</button>
        <button type="submit" className="row-action primary-action">Save quotation version</button>
      </div>
    </form>}
    <ProcurementFeedback {...form} />
    {saved && <button type="button" className="row-action" onClick={close}>Close editor</button>}
  </section>
}

export function QuoteDetails({ quote, previous }: { quote: Quote; previous?: Quote }) {
  const fields = [
    ['Recorded', quote.recordedAt], ['Recorded by', quote.actor], ['Entered status', quote.status],
    ['Product and variant', quote.productName + ' · ' + quote.variantName], ['Supplier product code', quote.supplierCode],
    ['Current version price', quote.currency + ' ' + quote.unitPrice],
    ['Previous version price', previous && previous.currency + ' ' + previous.unitPrice],
    ['Previous validity', previous && previous.validFrom + ' through ' + previous.validUntil],
    ['PHP per unit of quote currency', quote.fx.rate], ['FX effective date', quote.fx.effectiveOn],
    ['FX source', quote.fx.source], ['FX evidence', quote.fx.evidence], ['Minimum units', quote.minimum],
    ['Available units', quote.available], ['Lead time in days', quote.leadDays], ['Payment terms', quote.terms],
    ['Shipping information', quote.shippingInfo], ['Shipping charge', quote.shipping],
    ['Separate packaging charge', quote.packaging ?? ''], ['Handling charge', quote.handling], ['Other charge', quote.other], ['Other charge description', quote.otherInfo],
    ['Authenticity reference', quote.documentReference], ['Document issued', quote.authenticityDocument?.issuedOn],
    ['Document expires', quote.authenticityDocument?.expiresOn], ['Supplier notes', quote.supplierNotes], ['Internal notes', quote.evaluationNotes],
  ]
  return <section className="panel data-panel" aria-label="Quotation details"><PanelHead title={quote.reference + ' · quotation details'} />
    <dl className="supplier-facts">{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || 'Unspecified'}</dd></div>)}</dl>
  </section>
}
