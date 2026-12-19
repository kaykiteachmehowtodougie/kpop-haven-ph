import { useState } from 'react'
import { DataTable, PanelHead } from '../components/Workspace'
import { supplierCurrencies, type SupplierCurrency } from '../suppliers/model'
import { formatCentavos } from '../suppliers/quote-money'
import { Choice, Entry, field, formatTime, Notes, ShipmentFacts, ShipmentFormAction } from './components'
import type { ShipmentCommand } from './commands'
import { currentDocuments, documentTypes, exceptionTypes, expenseStates, expenseTypes, investigationStates, latestExceptions, shipmentDay,
  verificationStates, type CustomsFields, type ExceptionEntry, type Expense, type ImportDocument, type Shipment } from './model'
import type { WorkspaceShipmentContext } from './ShipmentForm'
import { mayCoordinateDomestic, mayOperate, mayReportException } from './tracking'

export type SaveShipment = (command: ShipmentCommand) => string | undefined
type Props = { shipment: Shipment; context: WorkspaceShipmentContext; save: SaveShipment }
const action = (shipment: Shipment) => ({ id: shipment.id, expected: shipment.changes.length })
const optional = 'Unconfirmed'

export function Documents({ shipment, context, save }: Props) {
  const [selected, setSelected] = useState('')
  const documents = currentDocuments(shipment)
  const document = documents.find(item => item.documentId === selected)
  const orders = new Map(shipment.manifest.map(line => [line.orderId, line.orderReference]))
  return <section className="panel data-panel" aria-label="Shipment documentation">
    <PanelHead title="Import documentation" description="Fictional reference metadata. Applicable certificates, permits and filing requirements remain subject to customs and legal review." />
    <DataTable label="Import document register" columns={['Type', 'Reference', 'Issuer', 'Issued / expiry', 'Verification', 'Related record', 'Notes', 'Action']}
      empty={documents.length ? undefined : 'No document references recorded.'}>
      {documents.map(item => <tr key={item.documentId}>
        <td>{item.type}</td><td>{item.reference}</td><td>{item.issuer}</td><td>{item.issueDay}<small>{item.expires || optional}</small></td>
        <td>{item.verification}</td><td>{item.orderId ? orders.get(item.orderId) || item.orderId : shipment.reference}</td><td>{item.notes}</td>
        <td>{context.actor.role === 'admin' && mayOperate(shipment, context.actor) &&
          <button className="row-action" type="button" onClick={() => setSelected(item.documentId)}>Review document</button>}</td>
      </tr>)}
    </DataTable>
    {documents.length > 0 && <details><summary>Document verification history</summary>
      <DataTable label="Document history" columns={['Reference', 'Status', 'Recorded by', 'Manila time', 'Notes']}>
        {[...shipment.documents].reverse().map(item => <tr key={item.id}><td>{item.reference}</td><td>{item.verification}</td>
          <td>{item.actorName}</td><td>{formatTime(item.at)}</td><td>{item.notes}</td></tr>)}
      </DataTable>
    </details>}
    {context.actor.role === 'admin' && mayOperate(shipment, context.actor) &&
      <ShipmentFormAction key={document?.documentId ?? 'new'} label={document ? 'Save document revision' : 'Record import document'}
        reset={!document} save={data => {
          const result = save({ type: 'document', ...action(shipment), fields: { documentId: document?.documentId,
            type: field(data, 'documentType') as ImportDocument['type'], reference: field(data, 'documentReference'), issuer: field(data, 'issuer'),
            issueDay: field(data, 'issueDay'), expires: field(data, 'expires'), verification: field(data, 'verification') as ImportDocument['verification'],
            notes: field(data, 'notes'), orderId: field(data, 'documentOrder') } })
          if (!result) setSelected('')
          return result
        }}>
        <Choice name="documentType" label="Document type" values={documentTypes} initial={document?.type} />
        <Entry name="documentReference" label="Document reference" value={document?.reference} required />
        <Entry name="issuer" label="Issuing party" value={document?.issuer} required />
        <Entry name="issueDay" label="Document issue date" type="date" value={document?.issueDay ?? context.today} required />
        <Entry name="expires" label="Document expiry date" type="date" value={document?.expires} />
        <Choice name="verification" label="Verification status" values={verificationStates} initial={document?.verification} />
        <Choice name="documentOrder" label="Related purchase order" values={[...orders.keys()]} empty="Shipment level"
          initial={document?.orderId} display={id => orders.get(id) ?? id} />
        <Notes value={document?.notes} />
        {document && <button className="row-action" type="button" onClick={() => setSelected('')}>Cancel document edit</button>}
      </ShipmentFormAction>}
  </section>
}

