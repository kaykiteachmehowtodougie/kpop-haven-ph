import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { DataTable, PageHeading, PanelHead } from '../components/Workspace'
import { useAdmin } from '../context'
import { usePayables } from '../payables/store'
import type { PoActor } from '../purchase-orders/model'
import { usePurchaseOrders } from '../purchase-orders/store'
import { useReceipts } from '../receiving/store'
import { Choice, Entry, field, formatTime, Notes, ShipmentFormAction } from '../shipments/components'
import { useShipments } from '../shipments/store'
import { SupplierSelect } from '../suppliers/forms'
import { canManageSuppliers, countryName, supplierCurrencies, supplierName, supplierStatuses, supplierTypes } from '../suppliers/model'
import { useProcurement } from '../suppliers/procurement-store'
import { procurementDay } from '../suppliers/quotation'
import { useSuppliers } from '../suppliers/supplier-store'
import { analyze, defaultFilters, variantKey, type Analytics, type Filters, type Scorecard, type Sources } from './analytics'
import { criteria, filterIssue, initialWeights, periodStart, recordEvaluation, reviewOutcomes, scoreMeasures, weightedScore,
  type Evaluation, type Measure, type Weights } from './evaluations'
import { dataset, exportReport, noData, rateLabel, reportRows } from './report'
import type { ReportRow } from '../../features/support/analytics'
import { auditFixtureAction } from '../security-audit/events'
import '../shipments/shipments.css'
import '../purchase-orders/purchase-orders.css'
import './performance.css'

let evaluations: readonly Evaluation[] = []
const unique = (values: string[]) => [...new Set(values.filter(Boolean))].sort()

