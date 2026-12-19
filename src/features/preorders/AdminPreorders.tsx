import { useState } from 'react'
import { Link } from 'react-router'
import { DataTable, PageHeading, PanelHead, Status } from '../../admin/components/Workspace'
import { useAdmin } from '../../admin/context'
import { branches } from '../../admin/model'
import { usePurchaseOrders } from '../../admin/purchase-orders/store'
import { useReceipts } from '../../admin/receiving/store'
import { Choice, Entry, field, formatTime, Notes, ShipmentFacts, ShipmentFormAction } from '../../admin/shipments/components'
import { dayFrom } from '../../admin/shipments/model'
import { useShipments } from '../../admin/shipments/store'
import { eventTimestamp } from '../../admin/shipments/tracking'
import { SupplierSelect } from '../../admin/suppliers/forms'
import {
  administrator, branchPath, claimed, deadline, operator, paymentState, scopeStatus, shopPath, stageOf, statusOf, totalOf, verifiedTotal, versionOf,
  type Campaign, type CampaignStatus, type Context, type Preorders, type Reservation,
} from './model'
import { eligibleLines, lotsFor } from './procurement'
import { dispatchPreorder, usePreorderCatalog, usePreorderClock, usePreorders } from './store'
import { campaignSources, shipmentAlerts, summary } from './views'
import { CampaignForm, ExceptionRequest, pesos, type Save } from './WorkspaceForms'
import '../../admin/shipments/shipments.css'
import './preorders.css'

type Source = Pick<Context, 'orders' | 'shipments' | 'receipts' | 'at'>
const dates = (at: string) => at ? formatTime(at) : 'Unrecorded'

function Fulfillment({ row, state, campaign, source, save }: { row: Reservation; state: Preorders; campaign: Campaign; source: Source; save: Save }) {
  const current = statusOf(row)
  const lots = lotsFor(state, campaign, source, row.branch)
  const ready = claimed(row) === row.units
  const settled = verifiedTotal(row) === row.total
  const next = !settled || !ready || current === 'Completed' || current === 'Cancelled' ? undefined :
    current === 'Reserved' ? 'Ready' : row.mode === 'Delivery' && current === 'Ready' ? 'Dispatched' : 'Completed'
  return <>
    <ShipmentFacts values={[[ 'Customer recipient', row.recipient ], ['Accepted arrangement reference', row.arrangementRef], ['Fulfillment', row.mode], ['Branch', row.branch],
      ['Payment clearance', settled ? 'Cleared' : 'Awaiting clearance'], ['Demand / posted units reserved', String(row.units) + ' / ' + String(claimed(row))], ['Status', current]]} />
    <DataTable label={'Posted allocations for ' + row.reference} columns={['Shipment', 'Goods receipt', 'Posting movement', 'Units', 'Recorded by']}
      empty={!row.claims.length ? 'No posted units reserved for this pre-order.' : undefined}>
      {row.claims.map(item => <tr key={item.id}><td>{item.shipment}</td><td>{item.receipt}</td><td>{item.movement}</td>
        <td>{String(item.units)}</td><td>{item.actorName}</td></tr>)}
    </DataTable>
    {current === 'Reserved' && settled && !ready && lots.length > 0 && <ShipmentFormAction label="Reserve posted units for fulfillment" reset
      success="Fictional posted units reserved." save={data => {
        const lot = lots.find(item => item.id + '/' + item.batch.id === field(data, 'postedLot'))
        return lot ? save({ type: 'claim', id: row.id, lotId: lot.id, batchId: lot.batch.id, units: field(data, 'claimUnits') }) : 'Choose posted receiving evidence.'
      }}>
      <Choice name="postedLot" label="Available posted lot" empty="Choose goods receipt" values={lots.map(item => item.id + '/' + item.batch.id)} display={id => {
        const lot = lots.find(item => item.id + '/' + item.batch.id === id)!
        return lot.receipt + ' · ' + lot.movement + ' · ' + lot.available + ' available'
      }} />
      <Entry name="claimUnits" label="Units to reserve" required />
    </ShipmentFormAction>}
    {next && <ShipmentFormAction key={next} label={next === 'Ready' ? 'Mark ready for fulfillment' : next === 'Dispatched' ? 'Record customer delivery dispatch' :
      row.mode === 'Pickup' ? 'Confirm verified pickup' : 'Confirm verified delivery'} save={data => save({ type: 'fulfill', id: row.id, status: next,
      reference: field(data, 'handoffReference'), verifiedRecipient: data.has('verifiedRecipient') })}>
      <Entry name="handoffReference" label="Unique fictional fulfillment or tracking reference" required />
      {next === 'Completed' && <label><input name="verifiedRecipient" type="checkbox" required /> Confirm the accepted recipient and handoff</label>}
    </ShipmentFormAction>}
    {row.progress.length > 0 && <ul>{row.progress.map(item => <li key={item.id}>{item.status} · {item.reference} · {dates(item.at)} · {item.actorName}</li>)}</ul>}
  </>
}