const customsLabels = {
  arrivalNotice: 'Arrival notification reference', documentation: 'Documentation completeness', assessmentStatus: 'Assessment status',
  additionalInformation: 'Additional information required', assessmentReference: 'Duty or tax assessment reference',
  paymentReference: 'Payment status reference', clearanceReference: 'Customs clearance reference',
  releaseReference: 'Release authorization reference', requirements: 'Unconfirmed regulatory requirements',
} satisfies Record<keyof CustomsFields, string>

export function Customs({ shipment, context, save }: Props) {
  const latest = shipment.customs.at(-1)
  const cleared = shipmentDay(shipment, 'Customs Cleared')
  const editable = context.actor.role === 'admin' && mayOperate(shipment, context.actor) &&
    shipmentDay(shipment, 'Arrived in Philippines') && !cleared
  const names = Object.keys(customsLabels) as (keyof CustomsFields)[]
  return <section className="panel data-panel" aria-label="Customs processing">
    <PanelHead title="Customs processing preview" description="Assessment and payment references describe fictional evidence. Review regulatory requirements separately." />
    <ShipmentFacts values={[['Clearance', cleared || 'Pending preview clearance'], ...names.map((name): [string, string] => [customsLabels[name], latest?.[name] ?? ''])]} />
    {shipment.customs.length > 0 && <details><summary>Customs metadata history</summary>
      {shipment.customs.map(item => <section key={item.id}>
        <h3>{item.actorName} · {formatTime(item.at)}</h3>
        <ShipmentFacts values={names.map(name => [customsLabels[name], item[name]])} />
      </section>)}
    </details>}
    {editable && <ShipmentFormAction label="Record customs update" save={data => save({ type: 'customs', ...action(shipment),
      fields: { arrivalNotice: field(data, 'arrivalNotice'), documentation: field(data, 'documentation') as CustomsFields['documentation'],
        assessmentStatus: field(data, 'assessmentStatus'), additionalInformation: field(data, 'additionalInformation'),
        assessmentReference: field(data, 'assessmentReference'), paymentReference: field(data, 'paymentReference'),
        clearanceReference: field(data, 'clearanceReference'), releaseReference: field(data, 'releaseReference'), requirements: field(data, 'requirements') } })}>
      {names.map(name => name === 'documentation'
        ? <Choice key={name} name={name} label={customsLabels[name]} values={['Unconfirmed', 'Under review', 'Confirmed in preview']} initial={latest?.[name]} />
        : <Entry key={name} name={name} label={customsLabels[name]} value={latest?.[name]} required={name === 'arrivalNotice'} />)}
    </ShipmentFormAction>}
  </section>
}

