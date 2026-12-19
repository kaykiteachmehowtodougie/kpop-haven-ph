import { type ReactNode } from 'react'
import { Link } from 'react-router'
import { DataTable, PanelHead } from '../components/Workspace'
import { Choice, Entry, field, formatTime, Notes, ShipmentFormAction } from '../shipments/components'
import type { ReceivingCommand } from './commands'
import { criteriaNames, currentCounts, discrepancyCategories, inspectionMarks, latestCases, lineClassification, outcomes, postedInventory,
  postingStatus, receivingPath, resolutions, type Criteria, type Discrepancy, type Outcome, type Receipt } from './model'
import { ManifestChoice, type WorkspaceReceiving } from './ReceivingForm'

type Update = Exclude<ReceivingCommand, { type: 'register' }>
type Action = Update extends infer Command ? Command extends Update ? Omit<Command, 'id' | 'expected'> : never : never
type RegisterProps = { receipt: Receipt; context: WorkspaceReceiving; save: (command: ReceivingCommand) => string | undefined }

export function ReceivingAction({ label, children, save, receipt, input, reset = true }: {
  label: string; children: ReactNode; save: RegisterProps['save']; receipt: Receipt; input: (data: FormData) => Action; reset?: boolean
}) {
  return <ShipmentFormAction label={label} reset={reset} success="Receiving update recorded."
    save={data => save({ ...input(data), id: receipt.id, expected: receipt.audit.length })}>{children}</ShipmentFormAction>
}

export function Inspections({ receipt, save }: RegisterProps) {
  const available = currentCounts(receipt).filter(line => lineClassification(receipt, line).awaiting > 0n)
  const names = Object.keys(criteriaNames) as (keyof Criteria)[]
  return <section className="panel data-panel" aria-label="Product quality inspections">
    <PanelHead title="Product quality inspections" description="Authenticity documentation is recorded as evidence availability." />
    <DataTable label="Receiving inspection history" columns={['Product and variant', 'Quantity', 'Outcome', 'Criteria', 'Notes and evidence', 'Inspector']}
      empty={receipt.inspections.length ? undefined : 'No inspections recorded.'}>
      {receipt.inspections.map(item => {
        const line = currentCounts(receipt).find(row => row.allocation.id === item.lineId)!.allocation
        return <tr key={item.id}><td>{line.product} · {line.variant}</td><td>{String(item.units)}</td><td>{item.outcome}</td>
          <td><details><summary>Inspection criteria</summary><ul>{names.map(name => <li key={name}>{criteriaNames[name]} · {item.criteria[name]}</li>)}</ul></details></td>
          <td>{item.notes}<small>{item.evidence}</small><small>{item.proposedResolution}</small></td>
          <td>{item.actorName}<small>{formatTime(item.at)}</small></td></tr>
      })}
    </DataTable>
    {available.length > 0 && !receipt.cancelled && <ReceivingAction label="Record quality inspection" save={save} receipt={receipt} input={data => ({
      type: 'inspect', lineId: field(data, 'inspectionLine'), units: field(data, 'inspectionUnits'), outcome: field(data, 'outcome') as Outcome,
      criteria: Object.fromEntries(names.map(name => [name, field(data, name)])) as Criteria, notes: field(data, 'inspectionNotes'),
      evidence: field(data, 'inspectionEvidence'), proposedResolution: field(data, 'inspectionResolution'),
    })}>
      <Choice name="inspectionLine" label="Manifest line to inspect" values={available.map(line => line.allocation.id)} display={id => {
        const line = available.find(row => row.allocation.id === id)!
        return line.allocation.product + ' · ' + line.allocation.variant + ' · ' + lineClassification(receipt, line).awaiting + ' awaiting'
      }} />
      <Entry name="inspectionUnits" label="Quantity inspected" required />
      <Choice name="outcome" label="Inspection outcome" values={outcomes} initial="Awaiting Inspection" />
      {names.map(name => <Choice key={name} name={name} label={criteriaNames[name]} values={inspectionMarks} />)}
      <Notes name="inspectionNotes" label="Inspection notes" required />
      <Entry name="inspectionEvidence" label="Inspection evidence reference" />
      <Entry name="inspectionResolution" label="Proposed supplier resolution" />
    </ReceivingAction>}
  </section>
}