function FiltersForm({ source, draft, setDraft, apply }: { source: Sources; draft: Filters; setDraft: (filters: Filters) => void; apply: (event: FormEvent) => void }) {
  const products = source.products.filter(item => (!draft.category || item.category === draft.category) && (!draft.artist || item.artist === draft.artist))
  const variantOptions = products.filter(item => !draft.product || item.id === draft.product).flatMap(item =>
    item.variants.map(variant => [variantKey(item.id, variant.id), item.name + ' · ' + variant.label] as const))
  const options = (key: keyof Filters, label: string, values: readonly string[], display?: (value: string) => string) =>
    <SupplierSelect name={key} label={label} options={values} empty={'All ' + label.toLowerCase()} value={draft[key]} display={display} onChange={value => {
      const clear = ['category', 'artist'].includes(key) ? { product: '', variant: '' } : key === 'product' ? { variant: '' } : {}
      setDraft({ ...draft, ...clear, [key]: value })
    }} />
  return <form className="admin-form" onSubmit={apply}>
    <div className="shipment-fields">
      {options('supplier', 'Suppliers', source.suppliers.map(item => item.id), id => supplierName(source.suppliers.find(item => item.id === id)!))}
      {options('country', 'Countries', unique(source.suppliers.map(item => item.country)), countryName)}
      {options('type', 'Supplier types', supplierTypes)}
      {options('status', 'Supplier statuses', supplierStatuses)}
      {options('currency', 'Record currencies', supplierCurrencies)}
      {options('category', 'Product categories', unique(source.products.map(item => item.category)))}
      {options('artist', 'Artists', unique(source.products.map(item => item.artist)))}
      {options('product', 'Products', products.map(item => item.id), id => products.find(item => item.id === id)!.name)}
      {options('variant', 'Variants', variantOptions.map(item => item[0]), id => variantOptions.find(item => item[0] === id)![1])}
      <label>Manila period preset<select aria-label="Manila period preset" value="" onChange={event => setDraft({ ...draft,
        from: periodStart(source.today, event.target.value), through: source.today })}>
        <option value="">Choose preset or edit dates</option>{['Monthly', 'Quarterly', 'Annual', 'All recorded'].map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Period from<input type="date" name="from" value={draft.from} onChange={event => setDraft({ ...draft, from: event.target.value })} /></label>
      <label>Period through<input type="date" name="through" required value={draft.through} onChange={event => setDraft({ ...draft, through: event.target.value })} /></label>
    </div>
    <button className="row-action primary-action" type="submit">Apply performance filters</button>
  </form>
}

function Report({ rows, title, printable = false }: { rows: ReportRow[]; title: string; printable?: boolean }) {
  const groups = new Map<string, ReportRow[]>()
  for (const row of rows) {
    const members = groups.get(row.section)
    if (members) members.push(row)
    else groups.set(row.section, [row])
  }
  return <article className={printable ? 'panel po-paper' : 'panel data-panel'} aria-label={title}>
    <PanelHead title={title} description={dataset} />
    {[...groups].map(([section, members]) => {
      const table = <DataTable label={section} columns={['Measure', 'Value']}>{members.map((row, index) =>
        <tr key={index}><th scope="row">{row.measure}</th><td>{row.value}</td></tr>)}</DataTable>
      return printable ? <section key={section}><h3>{section}</h3>{table}</section> :
        <details key={section} open={['Scope', 'Supplier directory', 'Delivery', 'PO fulfillment', 'Quality', 'Accounts payable'].includes(section)}>
          <summary>{section}</summary>{table}</details>
    })}
  </article>
}

function ReportActions({ rows, showPrint }: { rows: ReportRow[]; showPrint: () => void }) {
  const [error, setError] = useState('')
  function download(format: 'csv' | 'xlsx' | 'pdf') {
    try {
      const { body, type } = exportReport(rows, format)
      const url = URL.createObjectURL(new Blob([body], { type }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'supplier-performance.' + format
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      auditFixtureAction('Report export', true)
      setError('')
    } catch {
      auditFixtureAction('Report export', false, undefined, 'precondition')
      setError('The report could not be exported. Try again.')
    }
  }
  return <div className="shipment-actions">
    <button className="row-action" type="button" onClick={() => download('csv')}>Download performance CSV</button>
    <button className="row-action" type="button" onClick={() => download('xlsx')}>Download performance Excel</button>
    <button className="row-action" type="button" onClick={() => download('pdf')}>Download performance PDF</button>
    <button className="row-action" type="button" onClick={showPrint}>Printable performance report</button>
    {error && <p role="alert">{error}</p>}
  </div>
}

type Comparison = { card: Scorecard; measures: Measure[]; score?: number }
function ComparisonTable({ rows, weights, setWeights, select }: { rows: Comparison[]; weights: Weights;
  setWeights: (value: Weights) => void; select: (id: string) => void }) {
  const [criterion, setCriterion] = useState<string>('Composite score')
  const value = (row: Comparison) => criterion === 'Composite score' ? row.score : row.measures.find(item => item.criterion === criterion)?.value
  const compared = [...rows].sort((a, b) => criterion === 'Open findings' ? a.card.discrepancies.open - b.card.discrepancies.open :
    (value(b) ?? -1) - (value(a) ?? -1))
  return <section className="panel data-panel">
    <PanelHead title="Supplier comparison" description="Provisional score = sum of weighted metric percentages divided by the sum of enabled weights. Set a weight to zero to exclude a criterion. Every enabled criterion needs data; quote scoring requires an exact variant and two eligible suppliers." />
    <div className="admin-form shipment-fields">
      {criteria.map((key, index) => <label key={key}>{key} weight<input name={'weight-' + index} type="number" min="0" max="100" step="1" value={weights[key]}
        onChange={event => setWeights({ ...weights, [key]: Number(event.target.value) })} /></label>)}
      <label>Compare by<select value={criterion} onChange={event => setCriterion(event.target.value)}>
        {['Composite score', ...criteria, 'Open findings'].map(key => <option key={key}>{key}</option>)}</select></label>
    </div>
    {criterion === 'Open findings' && <p>Sorted by recorded finding count. Open findings have no supplier error determination or score weight.</p>}
    <DataTable label="Supplier comparison" columns={['Supplier scorecard', ...criteria, 'Open findings', 'Provisional score']}
      empty={!rows.length ? 'No suppliers match these filters.' : undefined}>
      {compared.map(({ card, measures, score }) => <tr key={card.supplier.id}>
        <td><button type="button" className="row-action" onClick={() => select(card.supplier.id)}>{supplierName(card.supplier)}</button></td>
        {measures.map(row => <td key={row.criterion}>{rateLabel(row.value)}<small>{row.numerator}/{row.denominator} · {row.samples} samples</small></td>)}
        <td>{card.discrepancies.open}</td><td>{rateLabel(score)}</td>
      </tr>)}
    </DataTable>
  </section>
}

function ScorecardView({ row, filters, rows, save }: { row: Comparison; filters: Filters; rows: ReportRow[]; save: (data: FormData) => string | undefined }) {
  const { card, measures, score } = row
  return <section className="panel data-panel" aria-label="Supplier scorecard">
    <PanelHead title={supplierName(card.supplier) + ' scorecard'} description={[card.supplier.type, countryName(card.supplier.country), card.supplier.status,
      (filters.from || 'Earliest') + ' through ' + filters.through].join(' · ')}>
      <Link to={'/admin/suppliers/' + card.supplier.id} className="row-action">Supplier profile</Link>
    </PanelHead>
    <p>Provisional score · {rateLabel(score)}</p>
    <DataTable label="Scorecard evidence" columns={['Criterion', 'Value', 'Numerator', 'Denominator', 'Samples', 'Excluded records']}>
      {measures.map(item => <tr key={item.criterion}><th scope="row">{item.criterion}</th><td>{rateLabel(item.value)}</td>
        <td>{item.numerator}</td><td>{item.denominator}</td><td>{item.samples}</td><td>{item.excluded}</td></tr>)}
    </DataTable>
    <details><summary>Supplier scorecard source metrics</summary><Report rows={rows} title="Supplier scorecard source metrics" /></details>
    <PanelHead title="Record fictional supplier evaluation" description="Saves the selected period, figures, weights and review notes. Supplier status stays under the existing supplier workflow." />
    <ShipmentFormAction label="Save supplier evaluation" save={save} reset success="Fictional supplier evaluation saved.">
      <Entry name="references" label="Supporting record references" required />
      <Choice name="outcome" label="Review outcome" values={reviewOutcomes} />
      <Notes name="strengths" label="Observed strengths" />
      <Notes name="weaknesses" label="Identified weaknesses" />
      <Notes name="recommendations" label="Improvement recommendations" />
    </ShipmentFormAction>
  </section>
}

function History({ history }: { history: readonly Evaluation[] }) {
  const [saved, setSaved] = useState('')
  const detail = history.find(item => item.id === saved)
  return <section className="panel data-panel">
    <PanelHead title="Saved evaluation history" description="Historical comparisons show captured values with their original periods and criteria. Compare like scopes and weights when interpreting the results." />
    <DataTable label="Historical supplier comparisons" columns={['Saved evaluation', 'Period', 'Criteria and weights', 'Recorded metrics', 'Score', 'Outcome', 'Administrator and date']}
      empty={!history.length ? 'No saved evaluations in this session.' : undefined}>
      {history.map(item => <tr key={item.id}><td><button className="row-action" type="button" onClick={() => setSaved(item.id)}>{item.supplier}</button></td>
        <td>{item.filters.from || 'Earliest'} through {item.filters.through}</td>
        <td>{criteria.filter(key => item.weights[key]).map(key => key + ' ' + item.weights[key]).join(', ')}</td>
        <td>{item.measures.map(row => <small key={row.criterion}>{row.criterion} · {rateLabel(row.value)} · {row.numerator}/{row.denominator}</small>)}</td>
        <td>{rateLabel(item.score)}</td><td>{item.outcome}</td><td>{item.actor} · {formatTime(item.at)}</td></tr>)}
    </DataTable>
    {detail && <div aria-label="Saved supplier evaluation">
      <PanelHead title={detail.supplier + ' saved evaluation'} description={Object.entries(detail.filters).filter(([key, value]) =>
        value && !['supplier', 'from', 'through'].includes(key)).map(([key, value]) => key + ' ' + value).join(' · ')} />
      <dl><dt>Supporting references</dt><dd>{detail.references}</dd><dt>Strengths</dt><dd>{detail.strengths || 'Unrecorded'}</dd>
        <dt>Weaknesses</dt><dd>{detail.weaknesses || 'Unrecorded'}</dd><dt>Recommendations</dt><dd>{detail.recommendations || 'Unrecorded'}</dd></dl>
      <Report rows={detail.rows} title="Captured supplier performance" />
    </div>}
  </section>
}

function Discrepancies({ findings }: { findings: Analytics['discrepancies']['cases'] }) {
  return <section className="panel data-panel"><PanelHead title="Supplier discrepancy history" description="Recorded case and review statuses. Open findings have no fault determination." />
    <DataTable label="Supplier discrepancy history" columns={['Source reference', 'Finding', 'Investigation status', 'Recorded decision', 'Recorded by', 'Reported']}
      empty={!findings.length ? 'No discrepancy records match this scope.' : undefined}>
      {findings.map(item => <tr key={item.id}><td><Link to={item.sourcePath}>{item.reference}</Link></td>
        <td>{item.category}</td><td>{item.status}</td><td>{item.decision || 'Unrecorded'}</td><td>{item.reviewer}</td><td>{item.first}</td></tr>)}
    </DataTable>
  </section>
}

export default function PerformanceWorkspace() {
  const { preview, connected, products } = useAdmin()
  const [params] = useSearchParams()
  const today = procurementDay()
  const source = { suppliers: useSuppliers(), products, procurement: useProcurement(), orders: usePurchaseOrders(), shipments: useShipments(),
    receipts: useReceipts(), payables: usePayables(), today }
  const [filters, setFilters] = useState(() => defaultFilters(today))
  const [draft, setDraft] = useState(filters)
  const [selected, select] = useState(params.get('supplier') ?? '')
  const [weights, setWeights] = useState(initialWeights)
  const [error, setError] = useState('')
  const [print, setPrint] = useState(false)
  const [history, setHistory] = useState(evaluations)
  const actor = preview?.actor && { ...preview.actor, verified: preview.security.entryAllowed }
  if (connected || !canManageSuppliers(actor)) return <PageHeading title="Supplier performance unavailable" description="Verified Administrator access is required." />
  return <PerformanceContent {...{ source, filters, setFilters, draft, setDraft, selected, select, weights, setWeights, error, setError, print, setPrint, history, setHistory }} actor={actor!} />
}

function PerformanceContent({ source, filters, setFilters, draft, setDraft, selected, select, weights, setWeights, error, setError, print, setPrint,
  history, setHistory, actor }: { source: Sources; filters: Filters; setFilters: (value: Filters) => void; draft: Filters; setDraft: (value: Filters) => void;
    selected: string; select: (value: string) => void; weights: Weights; setWeights: (value: Weights) => void;
    error: string; setError: (value: string) => void; print: boolean; setPrint: (value: boolean) => void; history: readonly Evaluation[];
    setHistory: (value: readonly Evaluation[]) => void; actor: PoActor }) {
  const report = analyze(source, filters)
  const comparison = report.scorecards.map(card => {
    const measures = scoreMeasures(card, report.quote.groups, filters.variant)
    return { card, measures, score: weightedScore(measures, weights) }
  })
  const active = comparison.find(row => row.card.supplier.id === selected)
  const visibleHistory = history.filter(row => report.suppliers.some(item => item.id === row.supplierId) &&
    (!filters.from || row.filters.through >= filters.from) && (!row.filters.from || row.filters.from <= filters.through))
  const comparisonRows = (entries: Comparison[]): ReportRow[] => entries.flatMap(row => {
    const section = 'Scorecard · ' + supplierName(row.card.supplier)
    return [{ section, measure: 'Provisional score', value: rateLabel(row.score) }, ...row.measures.map(item => ({ section,
      measure: item.criterion + ' · weight ' + weights[item.criterion], value: [rateLabel(item.value), item.numerator + '/' + item.denominator,
        item.samples + ' samples', 'Excluded: ' + item.excluded].join(' · ') }))]
  })
  const rows = [...reportRows(report, filters, visibleHistory), ...comparisonRows(comparison)]
  const supplierFilters = { ...filters, supplier: selected }
  const supplierRows = active ? [...reportRows(analyze(source, supplierFilters), supplierFilters, visibleHistory), ...comparisonRows([active])] : []
  if (print) return <div className="po-print-view performance-print">
    <div className="po-print-controls shipment-actions"><button type="button" className="row-action" onClick={() => setPrint(false)}>Back to performance</button>
      <button type="button" className="row-action primary-action" onClick={() => window.print()}>Print performance report</button></div>
    <Report rows={rows} title="Printable supplier performance report" printable />
  </div>
  return <div className="shipment-workspace performance-workspace">
    <PageHeading title="Supplier performance" description="Fictional procurement analytics. Shipment estimates and open findings are shown with their recorded status." />
    <section className="panel data-panel"><PanelHead title="Performance filters" />
      <FiltersForm source={source} draft={draft} setDraft={setDraft} apply={event => {
        event.preventDefault()
        const issue = filterIssue(draft, source.today)
        setError(issue)
        if (!issue) setFilters(draft)
      }} />
      {error && <p role="alert">{error}</p>}
    </section>
    <ComparisonTable rows={comparison} weights={weights} setWeights={setWeights} select={select} />
    {active && <ScorecardView key={selected} row={active} filters={filters} rows={supplierRows} save={data => {
      const result = recordEvaluation(evaluations, { supplierId: selected, references: field(data, 'references'), outcome: field(data, 'outcome'),
        strengths: field(data, 'strengths'), weaknesses: field(data, 'weaknesses'), recommendations: field(data, 'recommendations') },
      { id: crypto.randomUUID(), at: new Date().toISOString(), filters, weights, measures: active.measures, rows: supplierRows }, active.card, actor, source.today)
      if ('error' in result) return result.error
      evaluations = result.history
      setHistory(evaluations)
    }} />}
    <ReportActions rows={rows} showPrint={() => setPrint(true)} />
    <Report rows={rows} title="Performance dashboard and reports" />
    <Discrepancies findings={report.discrepancies.cases} />
    <History history={visibleHistory} />
    {!report.suppliers.length && <p>{noData} for the selected suppliers.</p>}
  </div>
}