function Finance({ row, at, save }: { row: Reservation; at: string; save: Save }) {
  const current = statusOf(row)
  const paid = verifiedTotal(row)
  return <>
    <ShipmentFacts values={[[ 'Original amount', pesos(row.total) ], ['Required initial amount', pesos(row.initial)], ['Verified payments', pesos(paid)],
      ['Outstanding balance', pesos(row.total - paid)], ['Payment status', paymentState(row, at)], ['Applicable payment deadline', dates(deadline(row, stageOf(row)))]]} />
    <DataTable label={'Evidence for ' + row.reference} columns={['Method and reference', 'Original amount', 'Status', 'Decision']}
      empty={!row.evidence.length ? 'No payment evidence.' : undefined}>
      {row.evidence.map(item => <tr key={item.id}><td>{item.method} · {item.reference}<small>{item.document}</small></td>
        <td>{pesos(item.amount)}</td><td>{item.state}</td><td>{item.decision ? item.decision.actorName + ' · ' + item.decision.reason : 'Awaiting review'}</td></tr>)}
    </DataTable>
    {row.evidence.filter(item => item.state === 'Pending').map(item => <ShipmentFormAction key={item.id} label="Record evidence decision"
      save={data => save({ type: 'verify', id: row.id, evidenceId: item.id, approve: field(data, 'proofDecision') === 'Verify', reason: field(data, 'proofReason') })}>
      <Choice name="proofDecision" label="Evidence decision" values={['Verify', 'Reject']} />
      <Notes name="proofReason" label="Verification or rejection reason" required />
    </ShipmentFormAction>)}
    {current === 'Reserved' && paid < row.total && <details><summary>Extend applicable payment deadline</summary>
      <ShipmentFormAction label="Record deadline extension" save={data => save({ type: 'extend', id: row.id,
        until: eventTimestamp(field(data, 'extensionUntil')), reason: field(data, 'extensionReason') })}>
        <Entry name="extensionUntil" label="New deadline in Manila" type="datetime-local" required /><Notes name="extensionReason" label="Exception reason" required />
      </ShipmentFormAction>
    </details>}
    {!!row.extensions.length && <ul>{row.extensions.map(item => <li key={item.id}>{item.stage} extended to {dates(item.until)} · {item.reason}</li>)}</ul>}
    {(current === 'Reserved' || current === 'Ready') && !row.reviews.some(item => !item.outcome) && <ExceptionRequest row={row} save={save} />}
    {row.reviews.map(item => <details key={item.id}><summary>{item.category} · {item.outcome ?? 'Pending review'}</summary>
      <p>{item.detail}</p>{item.decision && <p>{item.decision.actorName} · {item.decision.reason}</p>}
      {!item.outcome && <ShipmentFormAction label="Record cancellation review" save={data => save({ type: 'resolve', id: row.id, reviewId: item.id,
        outcome: field(data, 'reviewOutcome') as 'Declined' | 'Cancelled without disbursement' | 'Referred to Finance', reason: field(data, 'reviewReason') })}>
        <Choice name="reviewOutcome" label="Financial review outcome" values={['Declined', 'Referred to Finance', 'Cancelled without disbursement']} />
        <Notes name="reviewReason" label="Exception decision reason" required />
      </ShipmentFormAction>}
    </details>)}
  </>
}

