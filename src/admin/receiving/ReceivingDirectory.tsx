import { useState } from 'react'
import { Link } from 'react-router'
import { DataTable, PageHeading, PanelHead } from '../components/Workspace'
import { branches } from '../model'
import { SupplierSelect } from '../suppliers/forms'
import { dayFrom, postDispatch, shipmentPath, type Allocation, type Shipment } from '../shipments/model'
import type { WorkspaceReceiving } from './ReceivingForm'
import { PostedInventory, QuarantineRegister } from './ReceivingRegisters'
import { currentCounts, latestCases, lineClassification, receiptStatus, receivingBalance, receivingPath, shipmentReceivingStatus, type Receipt } from './model'

const filterDefaults = { supplier: '', order: '', shipment: '', branch: '', product: '', variant: '', status: '', inspection: '', from: '', to: '', view: '' }
const views = ['Incoming', 'Ready for receiving', 'Partial receiving', 'Complete receiving', 'Pending inspection', 'Posting approvals',
  'Open discrepancies', 'Damaged merchandise', 'Missing quantities', 'Incorrect merchandise']
type ReportRow = { supplier: string; branch: string; product: string; received: bigint; accepted: bigint; rejected: bigint; damaged: bigint;
  pending: bigint; posted: bigint }

function receivingRows(receipts: readonly Receipt[], matches: (line: Allocation) => boolean): ReportRow[] {
  return receipts.filter(item => !item.cancelled).flatMap(receipt => currentCounts(receipt).filter(item => matches(item.allocation)).map(count => {
    const totals = lineClassification(receipt, count)
    return { supplier: receipt.supplierName, branch: receipt.branch, product: count.allocation.product + ' · ' + count.allocation.variant,
      received: count.physical, accepted: totals.accepted, rejected: totals.rejected, damaged: totals.damaged, pending: totals.awaiting, posted: totals.posted }
  }))
}

const metrics = ['received', 'accepted', 'rejected', 'damaged', 'pending', 'posted'] as const
const headers = ['Received', 'Accepted', 'Rejected', 'Damaged', 'Awaiting inspection', 'Posted']
const sum = (rows: ReportRow[], key: typeof metrics[number]) => rows.reduce((total, row) => total + row[key], 0n)

function Reports({ rows, shipments, receipts, allReceipts, missing }: {
  rows: ReportRow[]; shipments: Shipment[]; receipts: readonly Receipt[]; allReceipts: readonly Receipt[]; missing: bigint
}) {
  const statusCount = (status: string) => shipments.filter(item => shipmentReceivingStatus(item, allReceipts) === status).length
  const descriptors = ['supplier', 'branch', 'product'] as const
  const labels = { supplier: 'Supplier', branch: 'Branch', product: 'Product and variant' }
  return <section className="panel data-panel">
    <PanelHead title="Procurement receiving reports" description="Inspection acceptance and posted fictional inventory are shown separately." />
    <dl className="shipment-facts">
      {headers.map((label, index) => <div key={label}><dt>{label}</dt><dd>{String(sum(rows, metrics[index]))}</dd></div>)}
      <div><dt>Outstanding missing units</dt><dd>{String(missing)}</dd></div>
      <div><dt>Partial shipments</dt><dd>{statusCount('Partial receiving')}</dd></div>
      <div><dt>Completely counted shipments</dt><dd>{statusCount('Complete receiving')}</dd></div>
      <div><dt>Open supplier discrepancies</dt><dd>{receipts.filter(item => !item.cancelled)
        .flatMap(latestCases).filter(item => item.status !== 'Resolved').length}</dd></div>
    </dl>
    {descriptors.map(key => {
      const groups = [...new Set(rows.map(row => row[key]))].sort()
      return <details key={key}><summary>Receiving by {labels[key].toLowerCase()}</summary>
        <DataTable label={'Receiving by ' + labels[key].toLowerCase()} columns={[labels[key], ...headers]} empty={groups.length ? undefined : 'No activity.'}>
          {groups.map(label => <tr key={label}><td>{label}</td>
            {metrics.map(metric => <td key={metric}>{String(sum(rows.filter(row => row[key] === label), metric))}</td>)}</tr>)}
        </DataTable>
      </details>
    })}
  </section>
}

