import { Link } from 'react-router'
import { DataTable, PanelHead, Status } from '../components/Workspace'
import type { Supplier } from './model'
import { useProcurement } from './procurement-store'
import { effectiveQuoteStatus, procurementDay } from './quotation'
import { formatCentavos } from './quote-money'

export default function SupplierQuoteHistory({ supplier }: { supplier: Supplier }) {
  const state = useProcurement()
  const quotes = state.quotes.filter(quote => quote.supplierId === supplier.id).slice().reverse()
  const comparisons = state.comparisons.filter(result => result.rows.some(row => row.quote.supplierId === supplier.id))
  const preferences = state.preferences.filter(item => item.supplierId === supplier.id)
  return <section className="panel data-panel">
    <PanelHead title="Product quotation history" description="Fictional quote versions and previously recorded comparisons.">
      <Link className="row-action" to={'/admin/suppliers/quotations?supplier=' + supplier.id}>View supplier quotations</Link>
    </PanelHead>
    <DataTable label="Supplier product quotation history" columns={['Product and variant', 'Quote reference', 'Supplier product code',
      'Previous and version price', 'Revision date', 'Validity', 'Status']} empty={quotes.length ? undefined : 'No quotation history for this supplier.'}>
      {quotes.map(quote => {
        const previous = state.quotes.find(item => item.id === quote.priorId)
        return <tr key={quote.id}><td>{quote.productName}<small>{quote.variantName}</small></td><td>{quote.reference}</td>
          <td>{quote.supplierCode}</td><td>{quote.currency} {quote.unitPrice}
            {previous && <small>Previous · {previous.currency} {previous.unitPrice}</small>}</td>
          <td>{quote.recordedAt}</td><td>{quote.validFrom} through {quote.validUntil}</td>
          <td><Status value={effectiveQuoteStatus(state, quote, procurementDay())} /></td></tr>
      })}
    </DataTable>
    <div className="supplier-history">
      <details><summary>Relationship changes</summary>
        {supplier.offers.some(item => item.history?.length) ? <ul>{supplier.offers.flatMap(item => item.history?.map((event, index) =>
          <li key={item.id + index}>{event.at} · {item.productName} · {item.variantName} · {event.values.code} · {event.values.status}
            {event.values.editions && ' · ' + event.values.editions} · {event.actor}</li>) ?? [])}</ul> : <p>No relationship changes recorded.</p>}
      </details>
      <details><summary>Previous comparisons</summary>
        {comparisons.length ? <ul>{comparisons.map(result => <li key={result.id}>{result.at} · {result.input.units} units
          <ul>{result.rows.filter(row => row.quote.supplierId === supplier.id).map(row =>
            <li key={row.quote.id}>{row.quote.reference} · {formatCentavos(row.unit)} per unit · FX {row.quote.fx.rate}
              {' · '}{row.estimate === undefined ? 'Acquisition estimate incomplete' : formatCentavos(row.estimate)}</li>)}</ul>
        </li>)}</ul> : <p>No saved comparisons.</p>}
      </details>
      <details><summary>Administrator preferences</summary>
        {preferences.length ? <ul>{preferences.map(item => <li key={item.id}>{item.at} · {
          state.quotes.find(quote => quote.id === item.quoteId)?.reference} · {item.reason}</li>)}</ul> : <p>No recorded preferences.</p>}
      </details>
    </div>
  </section>
}