function Procurement({ campaign, state, source, save }: { campaign: Campaign; state: Preorders; source: Source; save: Save }) {
  const eligible = eligibleLines(campaign, source.orders)
  const key = (row: typeof eligible[number]) => JSON.stringify([row.order.id, row.version.id, row.line.id])
  const batches = campaignSources(state, campaign, source)
  const alerts = shipmentAlerts(state, campaign, source)
  return <section className="panel data-panel">
    <PanelHead title="Procurement and incoming shipments" description="Link authorized PO quantities. Shipment figures refer to the full linked manifest line and can be shared across campaigns." />
    {campaign.status !== 'Cancelled' && <ShipmentFormAction label="Link approved procurement batch" reset success="Procurement batch linked." save={data => {
      const selected = eligible.find(row => key(row) === field(data, 'approvedLine'))
      return selected ? save({ type: 'batch', id: campaign.id, orderId: selected.order.id, versionId: selected.version.id, lineId: selected.line.id,
        units: field(data, 'batchUnits') }) : 'Choose an exact approved PO line.'
    }}>
      <Choice name="approvedLine" label="Approved PO variant and destination" empty="Choose approved line" values={eligible.map(key)}
        display={id => { const row = eligible.find(item => key(item) === id)!; return row.order.reference + ' · ' + row.line.quote.variantName + ' · ' + row.branch + ' · ' + row.line.units + ' ordered' }} />
      <Entry name="batchUnits" label="Units linked to this campaign" required />
    </ShipmentFormAction>}
    {batches.map(item => <details open key={item.batch.id}><summary>{item.batch.order} · {item.batch.supplier} · {item.batch.units.toString()} linked · {item.status}</summary>
      <p>Quote {item.batch.quote} · {item.batch.branch} · Approved version {item.batch.versionId}</p>
      <DataTable label={'Incoming shipments for ' + item.batch.order} columns={['Shipment', 'Tracking / customs', 'Estimated / revised / actual PH arrival',
        'Ordered / dispatched / physical / accepted', 'Damaged / rejected / missing / quarantined', 'Posted', 'Receiving and discrepancies']}
        empty={!item.movements.length ? 'No matching shipments are recorded.' : undefined}>
        {item.movements.map(row => <tr key={row.line.id}><td>{row.shipment.reference}</td><td>{row.status} · {row.shipment.customs.at(-1)?.documentation ?? 'Customs unrecorded'}</td>
          <td>{[row.arrival.original, row.arrival.latest !== row.arrival.original ? row.arrival.latest : '', row.arrival.arrived].map(value => value || 'Unrecorded').join(' / ')}</td>
          <td>{[row.line.ordered, row.dispatched, row.physical, row.accepted].join(' / ')}</td><td>{[row.damaged, row.rejected, row.missing, row.quarantined].join(' / ')}</td>
          <td>{String(row.posted)}</td><td>{[...row.counts.map(count => count.receipt.reference), ...row.cases.map(entry => entry.reference + ' · ' + entry.status)].join(', ') || 'Unrecorded'}</td></tr>)}
      </DataTable>
    </details>)}
    {!!alerts.length && <details><summary>Administrator shipment and receiving notices</summary>
      <ul>{alerts.map(item => <li key={item.id}>{item.kind} · {item.at.length > 10 ? dates(item.at) : item.at}</li>)}</ul>
    </details>}
  </section>
}