export function QuarantineRegister({ receipts }: { receipts: readonly Receipt[] }) {
  const rows = receipts.filter(receipt => !receipt.cancelled).flatMap(receipt => currentCounts(receipt).flatMap(count => {
    const identity = receipt.versions.at(-1)!
    const direct = [
      { quantity: count.damaged, status: 'Damaged at count' },
      { quantity: count.incorrect, status: 'Incorrect item at count' },
    ].filter(item => item.quantity > 0n).map(item => ({ ...item, key: count.allocation.id + ':' + item.status + ':' + identity.id,
      at: identity.at, actorName: identity.actorName, notes: count.notes, evidence: count.evidence, proposedResolution: '' }))
    return [...direct, ...receipt.inspections.filter(item => item.lineId === count.allocation.id &&
      item.outcome !== 'Accepted' && item.outcome !== 'Awaiting Inspection').map(item => ({
      ...item, quantity: item.units, status: item.outcome, key: item.id,
    }))].map(item => ({ ...item, line: count.allocation, receipt }))
  }))
  return <section className="panel data-panel">
    <PanelHead title="Damaged, rejected and quarantine register" description="These quantities remain unavailable in the preview." />
    <DataTable label="Damaged and rejected inventory register" columns={['Product and variant', 'Shipment and receipt', 'Quantity', 'Category',
      'Notes and evidence', 'Personnel and date', 'Proposed supplier resolution']}
      empty={rows.length ? undefined : 'No damaged or rejected goods recorded.'}>
      {rows.map(row => <tr key={row.key}><td>{row.line.product} · {row.line.variant}</td>
        <td>{row.receipt.shipmentReference}<small><Link to={receivingPath + '/' + row.receipt.id}>{row.receipt.reference}</Link></small></td>
        <td>{String(row.quantity)}</td><td>{row.status}</td><td>{row.notes}<small>{row.evidence}</small></td>
        <td>{row.actorName}<small>{formatTime(row.at)}</small></td><td>{row.proposedResolution || 'Pending review'}</td></tr>)}
    </DataTable>
  </section>
}

export function Discrepancies({ receipt, context, save }: RegisterProps) {
  const cases = latestCases(receipt)
  return <section className="panel data-panel" aria-label="Supplier discrepancies">
    <PanelHead title="Supplier discrepancy cases" description="Proposals record fictional follow-up without financial posting." />
    <DataTable label="Receiving discrepancies" columns={['Case', 'PO and variant', 'Expected / actual / affected', 'Description and evidence',
      'Reviewer', 'Status and proposal']} empty={cases.length ? undefined : 'No discrepancy cases recorded.'}>
      {cases.map(item => <tr key={item.caseId}><td>{item.reference}<small>{item.category}</small></td>
        <td>{item.line.orderReference}<small>{item.line.product} · {item.line.variant}</small></td>
        <td>{String(item.expected)} / {String(item.actual)} / {String(item.units)}</td><td>{item.description}<small>{item.evidence}</small></td>
        <td>{context.employees[item.reviewer] || item.reviewer}</td><td>{item.status}<small>{item.resolution}</small></td></tr>)}
    </DataTable>
    {receipt.cases.length > 0 && <details><summary>Discrepancy decision history</summary>
      <DataTable label="Discrepancy decision history" columns={['Reference', 'Status', 'Proposal', 'Reason', 'Actor', 'Time']}>
        {receipt.cases.map(item => <tr key={item.id}><td>{item.reference}</td><td>{item.status}</td><td>{item.resolution}</td>
          <td>{item.reason || item.description}</td><td>{item.actorName}</td><td>{formatTime(item.at)}</td></tr>)}
      </DataTable>
    </details>}
    {!receipt.cancelled && <details><summary>Report supplier discrepancy</summary>
      <ReceivingAction label="Record discrepancy case" save={save} receipt={receipt} input={data => ({
        type: 'discrepancy', lineId: field(data, 'caseLine'), reference: field(data, 'caseReference'),
        category: field(data, 'caseCategory') as Discrepancy['category'], actual: field(data, 'caseActual'), units: field(data, 'caseUnits'),
        description: field(data, 'caseDescription'), evidence: field(data, 'caseEvidence'), reviewer: field(data, 'caseReviewer'),
      })}>
        <ManifestChoice context={context} shipmentId={receipt.shipmentId} name="caseLine" label="Affected manifest line" />
        <Entry name="caseReference" label="Discrepancy reference" required />
        <Choice name="caseCategory" label="Discrepancy category" values={discrepancyCategories} />
        <Entry name="caseActual" label="Actual quantity" required /><Entry name="caseUnits" label="Affected quantity" required />
        <Notes name="caseDescription" label="Discrepancy description" required />
        <Entry name="caseEvidence" label="Discrepancy evidence reference" required />
        <Choice name="caseReviewer" label="Assigned reviewer" values={context.eligibleReviewers} display={id => context.employees[id]} />
      </ReceivingAction>
    </details>}
    {context.actor.role === 'admin' && !receipt.cancelled && cases.filter(item => item.status !== 'Resolved').map(item =>
      <details key={item.caseId}><summary>Review {item.reference}</summary>
        <ReceivingAction label="Save discrepancy review" save={save} receipt={receipt} input={data => ({
          type: 'resolve', caseId: item.caseId, status: field(data, 'caseStatus') as 'Investigating' | 'Resolved',
          resolution: field(data, 'caseResolution') as Discrepancy['resolution'], reason: field(data, 'caseReason'),
        })}>
          <Choice name="caseStatus" label="Investigation status" values={['Investigating', 'Resolved']} />
          <Choice name="caseResolution" label="Proposed resolution" values={resolutions} initial={item.resolution} />
          <Notes name="caseReason" label="Discrepancy review reason" required />
        </ReceivingAction>
      </details>)}
  </section>
}