export function Expenses({ shipment, context, save }: Props) {
  const [currency, setCurrency] = useState<SupplierCurrency>('PHP')
  const rates = context.rates.filter(item => item.base === currency && item.effectiveOn <= context.today)
  return <section className="panel data-panel" aria-label="Shipment expenses">
    <PanelHead title="Shipment cost references" description="Fictional recorded amounts. Final landed cost and settlement are handled in later phases." />
    <DataTable label="Shipment expenses" columns={['Cost', 'Type', 'Original amount', 'Frozen FX and PHP comparison', 'Source', 'Manila date', 'Verification']}
      empty={shipment.expenses.length ? undefined : 'No expense references recorded.'}>
      {shipment.expenses.map(item => <tr key={item.id}><td>{item.category}</td><td>{item.type}</td><td>{item.currency} {item.amount}</td>
        <td>{item.php === undefined ? 'FX unconfirmed' : formatCentavos(item.php)}
          {item.fx && <small>{item.fx.rate} · {item.fx.source} · {item.fx.evidence} · {item.fx.effectiveOn}</small>}</td>
        <td>{item.source}</td><td>{item.recordedOn}</td><td>{item.verification}</td></tr>)}
    </DataTable>
    {context.actor.role === 'admin' && mayOperate(shipment, context.actor) && <ShipmentFormAction label="Record expense reference" reset save={data =>
      save({ type: 'expense', ...action(shipment), fields: { category: field(data, 'expenseCategory') as Expense['category'],
        type: field(data, 'expenseType') as Expense['type'], currency, amount: field(data, 'amount'), source: field(data, 'source'),
        rateId: field(data, 'rateId'), verification: field(data, 'verification') as Expense['verification'] } })}>
      <Choice name="expenseCategory" label="Expense category" values={expenseTypes} />
      <Choice name="expenseType" label="Amount classification" values={expenseStates} />
      <label>Original currency<select name="expenseCurrency" value={currency} onChange={event => setCurrency(event.target.value as SupplierCurrency)}>
        {supplierCurrencies.map(item => <option key={item}>{item}</option>)}
      </select></label>
      <Entry name="amount" label="Original amount" required />
      <Choice key={currency} name="rateId" label="Applicable recorded FX" values={rates.map(item => item.id)}
        empty={currency === 'PHP' ? 'PHP identity' : 'FX unconfirmed'} display={id => {
          const rate = rates.find(item => item.id === id)!
          return rate.rate + ' · ' + rate.source + ' · ' + rate.effectiveOn + ' · ' + rate.status
        }} />
      <Entry name="source" label="Cost source or assessment reference" required />
      <Choice name="verification" label="Expense verification" values={verificationStates} />
    </ShipmentFormAction>}
  </section>
}

export function Domestic({ shipment, context, save }: Props) {
  const plan = shipment.domestic.at(-1)
  const cleared = shipmentDay(shipment, 'Customs Cleared')
  const dispatched = shipmentDay(shipment, 'In Domestic Transit')
  const arrived = shipmentDay(shipment, 'Arrived at Destination Branch')
  return <section className="panel data-panel" aria-label="Domestic delivery">
    <PanelHead title="Domestic delivery coordination" description="Branch arrival records a handoff for Phase 15E inspection and acceptance." />
    <ShipmentFacts values={[['Destination branch', shipment.branch], ['Delivery status', arrived ? 'Arrived at destination branch'
      : dispatched ? 'In domestic transit' : plan ? 'Awaiting domestic dispatch' : cleared ? 'Ready for domestic planning' : 'Awaiting clearance'],
      ['Provider', plan?.provider ?? ''], ['Domestic tracking', plan?.tracking ?? ''], ['Dispatched', dispatched],
      ['Estimated branch arrival', plan?.estimated ?? ''], ['Actual branch arrival', arrived], ['Receiving contact', plan?.contact ?? ''], ['Operations notes', plan?.notes ?? '']]} />
    {shipment.domestic.length > 0 && <details><summary>Domestic plan history</summary>
      <DataTable label="Domestic plan history" columns={['Provider', 'Tracking', 'Expected branch arrival', 'Contact', 'Notes', 'Recorded by']}>
        {shipment.domestic.map(item => <tr key={item.id}><td>{item.provider}</td><td>{item.tracking}</td><td>{item.estimated}</td><td>{item.contact}</td>
          <td>{item.notes}</td><td>{item.actorName}<small>{formatTime(item.at)}</small></td></tr>)}
      </DataTable>
    </details>}
    {mayCoordinateDomestic(shipment, context.actor) && <ShipmentFormAction label="Save domestic delivery plan" save={data => save({
      type: 'domestic', ...action(shipment), fields: { provider: field(data, 'domesticProvider'), tracking: field(data, 'domesticTracking'),
        estimated: field(data, 'domesticEstimated'), contact: field(data, 'receivingContact'), notes: field(data, 'domesticNotes') },
    })}>
      <Entry name="domesticProvider" label="Domestic provider" value={plan?.provider} required />
      <Entry name="domesticTracking" label="Domestic tracking reference" value={plan?.tracking} />
      <Entry name="domesticEstimated" label="Estimated branch arrival" type="date" value={plan?.estimated} />
      <Entry name="receivingContact" label="Receiving contact" value={plan?.contact} required />
      <Notes name="domesticNotes" label="Operational notes" value={plan?.notes} />
    </ShipmentFormAction>}
  </section>
}