export default function ReceivingDirectory({ context, receipts }: { context: WorkspaceReceiving; receipts: readonly Receipt[] }) {
  const [filters, setFilters] = useState(filterDefaults)
  const set = (key: keyof typeof filters, value: string) => setFilters(current => ({ ...current, [key]: value }))
  const shipments = context.shipments.filter(item => postDispatch(item) && !item.cancelled)
  const suppliers = new Map(shipments.map(item => [item.supplierId, item.supplierName]))
  const manifest = shipments.flatMap(item => item.manifest)
  const po = new Map(manifest.map(line => [line.orderId, line.orderReference]))
  const products = new Map(manifest.map(line => [line.productId, line.product]))
  const variants = new Map(manifest.filter(line => !filters.product || line.productId === filters.product)
    .map(line => [JSON.stringify([line.productId, line.variantId]), line.variant]))
  const refs = new Map(shipments.map(item => [item.id, item.reference]))
  const matches = (line: Allocation) => (!filters.order || line.orderId === filters.order) &&
    (!filters.product || line.productId === filters.product) && (!filters.variant || JSON.stringify([line.productId, line.variantId]) === filters.variant)
  const filtered = shipments.filter(item => (!filters.supplier || item.supplierId === filters.supplier) &&
    (!filters.branch || item.branch === filters.branch) && (!filters.shipment || item.id === filters.shipment) &&
    item.manifest.some(matches))
  const dateMatches = (day: string) => (!filters.from || day >= filters.from) && (!filters.to || day <= filters.to)
  const aligned = receipts.filter(item => filtered.some(shipment => shipment.id === item.shipmentId) && dateMatches(dayFrom(item.receivedAt)) &&
    (currentCounts(item).some(line => matches(line.allocation)) || latestCases(item).some(entry => matches(entry.line))))
  const list = filtered.flatMap(shipment => {
    const lines = shipment.manifest.filter(matches)
    const status = shipmentReceivingStatus(shipment, receipts)
    const linked = aligned.filter(receipt => receipt.shipmentId === shipment.id)
    const rows = receivingRows(linked, matches)
    const active = linked.filter(item => !item.cancelled)
    const statuses = active.map(receiptStatus)
    const anyCase = active.flatMap(latestCases).some(item => matches(item.line) && item.status !== 'Resolved')
    const missing = lines.reduce((total, line) => total + receivingBalance(receipts, shipment.id, line).missing, 0n)
    const incorrect = active.some(item => currentCounts(item).some(line => matches(line.allocation) && lineClassification(item, line).incorrect > 0n))
    const category = filters.view
    const queue = !category || category === status || category === 'Pending inspection' && sum(rows, 'pending') > 0n ||
      category === 'Posting approvals' && active.some(item => item.postings.some(request => {
        const line = currentCounts(item).find(count => count.allocation.id === request.lineId)
        return line && matches(line.allocation) && ['Submitted', 'Approved'].includes(request.events.at(-1)!.status)
      })) || category === 'Open discrepancies' && anyCase || category === 'Damaged merchandise' && sum(rows, 'damaged') > 0n ||
      category === 'Missing quantities' && missing > 0n || category === 'Incorrect merchandise' && incorrect
    if (!queue || filters.status && filters.status !== status && !statuses.some(value => value === filters.status) ||
      filters.inspection === 'Awaiting inspection' && sum(rows, 'pending') === 0n ||
      filters.inspection === 'Inspection recorded' && !active.some(item => item.inspections.length) ||
      filters.inspection === 'No inspection recorded' && active.some(item => item.inspections.length) ||
      (filters.from || filters.to) && !linked.length && !dateMatches(shipment.registeredOn)) return []
    const expected = lines.reduce((quantity, line) => quantity + line.units, 0n)
    const remaining = lines.reduce((quantity, line) => quantity + receivingBalance(receipts, shipment.id, line).remaining, 0n)
    return [{ shipment, status, linked, rows, expected, remaining, missing }]
  })
  const selectedReceipts = aligned.filter(receipt => list.some(item => item.shipment.id === receipt.shipmentId) &&
    (!filters.status || list.find(item => item.shipment.id === receipt.shipmentId)?.status === filters.status || receiptStatus(receipt) === filters.status))
  const pick = (name: keyof typeof filters, label: string, values: Map<string, string>) =>
    <SupplierSelect name={name} label={label} options={[...values.keys()]} display={id => values.get(id) ?? id}
      empty={'All ' + label.toLowerCase() + ' options'} value={filters[name]} onChange={value => set(name, value)} />
  return <>
    <PageHeading title="Goods receiving" description="Fictional procurement receipts, quality inspection and branch inventory posting.">
      <Link to="new" className="row-action primary-action">Register goods receipt</Link>
    </PageHeading>
    <section className="panel data-panel">
      <PanelHead title="Shipment receiving dashboard" />
      <div className="admin-form shipment-fields">
        <SupplierSelect name="view" label="Receiving queue" options={views} empty="All receiving queues" value={filters.view} onChange={value => set('view', value)} />
        {pick('supplier', 'Supplier', suppliers)}{pick('order', 'Purchase order', po)}{pick('shipment', 'Shipment reference', refs)}
        <SupplierSelect name="branch" label="Destination branch" options={branches.filter(branch => context.actor.role === 'admin' || branch === context.actor.branch)}
          empty="All authorized branches" value={filters.branch} onChange={value => set('branch', value)} />
        <SupplierSelect name="product" label="Product" options={[...products.keys()]} display={id => products.get(id) ?? id}
          empty="All products" value={filters.product} onChange={value => setFilters(current => ({ ...current, product: value, variant: '' }))} />
        {pick('variant', 'Variant', variants)}
        <SupplierSelect name="status" label="Receiving status" options={[...views.slice(0, 5), 'Pending inventory posting', 'Completed receiving record']}
          empty="All receiving statuses" value={filters.status} onChange={value => set('status', value)} />
        <SupplierSelect name="inspection" label="Inspection status" options={['Awaiting inspection', 'Inspection recorded', 'No inspection recorded']}
          empty="All inspection statuses" value={filters.inspection} onChange={value => set('inspection', value)} />
        <label>Date from<input type="date" value={filters.from} onChange={event => set('from', event.target.value)} /></label>
        <label>Date through<input type="date" value={filters.to} onChange={event => set('to', event.target.value)} /></label>
      </div>
      <button className="row-action" type="button" onClick={() => setFilters(filterDefaults)}>Clear filters</button>
      <DataTable label="Goods receiving dashboard" columns={['Shipment / supplier', 'Branch', 'Receiving status', 'Expected', 'Dispatched', 'Received in view',
        'Accepted', 'Rejected', 'Damaged', 'Missing outstanding', 'Remaining shipment units']} empty={list.length ? undefined : 'No shipments match.'}>
        {list.map(({ shipment, status, expected, rows, remaining, missing }) => <tr key={shipment.id}><td>
          <Link to={shipmentPath + '/' + shipment.id}>{shipment.reference}</Link><small>{shipment.supplierName}</small></td>
          <td>{shipment.branch}</td><td>{status}</td>
          {[expected, expected, sum(rows, 'received'), sum(rows, 'accepted'), sum(rows, 'rejected'), sum(rows, 'damaged'), missing, remaining]
            .map((value, index) => <td key={index}>{String(value)}</td>)}</tr>)}
      </DataTable>
    </section>
    <section className="panel data-panel"><PanelHead title="Receiving records" />
      <DataTable label="Goods receiving records" columns={['Receipt', 'Shipment', 'Supplier', 'Branch', 'Manila date', 'Status']}
        empty={selectedReceipts.length ? undefined : 'No receiving records match.'}>
        {[...selectedReceipts].reverse().map(item => <tr key={item.id}><td><Link to={receivingPath + '/' + item.id}>{item.reference}</Link></td>
          <td>{item.shipmentReference}</td><td>{item.supplierName}</td><td>{item.branch}</td><td>{dayFrom(item.receivedAt)}</td><td>{receiptStatus(item)}</td></tr>)}
      </DataTable>
    </section>
    <QuarantineRegister receipts={selectedReceipts} />
    {context.actor.role === 'admin' && <>
      <Reports rows={receivingRows(selectedReceipts, matches)} receipts={selectedReceipts} allReceipts={receipts} shipments={list.map(item => item.shipment)}
        missing={list.reduce((total, item) => total + item.missing, 0n)} />
      <PostedInventory receipts={receipts} />
    </>}
  </>
}