export function PostingRegister({ receipt, context, save }: RegisterProps) {
  const rows = currentCounts(receipt).filter(line => lineClassification(receipt, line).awaitingSubmission > 0n)
  return <section className="panel data-panel" aria-label="Inventory posting approval">
    <PanelHead title="Inventory posting approval" description="Only an Administrator can approve and post accepted quantities to fictional branch inventory." />
    <DataTable label="Receiving posting history" columns={['Product and variant', 'Quantity', 'Decision', 'Actor', 'Time', 'Reason', 'Movement reference']}
      empty={receipt.postings.length ? undefined : 'No posting requests yet.'}>
      {receipt.postings.flatMap(request => {
        const line = currentCounts(receipt).find(item => item.allocation.id === request.lineId)!.allocation
        return request.events.map(event => <tr key={event.id}><td>{line.product} · {line.variant}</td><td>{String(request.units)}</td>
          <td>{event.status}</td><td>{event.actorName}</td><td>{formatTime(event.at)}</td><td>{event.reason}</td><td>{event.movement || '—'}</td></tr>)
      })}
    </DataTable>
    {rows.length > 0 && !receipt.cancelled && <ReceivingAction label="Submit accepted units for posting" save={save} receipt={receipt} input={data => ({
      type: 'submit', lineId: field(data, 'postingLine'), units: field(data, 'postingUnits'), reason: field(data, 'postingReason'),
    })}>
      <Choice name="postingLine" label="Accepted manifest line" values={rows.map(item => item.allocation.id)} display={id => {
        const line = rows.find(item => item.allocation.id === id)!
        return line.allocation.product + ' · ' + line.allocation.variant + ' · ' + lineClassification(receipt, line).awaitingSubmission + ' eligible'
      }} />
      <Entry name="postingUnits" label="Accepted units to submit" required />
      <Notes name="postingReason" label="Posting submission reason" required />
    </ReceivingAction>}
    {context.actor.role === 'admin' && !receipt.cancelled && receipt.postings.map(request => {
      const status = postingStatus(request)
      if (status !== 'Submitted' && status !== 'Approved') return null
      const line = currentCounts(receipt).find(item => item.allocation.id === request.lineId)!.allocation
      return <details key={request.id}>
        <summary>{status} · {line.product} · {line.variant} · {String(request.units)} units</summary>
        <ReceivingAction label={status === 'Submitted' ? 'Record Administrator posting decision' : 'Confirm fictional inventory posting'}
          save={save} receipt={receipt} input={data => ({ type: status === 'Approved' ? 'post' : field(data, 'postingDecision') as 'approve' | 'reject',
            requestId: request.id, reason: field(data, 'postingDecisionReason') })}>
          {status === 'Submitted' && <Choice name="postingDecision" label="Administrator posting decision" values={['approve', 'reject']}
            display={value => value === 'approve' ? 'Approve accepted quantities' : 'Reject posting request'} />}
          <Notes name="postingDecisionReason" label="Administrator decision reason" required />
        </ReceivingAction>
      </details>
    })}
  </section>
}

export function PostedInventory({ receipts }: { receipts: readonly Receipt[] }) {
  const rows = postedInventory(receipts)
  return <section className="panel data-panel" aria-label="Fictional posted procurement inventory">
    <PanelHead title="Fictional posted procurement inventory" description="Approved posting movements add units to this preview ledger." />
    <DataTable label="Posted procurement inventory" columns={['Branch', 'Product', 'Variant', 'Available units in preview']}
      empty={rows.length ? undefined : 'No accepted goods have been posted.'}>
      {rows.map(row => <tr key={JSON.stringify([row.branch, row.line.productId, row.line.variantId])}><td>{row.branch}</td>
        <td>{row.line.product}</td><td>{row.line.variant}</td><td>{String(row.units)}</td></tr>)}
    </DataTable>
  </section>
}
