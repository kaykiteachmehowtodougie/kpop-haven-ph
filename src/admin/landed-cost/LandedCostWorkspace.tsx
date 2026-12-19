import { useState, useSyncExternalStore } from 'react'
import { useSearchParams } from 'react-router'
import type { ReportRow } from '../../features/support/analytics'
import { reservationPreview } from '../../features/reservations/service'
import { DataTable, PageHeading, PanelHead } from '../components/Workspace'
import { useAdmin } from '../context'
import { branches, type AdminProduct } from '../model'
import { minorAmount } from '../payables/money'
import { usePayables } from '../payables/store'
import { formatQuoted } from '../purchase-orders/money'
import type { PoActor } from '../purchase-orders/model'
import { usePurchaseOrders } from '../purchase-orders/store'
import { useReceipts } from '../receiving/store'
import { auditFixtureAction } from '../security-audit/events'
import { field, formatTime, Notes, ShipmentFormAction } from '../shipments/components'
import { dayFrom, isDay } from '../shipments/model'
import { useShipments } from '../shipments/store'
import { SupplierSelect } from '../suppliers/forms'
import { procurementDay } from '../suppliers/quotation'
import { bases, calculate, initialOptions, methods, shipmentCosts, treatments, type Calculation, type Options, type ShipmentCosts } from './calculation'
import { activeVersions, canUseCosts, costApproval, emptyHistory, latestVersion, updateHistory, type History } from './history'
import { grossPreview, profitability, type SalesScope } from './profit'
import { costDataset, exportCosts, fxText, margin, money, reportRows, type CostView } from './report'
import '../shipments/shipments.css'
import '../purchase-orders/purchase-orders.css'
import './landed-cost.css'

let stored = emptyHistory
type Filters = SalesScope & { supplier: string; order: string; shipment: string }
type Save = (command: Parameters<typeof updateHistory>[1], source?: ShipmentCosts) => string | undefined
const distinct = (values: string[]) => [...new Set(values.filter(Boolean))].sort()

function FiltersPanel({ filters, set, products, sources }: { filters: Filters; set: (value: Filters) => void;
  products: readonly AdminProduct[]; sources: ShipmentCosts[] }) {
  const select = (key: keyof Filters, label: string, values: [string, string][]) =>
    <SupplierSelect name={'cost-' + key} label={label} value={filters[key]} empty={'All ' + label.toLowerCase()} options={values.map(row => row[0])}
      display={id => values.find(row => row[0] === id)?.[1] ?? id} onChange={value => set({ ...filters, ...(key === 'product' ? { variant: '' } : {}), [key]: value })} />
  const list = (values: string[]): [string, string][] => distinct(values).map(item => [item, item])
  return <section className="panel data-panel"><PanelHead title="Cost and profitability filters" />
    <div className="admin-form shipment-fields">
      {select('supplier', 'Suppliers', [...new Map(sources.map(({ shipment }) => [shipment.supplierId, shipment.supplierName] as const))])}
      {select('order', 'Purchase orders', [...new Map(sources.flatMap(({ lines }) => lines.map(({ line }) => [line.orderId, line.orderReference] as const)))])}
      {select('shipment', 'Shipments', sources.map(({ shipment }) => [shipment.id, shipment.reference]))}
      {select('branch', 'Branches', list([...branches]))}
      {select('product', 'Products', products.map(item => [item.id, item.name]))}
      {filters.product && select('variant', 'Variants', products.find(item => item.id === filters.product)?.variants.map(item => [item.id, item.label]) ?? [])}
      {select('artist', 'Artists', list(products.map(item => item.artist)))}
      {select('category', 'Categories', list(products.map(item => item.category)))}
      <label>Manila period from<input type="date" value={filters.from} onChange={event => set({ ...filters, from: event.target.value })} /></label>
      <label>Manila period through<input type="date" value={filters.through} onChange={event => set({ ...filters, through: event.target.value })} /></label>
    </div>
  </section>
}