export function Exceptions({ shipment, context, save }: Props) {
  const [selected, setSelected] = useState('')
  const exceptions = latestExceptions(shipment)
  const item = exceptions.find(exception => exception.exceptionId === selected)
  return <section className="panel data-panel" aria-label="Shipment exceptions">
    <PanelHead title="Shipment exceptions" description="Fictional investigation and resolution notes." />
    <DataTable label="Shipment exception register" columns={['Reference', 'Category', 'Reported', 'Evidence and description', 'Reviewer', 'Status', 'Resolution and reason', 'Actions']}
      empty={exceptions.length ? undefined : 'No exceptions reported.'}>
      {exceptions.map(record => <tr key={record.exceptionId}><td>{record.reference}</td><td>{record.category}</td><td>{record.reportedOn}</td>
        <td>{record.evidence}<small>{record.description}</small></td><td>{context.employees[record.reviewer] ?? record.reviewer}</td><td>{record.status}</td>
        <td>{record.resolution}<small>{record.reason}</small></td><td>{record.status !== 'Resolved' && context.actor.role === 'admin' && mayOperate(shipment, context.actor) &&
          <button className="row-action" type="button" onClick={() => setSelected(record.exceptionId)}>Review exception</button>}</td></tr>)}
    </DataTable>
    {exceptions.length > 0 && <details><summary>Exception history</summary>
      <DataTable label="Exception history" columns={['Reference', 'Status', 'Time', 'Actor', 'Evidence', 'Resolution', 'Reason']}>
        {[...shipment.exceptions].reverse().map(record => <tr key={record.id}><td>{record.reference}</td><td>{record.status}</td>
          <td>{formatTime(record.at)}</td><td>{record.actorName}</td><td>{record.evidence}</td><td>{record.resolution}</td><td>{record.reason}</td></tr>)}
      </DataTable>
    </details>}
    {mayReportException(shipment, context.actor) && <ShipmentFormAction key={item?.exceptionId ?? 'report'} label={item ? 'Save exception review' : 'Report shipment exception'}
      reset={!item} save={data => {
        const result = save({ type: 'exception', ...action(shipment), fields: { exceptionId: item?.exceptionId,
          reference: item?.reference ?? field(data, 'exceptionReference'),
          category: field(data, 'exceptionCategory') as ExceptionEntry['category'], reportedOn: item?.reportedOn ?? field(data, 'reportedOn'),
          description: field(data, 'exceptionDescription'), evidence: field(data, 'evidence'), reviewer: field(data, 'reviewer'),
          status: item ? field(data, 'investigation') as ExceptionEntry['status'] : 'Reported',
          resolution: field(data, 'resolution'), reason: field(data, 'resolutionReason') } })
        if (!result) setSelected('')
        return result
      }}>
      {!item && <><Entry name="exceptionReference" label="Exception reference" required />
        <Entry name="reportedOn" label="Reported date" type="date" value={context.today} required /></>}
      <Choice name="exceptionCategory" label="Exception category" values={exceptionTypes} initial={item?.category} />
      <Notes name="exceptionDescription" label="Exception description" value={item?.description} required />
      <Entry name="evidence" label="Evidence reference" value={item?.evidence} required />
      <Choice name="reviewer" label="Assigned reviewer" values={context.responsibleIds}
        initial={item?.reviewer ?? shipment.registration.responsible} display={id => context.employees[id]} />
      {item && <Choice name="investigation" label="Investigation status" values={investigationStates} initial={item.status} />}
      <Notes name="resolution" label="Proposed resolution" value={item?.resolution} />
      <Notes name="resolutionReason" label="Resolution reason" value={item?.reason} />
    </ShipmentFormAction>}
  </section>
}
