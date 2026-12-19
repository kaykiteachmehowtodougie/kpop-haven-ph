import { DataTable, PageHeading, PanelHead, Status } from '../components/Workspace'
import { SupplierField, SupplierSelect } from './forms'
import { supplierCurrencies } from './model'
import { ProcurementFeedback, ProcurementLinks, useProcurementForm } from './ProcurementLinks'
import { dispatchProcurement, useProcurement, type WorkspaceProcurement } from './procurement-store'
import { procurementDay, type RateInput } from './quotation'

export default function ExchangeRates({ context }: { context: WorkspaceProcurement }) {
  const { rates } = useProcurement()
  const form = useProcurementForm(data => dispatchProcurement(context, { type: 'rate',
    fields: Object.fromEntries(data) as RateInput }), 'Fictional exchange rate recorded.')
  return <>
    <PageHeading title="Supplier exchange rates" description="Manual fictional rate records for PHP comparison." />
    <ProcurementLinks />
    <section className="panel data-panel">
      <PanelHead title="Record a rate" description="Enter PHP per one unit of the base currency." />
      <form onSubmit={form.submit} className="admin-form supplier-fields" aria-label="Supplier exchange rate form">
        <SupplierSelect name="base" label="Base currency" options={supplierCurrencies} value="KRW" />
        <SupplierField name="rate" label="Exchange rate to PHP" required />
        <SupplierField name="effectiveOn" label="Effective date" type="date" value={context.today} required />
        <SupplierField name="source" label="Fictional rate source" required />
        <SupplierField name="evidence" label="Evidence description" required />
        <div className="supplier-actions"><button className="row-action primary-action" type="submit">Record rate</button></div>
        <ProcurementFeedback {...form} />
      </form>
    </section>
    <section className="panel data-panel">
      <PanelHead title="Rate history" description="Existing quotation snapshots retain their recorded rates." />
      <DataTable label="Fictional exchange rates" columns={['Currency pair', 'Rate', 'Effective date', 'Recorded date', 'Source and evidence', 'Recorded by', 'Status', 'Actions']}
        empty={rates.length ? undefined : 'No fictional rates recorded.'}>
        {[...rates].reverse().map(rate => <tr key={rate.id}><td>{rate.base} → {rate.target}</td><td>{rate.rate}</td>
          <td>{rate.effectiveOn}</td><td>{procurementDay(new Date(rate.recordedAt))}</td><td>{rate.source}<small>{rate.evidence}</small></td><td>{rate.actor}</td>
          <td><Status value={rate.status} /></td><td>{rate.status === 'Active' && <button type="button"
            className="row-action" onClick={() => dispatchProcurement(context, { type: 'retire', id: rate.id })}>Retire rate</button>}</td></tr>)}
      </DataTable>
    </section>
  </>
}