function AllocationWorkbench({ source, options, setOptions, result, save, reminder }: { source: ShipmentCosts; options: Options; setOptions: (options: Options) => void;
  result: Calculation; save: Save; reminder?: string }) {
  const setSelect = (name: 'method' | 'basis' | 'treatment') => (value: string) => setOptions({ ...options, [name]: value })
  const measurement = options.method === 'Weight' || options.method === 'Volume'
  const manual = options.method === 'Manual PHP amounts'
  return <section className="panel data-panel">
    <PanelHead title="Expense allocation preview" description="Compare methods using the same source expenses. Product quantity uses dispatched units and equal per unit uses the selected eligible quantity." />
    {reminder && <p>{reminder}</p>}
    <div className="admin-form shipment-fields">
      {([['method', 'Allocation method', methods], ['basis', 'Eligible quantity basis', bases], ['treatment', 'Damaged and rejected cost treatment', treatments]] as const)
        .map(([key, label, values]) => <SupplierSelect key={key} name={'allocation-' + key} label={label} options={values} value={options[key]} onChange={setSelect(key)} />)}
    </div>
    <DataTable label="Allocation variants" columns={['PO and variant', 'Accepted / posted / eligible', 'Merchandise', 'Expenses', 'Known total', 'Per unit']}
      empty={!result.rows.length ? 'No source lines.' : undefined}>
      {result.rows.map(row => <tr key={row.line.id}><td>{row.line.orderReference} · {row.line.product} · {row.line.variant}</td>
        <td>{String(row.accepted)} / {String(row.posted)} / {String(row.units)}</td><td>{money(row.merchandise)}</td><td>{money(row.allocated)}</td>
        <td>{money(row.total)}</td><td>{money(row.unit)}</td></tr>)}
    </DataTable>
    {measurement && <div className="admin-form shipment-fields">
      <label>Measurement evidence reference<input value={options.measurementEvidence} onChange={event => setOptions({ ...options, measurementEvidence: event.target.value })} /></label>
      {result.rows.filter(row => row.units).map(row => <label key={row.line.id}>{row.line.orderReference} · {row.line.variant} total {options.method === 'Weight' ? 'kg' : 'm³'}
        <input inputMode="decimal" value={options.measures[row.line.id] ?? ''} onChange={event => setOptions({ ...options,
          measures: { ...options.measures, [row.line.id]: event.target.value } })} /></label>)}
    </div>}
    <DataTable label="Shipment expense sources" columns={['Include', 'Category and reference', 'Lifecycle and evidence', 'Original amount', 'PHP and FX']}
      empty={!source.expenses.length ? 'No documented expense amounts. Missing expenses stay outside the known subtotal.' : undefined}>
      {source.expenses.map(item => <tr key={item.id}><td><input type="checkbox" aria-label={'Include ' + item.reference}
        checked={options.selected.includes(item.id)} onChange={event => setOptions({ ...options, selected: event.target.checked ? [...options.selected, item.id] : options.selected.filter(id => id !== item.id) })} /></td>
        <td>{item.category}<small>{item.reference}</small></td><td>{item.stage}<small>{item.source}</small></td><td>{formatQuoted(item.amount, item.currency)}</td>
        <td>{money(item.php)}<small>{fxText(item.fx)}</small></td></tr>)}
    </DataTable>
    {manual && source.expenses.filter(item => options.selected.includes(item.id)).map(item => <fieldset className="shipment-line" key={item.id}>
      <legend>{item.reference} manual allocation · {money(item.php)}</legend>
      <div className="admin-form shipment-fields">{result.rows.filter(row => row.units && (!item.scope.length || item.scope.includes(row.line.id))).map(row =>
        <label key={row.line.id}>{row.line.orderReference} · {row.line.variant} PHP amount<input inputMode="decimal" value={options.manual[item.id]?.[row.line.id] ?? ''}
          onChange={event => setOptions({ ...options, manual: { ...options.manual, [item.id]: { ...options.manual[item.id], [row.line.id]: event.target.value } } })} /></label>)}</div>
    </fieldset>)}
    <DataTable label="Expense allocation reconciliation" columns={['Reference', 'Variant', 'Basis', 'Allocated PHP', 'Residual centavos', 'Source difference']}
      empty={!result.allocations.length ? 'Select documented expenses and provide any required basis inputs.' : undefined}>
      {result.allocations.flatMap(item => item.shares.map(share => <tr key={item.expense.id + share.lineId}><td>{item.expense.reference}</td>
        <td>{result.rows.find(row => row.line.id === share.lineId)?.line.variant}</td><td>{String(share.basis)}</td>
        <td>{money(share.amount)}</td><td>{String(share.residual)}</td><td>{money(item.difference)}</td></tr>))}
    </DataTable>
    <PanelHead title="Discrepancy review and calculation history" description="Explain open findings before approval. Blocking findings require a new calculation with corrected or excluded source inputs." />
    <ShipmentFormAction label="Save calculation version" save={data => save({ type: 'save', reason: field(data, 'costReason'), options,
      explanations: Object.fromEntries(result.issues.map(item => [item.key, field(data, item.key)])) }, source)} success="Fictional calculation version saved.">
      <Notes name="costReason" label="Calculation or revision reason" required />
      {result.issues.map(item => <Notes key={item.key} name={item.key} label={(item.blocking ? 'Blocking · ' : 'Explain · ') + item.detail} />)}
    </ShipmentFormAction>
  </section>
}

