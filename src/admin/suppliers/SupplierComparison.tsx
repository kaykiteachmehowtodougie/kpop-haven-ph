import { useState } from 'react'
import { DataTable, PageHeading, PanelHead, Status } from '../components/Workspace'
import { SupplierField, SupplierSelect } from './forms'
import { supplierStatuses } from './model'
import { ProcurementFeedback, ProcurementLinks, ProductVariantFields, useProcurementForm } from './ProcurementLinks'
import { dispatchProcurement, useProcurement, type WorkspaceProcurement } from './procurement-store'
import { blankComparison, compareQuotes, moneyOrder, quoteStatuses, type ComparisonInput, type ComparisonRow } from './quotation'
import { formatCentavos } from './quote-money'

export default function SupplierComparison({ context }: { context: WorkspaceProcurement }) {
  const state = useProcurement()
  const [input, setInput] = useState(() => blankComparison(context.today))
  const [preferred, setPreferred] = useState('')
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState({ issue: '', notice: '' })
  const [showEquivalence, setShowEquivalence] = useState(false)
  const [snapshotId, setSnapshot] = useState('')
  const snapshot = state.comparisons.find(item => item.id === snapshotId)
  const rows = compareQuotes(state, { ...context, at: '', key: '' }, input)
  const product = context.catalog.find(item => item.id === input.productId)
  const equivalents = state.equivalences.filter(item => item.productId === input.productId &&
    [item.variantId, item.equivalentId].includes(input.variantId))
  const selectedEquivalence = equivalents.find(item => item.id === input.equivalenceId)
  const equivalenceForm = useProcurementForm(data => dispatchProcurement(context, { type: 'equivalence', productId: input.productId,
    variantId: input.variantId, equivalentId: String(data.get('equivalentVariant') ?? ''), reason: String(data.get('reason') ?? '') }),
  'Variant equivalence recorded. Select it explicitly to include the other variant.')
  const preferenceOptions = input.date === context.today ? rows.filter(row => row.eligible && row.feasible) : []
  function update<K extends keyof ComparisonInput>(key: K, value: ComparisonInput[K]) {
    setInput(current => ({ ...current, [key]: value }))
    setPreferred('')
    setMessage({ issue: '', notice: '' })
  }
  function save(preference?: { quoteId: string; reason: string }) {
    const issue = dispatchProcurement(context, { type: 'comparison', input, preference })
    setMessage({ issue: issue ?? '', notice: issue ? '' : preference ? 'Preferred supplier recommendation recorded.' : 'Comparison snapshot saved.' })
    if (!issue && preference) { setPreferred(''); setReason('') }
  }
  return <>
    <PageHeading title="Supplier price comparison" description="Compare fictional quotations with their original FX snapshots." />
    <ProcurementLinks />
    <section className="panel data-panel">
      <PanelHead title="Comparison criteria" description="Select one catalog variant. Alternate editions require documented equivalence." />
      <div className="admin-form supplier-fields">
        <ProductVariantFields catalog={context.catalog} productId={input.productId} variantId={input.variantId}
          namePrefix="compare" change={(productId, variantId) => {
            setInput(current => ({ ...current, productId, variantId, equivalenceId: '' })); setPreferred(''); setShowEquivalence(false)
          }} />
        <label>As-of date<input name="compareDate" type="date" value={input.date} onChange={event => update('date', event.target.value)} /></label>
        <label>Quoted order quantity<input name="compareUnits" type="number" min="1" value={input.units} onChange={event => update('units', event.target.value)} /></label>
        <SupplierSelect name="compareSort" label="Sort by" options={['unit', 'minimum', 'lead']} value={input.sort}
          display={item => item === 'unit' ? 'Lowest converted unit price' : item === 'minimum' ? 'Lowest minimum quantity' : 'Shortest lead time'}
          onChange={value => update('sort', value)} />
        <label>Maximum minimum order quantity<input type="number" min="0" value={input.maxMinimum} onChange={event => update('maxMinimum', event.target.value)} /></label>
        <label>Maximum lead time in days<input type="number" min="0" value={input.maxLead} onChange={event => update('maxLead', event.target.value)} /></label>
        <label>Minimum available units<input type="number" min="0" value={input.minAvailable} onChange={event => update('minAvailable', event.target.value)} /></label>
        <SupplierSelect name="compareValidity" label="Quotation validity" empty="Any validity" options={[...quoteStatuses, 'Not yet valid']}
          value={input.validity} onChange={value => update('validity', value)} />
        <SupplierSelect name="compareSupplierStatus" label="Supplier status" empty="Any status" options={supplierStatuses}
          value={input.supplierStatus} onChange={value => update('supplierStatus', value)} />
        <SupplierSelect name="compareAuthenticity" label="Authenticity documentation" empty="Any documentation"
          options={['Reference recorded', 'Missing', 'Outside document dates']} value={input.authenticity} onChange={value => update('authenticity', value)} />
        <label>Payment terms include<input type="search" value={input.terms} onChange={event => update('terms', event.target.value)} /></label>
        <SupplierSelect name="compareCompleteness" label="Quotation completeness" empty="Any completeness" options={['Complete', 'Incomplete']}
          value={input.completeness} onChange={value => update('completeness', value)} />
        <label className="supplier-checkbox"><input name="compareHistory" type="checkbox" checked={input.historical}
          onChange={event => update('historical', event.target.checked)} /> Include expired and historical quotations</label>
        {equivalents.length > 0 && <label>Documented equivalence<select name="compareEquivalence" value={input.equivalenceId}
          onChange={event => update('equivalenceId', event.target.value)}>
          <option value="">Exact variant only</option>{equivalents.map(item => {
            const other = item.variantId === input.variantId ? item.equivalentId : item.variantId
            return <option value={item.id} key={item.id}>{product?.variants.find(variant => variant.id === other)?.label ?? other} · {item.reason}</option>
          })}
        </select></label>}
      </div>
      {selectedEquivalence && <p>Equivalence reason · {selectedEquivalence.reason}</p>}
      {input.variantId && (product?.variants.length ?? 0) > 1 && <button className="row-action" type="button"
        onClick={() => setShowEquivalence(value => !value)}>Document variant equivalence</button>}
      {showEquivalence && <form className="admin-form supplier-fields" onSubmit={equivalenceForm.submit} aria-label="Variant equivalence form">
        <label>Equivalent variant<select name="equivalentVariant" required defaultValue="">
          <option value="">Choose another variant</option>{product?.variants.filter(item => item.id !== input.variantId)
            .map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
        <SupplierField name="reason" label="Equivalence reason" required max={500} />
        <div className="supplier-actions"><button type="submit" className="row-action">Save equivalence</button></div>
        <ProcurementFeedback {...equivalenceForm} />
      </form>}
    </section>
    <section className="panel data-panel">
      <PanelHead title="Quotation comparison" description="The acquisition estimate covers confirmed quotation charges. Final landed cost is unavailable." />
      <ComparisonTable rows={rows} quantity={input.units} />
      <ComparisonSummary rows={rows} />
      <div className="supplier-actions"><button className="row-action" type="button" disabled={!rows.length} onClick={() => save()}>Save comparison snapshot</button></div>
      <form className="admin-form supplier-fields" onSubmit={event => { event.preventDefault(); save({ quoteId: preferred, reason }) }}
        aria-label="Preferred supplier recommendation">
        <label>Preferred supplier quotation<select name="preferredQuote" value={preferred} required onChange={event => setPreferred(event.target.value)}>
          <option value="">Select an eligible quotation</option>{preferenceOptions.map(row =>
            <option key={row.quote.id} value={row.quote.id}>{row.quote.supplierName} · {row.quote.reference}</option>)}
        </select></label>
        <label>Recommendation reason<input name="preferenceReason" value={reason} required maxLength={500}
          onChange={event => setReason(event.target.value)} /></label>
        <div className="supplier-actions"><button className="row-action primary-action" type="submit" disabled={!preferenceOptions.length}>Record preference</button></div>
        <ProcurementFeedback {...message} />
      </form>
    </section>
    <section className="panel data-panel">
      <PanelHead title="Saved comparison snapshots" />
      <DataTable label="Saved comparison snapshots" columns={['Recorded', 'As-of date', 'Units', 'Quote references', 'Actions']}
        empty={state.comparisons.length ? undefined : 'No comparison snapshots saved.'}>
        {[...state.comparisons].reverse().map(item => <tr key={item.id}><td>{item.at}</td><td>{item.input.date}</td><td>{item.input.units}</td>
          <td>{item.rows.map(row => row.quote.reference).join(', ')}</td>
          <td><button className="row-action" type="button" onClick={() => setSnapshot(item.id)}>Inspect saved result</button></td></tr>)}
      </DataTable>
      {snapshot && <><h3>Saved result · {snapshot.input.date}</h3><ComparisonTable rows={snapshot.rows} quantity={snapshot.input.units} saved /></>}
    </section>
  </>
}

const amount = (value?: bigint) => value === undefined ? 'Unspecified' : formatCentavos(value)
function ComparisonTable({ rows, quantity, saved }: { rows: ComparisonRow[]; quantity: string; saved?: boolean }) {
  return <DataTable label={saved ? 'Saved quotation result' : 'Supplier comparison results'}
    columns={['Supplier and variant', 'Original and PHP unit price', 'Quantity and lead time', 'Terms and validity',
      'Quotation charges and acquisition', 'Authenticity and missing details']}
    empty={rows.length ? undefined : 'No quotations match the selected criteria.'}>
    {rows.map(row => <tr key={row.quote.id}>
      <td>{row.quote.supplierName}<small>{row.quote.reference} · {row.quote.variantName}</small>
        <Status value={row.supplierStatus} />{!row.eligible && <small>Reference only</small>}</td>
      <td>{row.quote.currency} {row.quote.unitPrice}<small>{amount(row.unit)}</small>
        <small>FX {row.quote.fx.rate} · {row.quote.fx.effectiveOn} · {row.quote.fx.source}</small></td>
      <td>MOQ {row.quote.minimum}<small>{row.quote.available || 'Unspecified'} units available</small>
        <small>Lead time {row.quote.leadDays ? row.quote.leadDays + ' days' : 'unspecified'}</small>
        {!row.feasible && <small>Selected quantity is outside stated limits</small>}</td>
      <td>{row.quote.terms || 'Unspecified'}<small>{row.quote.validFrom} through {row.quote.validUntil}</small>
        <Status value={row.validity} /></td>
      <td>Merchandise ({quantity} units) · {amount(row.merchandise)}
        <small>Shipping · {amount(row.shipping)} ({row.quote.shippingInfo || 'No shipping details'})</small>
        <small>Packaging/handling · {amount(row.handling)}</small>
        {row.packaging !== undefined && <small>Separate packaging · {amount(row.packaging)}</small>}
        <small>Other · {amount(row.other)} {row.quote.otherInfo}</small>
        <small>Known subtotal · {amount(row.knownTotal)}</small>
        <small>Comparable acquisition estimate · {row.estimate === undefined ? 'Incomplete or outside quantity limits' : amount(row.estimate)}</small></td>
      <td>{row.authenticity}<small>{row.quote.documentReference}</small>
        {row.missing.length > 0 && <small>Missing · {row.missing.join(', ')}</small>}</td>
    </tr>)}
  </DataTable>
}

function ComparisonSummary({ rows }: { rows: ComparisonRow[] }) {
  const eligible = rows.filter(row => row.eligible)
  function lowest(read: (row: ComparisonRow) => bigint | undefined, format: (value: bigint) => string) {
    const values = eligible.flatMap(row => {
      const value = read(row)
      return value === undefined ? [] : [{ value, supplier: row.quote.supplierName }]
    }).sort((a, b) => moneyOrder(a.value, b.value))
    if (!values.length) return undefined
    const best = values[0].value
    const tied = [...new Set(values.filter(item => item.value === best).map(item => item.supplier))].join(', ')
    return tied + ' · ' + format(best)
  }
  const names = (filter: (row: ComparisonRow) => boolean) => [...new Set(rows.filter(filter).map(row => row.quote.supplierName))].join(', ') || 'None in view'
  const tips = [
    ['Lowest PHP unit quote', lowest(row => row.unit, formatCentavos)],
    ['Lowest comparable acquisition estimate', lowest(row => row.estimate, formatCentavos)],
    ['Shortest lead time', lowest(row => row.quote.leadDays ? BigInt(row.quote.leadDays) : undefined, value => value + ' days')],
    ['Lowest MOQ', lowest(row => BigInt(row.quote.minimum), value => value + ' units')],
    ['Authenticity reference recorded', names(row => row.authenticity === 'Reference recorded')],
    ['Incomplete quotations', names(row => row.missing.length > 0)],
    ['Expired quotations', names(row => row.validity === 'Expired')],
    ['Missing details', [...new Set(rows.flatMap(row => row.missing))].join(', ')],
  ]
  return <dl className="supplier-facts" aria-label="Comparison summary">
    {tips.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || 'Unavailable'}</dd></div>)}
  </dl>
}