export default function AdminPreorders({ branchOnly = false }: { branchOnly?: boolean }) {
  const { preview, connected } = useAdmin()
  const actor = preview?.actor && { ...preview.actor, verified: preview.security.entryAllowed }
  const state = usePreorders()
  const catalog = usePreorderCatalog()
  const source = { orders: usePurchaseOrders(), shipments: useShipments(), receipts: useReceipts(), at: usePreorderClock() }
  const [selected, select] = useState('')
  const [filters, setFilters] = useState({ query: '', status: '', product: '', variant: '', artist: '', branch: '', from: '', through: '' })
  const save: Save = command => {
    const response = dispatchPreorder(command, { ...source, expected: state.events.length, actor })
    if ('error' in response) return response.error
    if (command.type === 'campaign') select(response.id)
  }
  if (connected || (branchOnly ? !branches.some(branch => operator(actor, branch)) : !administrator(actor))) {
    return <PageHeading title="Pre-order workspace unavailable" description="This fictional account is outside the required scope." />
  }
  const campaign = state.campaigns.find(item => item.id === selected)
  const scopedCampaigns = state.campaigns.filter(item => {
    const version = versionOf(item)
    return (!filters.status || filters.status === scopeStatus(item, source.at)) && (!filters.product || filters.product === item.productId) &&
      (!filters.variant || filters.variant === item.variantId) && (!filters.artist || filters.artist === item.artist) &&
      (!filters.branch || version.terms.branches.some(branch => branch === filters.branch)) &&
      (!filters.from || dayFrom(version.terms.closes) >= filters.from) && (!filters.through || dayFrom(version.terms.opens) <= filters.through) &&
      (item.reference + ' ' + version.name + ' ' + item.product + ' ' + item.variant).toLowerCase().includes(filters.query.trim().toLowerCase())
  })
  const filteredRows = state.reservations.filter(row => scopedCampaigns.some(item => item.id === row.campaignId) && (!filters.branch || row.branch === filters.branch) &&
    (!filters.from || dayFrom(row.at) >= filters.from) && (!filters.through || dayFrom(row.at) <= filters.through))
  const report = summary(filteredRows, scopedCampaigns, filters.branch ? { ...state, batches: state.batches.filter(item => item.branch === filters.branch) } : state, source)
  const operatingRows = state.reservations.filter(row => operator(actor, row.branch) && (branchOnly ? !row.cancelled &&
    (verifiedTotal(row) === row.total || !!row.claims.length) : row.campaignId === selected))
  const selectFilter = (key: 'status' | 'product' | 'variant' | 'artist' | 'branch', label: string, values: string[], display?: (id: string) => string) =>
    <SupplierSelect name={'preorder-' + key} label={label} options={[...new Set(values)]} value={filters[key]} empty={'All ' + label.toLowerCase()}
      display={display} onChange={value => setFilters({ ...filters, ...(key === 'product' ? { variant: '' } : {}), [key]: value })} />
  return <div className="shipment-workspace preorder-workspace">
    <PageHeading title={branchOnly ? 'Branch pre-order fulfillment' : 'Pre-order management'} description={branchOnly ? 'Fictional assigned-branch custody and handoff.' : 'Fictional campaigns, customer balances and procurement allocations.'}>
      {!branchOnly && <><Link className="row-action" to={shopPath}>Customer campaign preview</Link><Link className="row-action" to={branchPath}>Fulfillment workspace</Link></>}
    </PageHeading>
    {!branchOnly && <>
      <section className="panel data-panel"><PanelHead title="Campaign directory" />
        <div className="admin-form shipment-fields">
          <label>Search campaigns<input type="search" value={filters.query} onChange={event => setFilters({ ...filters, query: event.target.value })} /></label>
          {selectFilter('status', 'Statuses', ['Draft', 'Scheduled', 'Open', 'Closed', 'Cancelled'])}
          {selectFilter('product', 'Products', state.campaigns.map(row => row.productId), id => state.campaigns.find(row => row.productId === id)!.product)}
          {selectFilter('variant', 'Variants', state.campaigns.filter(row => !filters.product || row.productId === filters.product).map(row => row.variantId),
            id => state.campaigns.find(row => row.variantId === id && (!filters.product || row.productId === filters.product))!.variant)}
          {selectFilter('artist', 'Artists', state.campaigns.map(row => row.artist).filter(Boolean))}
          {selectFilter('branch', 'Branches', [...branches])}
          <label>Manila report from<input type="date" value={filters.from} onChange={event => setFilters({ ...filters, from: event.target.value })} /></label>
          <label>Manila report through<input type="date" value={filters.through} onChange={event => setFilters({ ...filters, through: event.target.value })} /></label>
        </div>
        <DataTable label="Pre-order campaigns" columns={['Campaign', 'Variant and artist', 'Status', 'Opening / closing (Manila)', 'Customer reserved / limit', 'Payment and coverage', 'Estimated arrival']}
          empty={!scopedCampaigns.length ? 'No campaigns in this scope.' : undefined}>
          {scopedCampaigns.map(item => {
            const batch = campaignSources(state, item, source).filter(row => row.live)
            const rows = state.reservations.filter(row => row.campaignId === item.id && !row.cancelled)
            const terms = versionOf(item).terms
            return <tr key={item.id}><td><button className="row-action" type="button" onClick={() => select(item.id)}>{item.reference} · {versionOf(item).name}</button></td>
              <td>{item.product} · {item.variant} · {item.artist}</td><td><Status value={scopeStatus(item, source.at)} /></td>
              <td>{dates(terms.opens)} / {dates(terms.closes)}</td><td>{String(totalOf(rows, row => row.units))} / {String(terms.cap)}</td>
              <td>{pesos(totalOf(rows, verifiedTotal))} verified · {String(totalOf(batch, row => row.batch.units))} PO units linked</td>
              <td>{batch.flatMap(row => row.movements.map(line => line.arrival.latest)).filter(Boolean).join(', ') || terms.supplierDay || 'Unrecorded'}</td></tr>
          })}
        </DataTable>
        <button className="row-action" type="button" onClick={() => select('')}>New campaign</button>
      </section>
      <section className="panel data-panel"><PanelHead title="Filtered pre-order report" />
        <DataTable label="Filtered pre-order totals" columns={['Measure', 'Value']}>
          {Object.entries({ 'Active campaigns': report.activeCampaigns, 'Cancelled campaigns': report.cancelledCampaigns, 'Reservation count': report.reservations,
            'Reserved units': report.reserved, 'Original order amounts': pesos(report.committed), 'Verified fictional payments': pesos(report.verified),
            'Outstanding active balances': pesos(report.outstanding), 'Pending payment evidence records': report.pending, 'Approved PO coverage units': report.coverage,
            'Incoming dispatched units': report.incoming, 'Physically received units': report.physical, 'Accepted units': report.accepted, 'Damaged units': report.damaged,
            'Reported missing units': report.missing, 'Posted units': report.posted, 'Customer fulfillment-reserved units': report.claimed,
            'Remaining posted source units': report.remainingPosted, 'Ready or dispatched units': report.ready, 'Completed pre-orders': report.completed,
            'Outstanding reservations': report.outstandingReservations })
            .map(([label, value]) => <tr key={label}><th scope="row">{label}</th><td>{String(value)}</td></tr>)}
        </DataTable>
      </section>
      <section className="panel data-panel"><PanelHead title={campaign ? 'Campaign · ' + campaign.reference : 'Create a pre-order campaign'} />
        {(!campaign || ['Draft', 'Scheduled', 'Open'].includes(scopeStatus(campaign, source.at))) && <CampaignForm key={campaign?.id ?? 'new'} existing={campaign} catalog={catalog} save={save} />}
        {campaign && <>
          {campaign.status !== 'Cancelled' && <ShipmentFormAction label="Record campaign status" reset success="Campaign status recorded." save={data => save({ type: 'publish',
            id: campaign.id, status: field(data, 'campaignState') as Exclude<CampaignStatus, 'Draft'>, reason: field(data, 'statusReason') })}>
            <Choice name="campaignState" label="Campaign status decision" values={['Scheduled', 'Open', 'Closed', 'Cancelled']} />
            <Notes name="statusReason" label="Status decision reason" required />
          </ShipmentFormAction>}
          <details><summary>Campaign version and decision history</summary><ul>
            {campaign.versions.map(item => <li key={item.id}>{dates(item.at)} · {item.actorName} · {item.name} · {pesos(item.terms.price)} · {item.reason}</li>)}
            {state.events.filter(item => item.campaignId === campaign.id && !item.reservationId).map(item => <li key={item.id}>{dates(item.at)} · {item.kind} · {item.actorName} · {item.reason}</li>)}
          </ul></details>
        </>}
      </section>
      {campaign && <Procurement campaign={campaign} state={state} source={source} save={save} />}
    </>}
    <section className="panel data-panel"><PanelHead title={branchOnly ? 'Assigned pre-order handoffs' : 'Campaign reservations and verification'} />
      {!operatingRows.length && <p>{branchOnly ? 'No paid pre-orders are available in this assigned branch.' : 'Select a campaign to review its reservations.'}</p>}
      {operatingRows.map(row => <details key={row.id}><summary>{row.reference} · {statusOf(row)} · {row.branch}</summary>
        {!branchOnly && <Finance row={row} at={source.at} save={save} />}
        <Fulfillment row={row} campaign={state.campaigns.find(item => item.id === row.campaignId)!} state={state} source={source} save={save} />
      </details>)}
    </section>
  </div>
}