function CostHistory({ history, source, save, restore }: { history: History; source: ShipmentCosts; save: Save; restore: (options: Options) => void }) {
  const versions = history.versions.filter(item => item.shipmentId === source.shipment.id).reverse()
  const latest = latestVersion(history, source.shipment.id)
  return <section className="panel data-panel"><PanelHead title="Historical landed cost calculations" />
    {versions.map(version => <details key={version.id}><summary>{version.reference} v{version.revision} · {costApproval(history, version.id) ? 'Approved' : 'Saved preview'} · {money(version.calculation.total)}</summary>
      <p>{formatTime(version.at)} · {version.actorName} · {version.reason}</p>
      <p>{version.options.method} · {version.options.basis} · {version.options.treatment}</p>
      <button className="row-action" type="button" onClick={() => restore(version.options)}>Use these settings for a new preview</button>
      <DataTable label={'Frozen landed cost v' + version.revision} columns={['PO and variant', 'Receipts', 'Invoice / quote FX', 'Allocated expense', 'Total', 'Per unit']}>
        {version.calculation.rows.map(row => <tr key={row.line.id}><td>{row.line.orderReference} · {row.line.variant}</td><td>{row.receiptRefs.join(', ')}</td>
          <td>{[...row.invoice.map(item => fxText(item.origin.fx)), ...(row.estimate ? [fxText(row.estimate.fx)] : [])].join(' / ')}</td>
          <td>{money(row.allocated)}</td><td>{money(row.total)}</td><td>{money(row.unit)}</td></tr>)}
      </DataTable>
      <ul>{version.calculation.issues.map(item => <li key={item.key}>{item.detail} {version.explanations[item.key] || 'Unexplained'}</li>)}</ul>
      {costApproval(history, version.id) && <p>Approval · {costApproval(history, version.id)?.actorName} · {costApproval(history, version.id)?.reason}</p>}
    </details>)}
    {latest && !costApproval(history, latest.id) && <ShipmentFormAction label="Approve fictional landed cost" save={data => save({ type: 'approve',
      versionId: latest.id, checks: data.get('approvalChecks') === 'on', reason: field(data, 'approvalReason') }, source)} success="Fictional landed cost approved.">
      <label><input type="checkbox" required name="approvalChecks" /> Confirm expense evidence, allocations, quantities, FX snapshots, rounding and explained discrepancies</label>
      <Notes name="approvalReason" label="Administrator approval reason" required />
    </ShipmentFormAction>}
  </section>
}

type Profit = ReturnType<typeof profitability>
function profitScenario(profit: Profit, scenario: string[]) {
  const chosen = profit.projections.find(row => JSON.stringify([row.branch, row.productId, row.variantId]) === scenario[0])
  const amounts = scenario.slice(1, 4).map(value => minorAmount(value || '0', 'PHP', false))
  return chosen && scenario[4]?.trim() && amounts.every(value => value !== undefined) && amounts[0]! + amounts[1]! <= chosen.price
    ? { chosen, ...grossPreview(chosen.price, 1n, chosen.basis, amounts[0], amounts[1], amounts[2]) } : undefined
}
function ProfitPanel({ profit, scenario, setScenario, simulated }: { profit: Profit; scenario: string[]; setScenario: (value: string[]) => void;
  simulated: ReturnType<typeof profitScenario> }) {
  return <section className="panel data-panel">
    <PanelHead title="Product and branch profitability" description="Recorded fictional sales are shown separately. Current approved branch acquisition costs support hypothetical margins at the displayed selling price. Historical sale-time cost, unapplied adjustments and transfer-cost attribution remain unavailable." />
    <DataTable label="Branch profitability projections" columns={['Branch', 'Product and variant', 'Selling price', 'Merchandise per unit', 'Acquisition expense', 'Landed cost', 'Gross profit', 'Margin']}
      empty={!profit.projections.length ? 'Approve a matching acquisition calculation to preview margins.' : undefined}>
      {profit.projections.map(row => <tr key={JSON.stringify([row.branch, row.productId, row.variantId])}><td>{row.branch}</td><td>{row.product} · {row.variant}</td>
        <td>{money(row.price)}</td><td>{money(row.estimate.merchandise)}</td><td>{money(row.estimate.allocated)}</td>
        <td>{money(row.estimate.acquisition)}</td><td>{money(row.estimate.gross)}</td><td>{margin(row.estimate.margin)}</td></tr>)}
    </DataTable>
    {profit.projections.length > 0 && <details><summary>Model a documented discount, refund or outbound shipping cost</summary>
      <div className="admin-form shipment-fields">
        <label>Variant and branch<select value={scenario[0]} onChange={event => setScenario([event.target.value, ...scenario.slice(1)])}><option value="">Choose a cost basis</option>
          {profit.projections.map(row => { const key = JSON.stringify([row.branch, row.productId, row.variantId]); return <option key={key} value={key}>{row.branch} · {row.product} · {row.variant}</option> })}</select></label>
        {['Voucher discount PHP', 'Refund adjustment PHP', 'Outbound shipping expense PHP', 'Adjustment evidence or assumption reference'].map((label, index) =>
          <label key={label}>{label}<input value={scenario[index + 1]} onChange={event => setScenario(scenario.map((value, fieldIndex) => fieldIndex === index + 1 ? event.target.value : value))} /></label>)}
      </div>
      {simulated && <p>Simulated net merchandise sales {money(simulated.net)} · Gross merchandise profit {money(simulated.gross)} · Margin {margin(simulated.margin)} · After outbound shipping {money(simulated.afterOutbound)}</p>}
    </details>}
    <p>Internal branch transfers remain business absorbed. Accepted movement quantities are listed in the reports. The local transfer store has no procurement-lot or confirmed transfer-expense linkage.</p>
  </section>
}

function Report({ rows }: { rows: ReportRow[] }) {
  const sections = new Map<string, ReportRow[]>()
  for (const row of rows) sections.set(row.section, [...(sections.get(row.section) ?? []), row])
  return <article className="panel po-paper cost-report" aria-label="Landed cost report">
    <PanelHead title="Landed cost and profitability report" description={costDataset} />
    {[...sections].map(([section, entries]) => <section key={section}><h3>{section}</h3><DataTable label={section} columns={['Measure', 'Value']}>
      {entries.map((row, index) => <tr key={index}><th scope="row">{row.measure}</th><td>{row.value}</td></tr>)}</DataTable></section>)}
  </article>
}

export default function LandedCostWorkspace() {
  const { preview, connected } = useAdmin()
  const actor = preview?.actor && { ...preview.actor, verified: preview.security.entryAllowed }
  if (connected || !canUseCosts(actor)) return <PageHeading title="Landed cost unavailable" description="Verified Administrator access is required." />
  return <Workspace actor={actor} />
}

function Workspace({ actor }: { actor: PoActor }) {
  const { products, orders: retail } = useAdmin()
  const source = { orders: usePurchaseOrders(), receipts: useReceipts(), payables: usePayables(), products }
  const shipments = useShipments()
  useSyncExternalStore(reservationPreview.subscribe, reservationPreview.revision)
  const [params] = useSearchParams()
  const today = procurementDay()
  const [filters, setFilters] = useState<Filters>({ branch: '', supplier: '', order: '', shipment: '', artist: '', category: '', product: '', variant: '', from: '', through: today })
  const [selected, setSelected] = useState(params.get('shipment') ?? '')
  const [options, setOptions] = useState<Options>(initialOptions)
  const [history, setHistory] = useState(stored)
  const [scenario, setScenario] = useState(['', '', '', '', ''])
  const [print, setPrint] = useState(false)
  const [notice, setNotice] = useState('')
  const available = shipments.map(item => shipmentCosts(item, source))
  const selectedSource = available.find(item => item.shipment.id === selected)
  const result = selectedSource && calculate(selectedSource, options)
  const approved = activeVersions(history)
  const latest = selectedSource && latestVersion(history, selectedSource.shipment.id)
  const save: Save = (command, current) => {
    const outcome = updateHistory(stored, command, actor, { expected: history.events.length, key: crypto.randomUUID(), at: new Date().toISOString(), source: current })
    if ('error' in outcome) return outcome.error
    stored = outcome.history
    setHistory(stored)
  }
  const match = (row: Calculation['rows'][number]) => (!filters.order || filters.order === row.line.orderId) &&
    (!filters.product || filters.product === row.line.productId) && (!filters.variant || filters.variant === row.line.variantId) &&
    (!filters.artist || filters.artist === row.artist) && (!filters.category || filters.category === row.category)
  const dateValid = isDay(filters.through) && filters.through <= today && (!filters.from || isDay(filters.from) && filters.from <= filters.through)
  const inScope = (item: ShipmentCosts) => dateValid && (!filters.branch || item.shipment.branch === filters.branch) &&
    (!filters.supplier || item.shipment.supplierId === filters.supplier) && (!filters.shipment || item.shipment.id === filters.shipment) &&
    (!filters.from || item.shipment.registeredOn >= filters.from) && item.shipment.registeredOn <= filters.through
  const views: CostView[] = available.filter(inScope).map(item => {
    const version = approved.find(saved => saved.shipmentId === item.shipment.id)
    return version ? { source: version.source, result: version.calculation, label: version.reference + ' v' + version.revision + ' · Approved local snapshot' } :
      { source: item, result: item.shipment.id === selected && result ? result : calculate(item, initialOptions), label: 'Provisional known amounts' }
  })
  const reservationSales = reservationPreview.list({ role: 'admin' }).flatMap(row => row.state === 'consumed' && row.request.method !== 'cod' && row.request.lines.length === 1 ? [{
    id: row.id, day: dayFrom(row.handoff?.at ?? row.placedAt), branch: row.request.branch, productId: row.request.lines[0].productId, variantId: row.request.lines[0].variantId,
    units: row.request.lines[0].quantity, subtotal: row.quote.subtotal, discount: row.quote.discount, shipping: row.quote.shipping
  }] : [])
  const profit = profitability(dateValid ? retail : [], products, approved.filter(item => inScope(item.source)).map(item =>
    ({ ...item, calculation: { ...item.calculation, rows: item.calculation.rows.filter(match) } })),
    dateValid ? reservationPreview.transfers({ role: 'admin' }) : [], dateValid ? reservationSales : [], filters)
  const simulated = profitScenario(profit, scenario)
  const rows = reportRows(views, profit, history, match, Object.entries(filters).filter(([, value]) => value).map(([key, value]) => key + ' ' + value).join(' · '))
  if (simulated) rows.push({ section: 'Documented hypothetical adjustment', measure: simulated.chosen.branch + ' · ' + simulated.chosen.variant,
    value: ['Discount ' + money(simulated.discounts), 'Refund ' + money(simulated.refunds), 'Outbound ' + money(simulated.outbound),
      'Net merchandise ' + money(simulated.net), 'Gross ' + money(simulated.gross), 'Margin ' + margin(simulated.margin), 'After outbound ' + money(simulated.afterOutbound)].join(' · ') })
  const download = (format: 'csv' | 'xlsx' | 'pdf') => {
    try {
      const error = save({ type: 'export', format: format.toUpperCase() })
      if (error) { setNotice(error); return }
      const { body, type } = exportCosts(rows, format)
      const url = URL.createObjectURL(new Blob([body], { type }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'landed-cost.' + format
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      auditFixtureAction('Report export', true)
    } catch { setNotice('The report could not be exported.') }
  }
  if (print) return <div className="po-print-view cost-print"><div className="po-print-controls shipment-actions">
    <button className="row-action" type="button" onClick={() => setPrint(false)}>Back to landed cost</button>
    <button className="row-action" type="button" onClick={() => window.print()}>Print landed cost report</button></div><Report rows={rows} /></div>
  return <div className="shipment-workspace landed-cost-workspace">
    <PageHeading title="Landed cost management" description="Fictional acquisition comparisons and gross merchandise profitability." />
    <FiltersPanel filters={filters} set={setFilters} products={products} sources={available} />
    {!dateValid && <p role="alert">Choose a valid Manila date range ending on or before today.</p>}
    <section className="panel data-panel"><PanelHead title="Landed cost dashboard" description="Known expenses and estimates appear separately in the source register. Paid references retain their fictional evidence status." />
      <DataTable label="Landed cost summary" columns={['Measure', 'Value']}>{rows.filter(row => row.section === 'Landed cost summary')
        .map(row => <tr key={row.measure}><th scope="row">{row.measure}</th><td>{row.value}</td></tr>)}</DataTable>
      <SupplierSelect name="workbenchShipment" label="Shipment to calculate" value={selected} empty="Choose shipment" options={available.map(item => item.shipment.id)}
        display={id => available.find(item => item.shipment.id === id)?.shipment.reference ?? id} onChange={id => { setSelected(id); setOptions(latestVersion(history, id)?.options ?? initialOptions) }} />
    </section>
    {selectedSource && result && <><AllocationWorkbench source={selectedSource} result={result} options={options} setOptions={setOptions} save={save}
      reminder={latest ? 'Saved versions are available below. Changes here create a new preview.' : undefined} />
      <CostHistory source={selectedSource} history={history} save={save} restore={setOptions} /></>}
    <ProfitPanel profit={profit} scenario={scenario} setScenario={setScenario} simulated={simulated} />
    <div className="shipment-actions"><button className="row-action" type="button" disabled={!dateValid} onClick={() => download('csv')}>Download landed cost CSV</button>
      <button className="row-action" type="button" disabled={!dateValid} onClick={() => download('xlsx')}>Download landed cost Excel</button>
      <button className="row-action" type="button" disabled={!dateValid} onClick={() => download('pdf')}>Download landed cost PDF</button>
      <button className="row-action" type="button" disabled={!dateValid} onClick={() => { const error = save({ type: 'export', format: 'Print preview' }); if (error) setNotice(error); else setPrint(true) }}>Printable landed cost report</button></div>
    {notice && <p role="alert">{notice}</p>}
    <details><summary>Filtered report detail</summary><Report rows={rows} /></details>
    <details><summary>Fictional cost audit</summary><DataTable label="Cost audit" columns={['Action', 'Actor', 'Manila time', 'Reference']}>
      {history.events.map(row => <tr key={row.id}><td>{row.action}</td><td>{row.actorName}</td><td>{formatTime(row.at)}</td><td>{row.subject}</td></tr>)}
    </DataTable></details>
  </div>
}
