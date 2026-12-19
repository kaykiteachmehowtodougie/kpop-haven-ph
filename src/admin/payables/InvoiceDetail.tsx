import { Link } from 'react-router'
import { DataTable, PageHeading, PanelHead } from '../components/Workspace'
import { purchaseOrderPath } from '../purchase-orders/model'
import { chargeLabels, formatQuoted } from '../purchase-orders/money'
import { latestCases, receivingPath } from '../receiving/model'
import { Choice, Entry, field, formatTime, Notes, ShipmentFacts } from '../shipments/components'
import { shipmentPath } from '../shipments/model'
import { invoiceBalance, reversed, settlementLabel } from './ledger'
import { creditReasons, invoiceVersion, payablesPath, type Credit, type Invoice, type Payables } from './model'
import { PayableActionForm, type SavePayables, type WorkspacePayables } from './PayableForms'
import { AllocationHistory, CreditRows, FinancialAudit, FxSummary, invoicePath, moneyLabel } from './PayablesTables'
import { reconcileInvoice } from './reconciliation'

export default function InvoiceDetail({ invoice, state, context, save }: {
  invoice: Invoice; state: Payables; context: WorkspacePayables; save: SavePayables
}) {
  const current = invoiceVersion(invoice)
  const currency = current.total.currency
  const balance = invoiceBalance(state, invoice)
  const review = invoice.approval ? { rows: invoice.approval.rows, issues: [] } : reconcileInvoice(state, context, invoice)
  const shipmentLinks = context.shipments.filter(item => current.shipmentIds.includes(item.id))
  const receipts = context.receipts.filter(item => current.receiptIds.includes(item.id))
  const credits = state.credits.filter(item => item.invoiceId === invoice.id)
  const allocations = state.allocations.filter(item => item.invoiceId === invoice.id)
  const adjustments = state.adjustments.filter(item => item.invoiceId === invoice.id)
  const cases = context.receipts.flatMap(receipt => latestCases(receipt).filter(item =>
    item.line.orderId === invoice.orderId && item.line.versionId === invoice.poVersionId))
  const format = (amount: bigint) => formatQuoted(amount, currency)
  const base = invoicePath(invoice.id)
  return <>
    <PageHeading title={'Invoice ' + invoice.reference} description={invoice.supplier.name + ' · ' + settlementLabel(state, invoice)}>
      <Link className="row-action" to={payablesPath}>Accounts payable</Link>
      {invoice.status !== 'Approved' && <Link className="row-action" to={base + '/edit'}>Revise invoice</Link>}
      {balance.outstanding > 0n && <Link className="row-action" to={payablesPath + '/payments/new?invoice=' + invoice.id}>Record payment</Link>}
    </PageHeading>
    <section className="panel data-panel">
      <PanelHead title="Supplier invoice" description="Only approved invoices are counted in supplier obligations." />
      <ShipmentFacts values={[
        ['Supplier', invoice.supplier.name], ['Supplier invoice reference', current.supplierReference], ['Destination', invoice.destination],
        ['Invoice date', current.invoiceDay], ['Due date', current.dueDay], ['Terms', current.terms], ['Original merchandise', format(current.merchandise)],
        ['Original invoice total', moneyLabel(current.total)], ['Approved obligation', format(balance.approved)], ['Allocated verified payments', format(balance.paid)],
        ['Approved credits', format(balance.credit)], ['Outstanding original currency', format(balance.outstanding)], ['Workflow', invoice.status],
        ['Recorded by', invoice.versions[0].actorName], ['Internal notes', current.notes],
      ]} />
      <p><FxSummary money={current.total} /></p>
      <p><Link to={purchaseOrderPath + '/' + invoice.orderId}>Purchase order {invoice.orderReference}</Link> · Version {invoice.poVersionId}</p>
      {invoice.approval && <p>Approved by {invoice.approval.actorName} · {formatTime(invoice.approval.at)} · {invoice.approval.reason}</p>}
      <ul>{shipmentLinks.map(item => <li key={item.id}><Link to={shipmentPath + '/' + item.id}>Shipment {item.reference}</Link></li>)}
        {receipts.map(item => <li key={item.id}><Link to={receivingPath + '/' + item.id}>Goods receipt {item.reference}</Link></li>)}</ul>
    </section>
    <section className="panel data-panel">
      <PanelHead title="Invoice reconciliation" description={invoice.approval ? 'Frozen approval evidence.' : 'Exact PO, shipment and accepted receipt checks.'} />
      {review.issues.length > 0 && <ul role="status" className="payable-issues">{review.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
      <DataTable label="Invoice three-way reconciliation" columns={['Product / variant', 'Approved quote and FX', 'Ordered', 'Shipped', 'Received',
        'Accepted', 'Unused accepted evidence', 'Previously invoiced', 'This invoice quantity', 'Invoiced unit price']}>
        {review.rows.map(row => <tr key={row.id}><td>{row.product} · {row.variant}</td>
          <td>{row.approvedUnit}<small>{row.quote} · FX {row.quoteFx.rate} · {row.quoteFx.effectiveOn} · {row.quoteFx.source}</small></td>
          {[row.ordered, row.shipped, row.received, row.accepted, row.available, row.priorInvoiced, row.invoiced]
            .map((value, index) => <td key={index}>{String(value)}</td>)}
          <td>{current.lines.filter(item => item.lineId === row.id).map(item => format(item.price)).join(', ') || '—'}</td></tr>)}
      </DataTable>
      <DataTable label="Invoice additional charges" columns={['Charge', 'Description', 'Evidence reference', 'Original amount']}
        empty={current.charges.length ? undefined : 'No additional charges invoiced.'}>
        {current.charges.map((item, index) => <tr key={index}><td>{chargeLabels[item.category]}</td><td>{item.description}</td>
          <td>{item.reference}</td><td>{format(item.amount)}</td></tr>)}
      </DataTable>
      {shipmentLinks.some(item => item.expenses.length) && <details><summary>Linked shipment expense references</summary>
        <ul>{shipmentLinks.flatMap(item => item.expenses.map(expense => <li key={expense.id}>{item.reference} · {expense.category} ·
          {' '}{expense.type} · {expense.currency} {expense.amount} · {expense.source}</li>))}</ul>
      </details>}
      {invoice.status === 'Draft' && <PayableActionForm label="Submit invoice for review" save={save}
        read={data => ({ type: 'review', invoiceId: invoice.id, reason: field(data, 'invoiceReviewReason') })}>
        <Notes name="invoiceReviewReason" label="Invoice review reason" required />
      </PayableActionForm>}
      {invoice.status === 'Under Review' && <PayableActionForm label="Record invoice decision" save={save}
        read={data => ({ type: field(data, 'invoiceDecision') as 'approve-invoice' | 'dispute', invoiceId: invoice.id, reason: field(data, 'invoiceDecisionReason') })}>
        <Choice name="invoiceDecision" label="Invoice decision" values={['approve-invoice', 'dispute']}
          display={key => key === 'approve-invoice' ? 'Approve obligation' : 'Flag disputed invoice'} />
        <Notes name="invoiceDecisionReason" label="Invoice decision reason" required />
      </PayableActionForm>}
      <details><summary>Invoice revision history</summary><ul>{invoice.versions.map((version, index) => <li key={version.id}>
        Version {index + 1} · {version.supplierReference} · {moneyLabel(version.total)} · {version.actorName} · {formatTime(version.at)} · {version.reason}
        <small>Invoice {version.invoiceDay} · Due {version.dueDay} · FX {version.total.fx.rate} · {version.terms} {version.notes}</small>
        <ul>{version.lines.map(line => <li key={line.lineId}>{line.lineId} · {String(line.units)} × {formatQuoted(line.price, version.total.currency)}</li>)}
          {version.charges.map((charge, index) => <li key={index}>{chargeLabels[charge.category]} · {formatQuoted(charge.amount, version.total.currency)}
            {' '}· {charge.reference} · {charge.description}</li>)}</ul>
      </li>)}</ul></details>
    </section>
    <AllocationHistory state={state} ids={[invoice.id]} />
    <section className="panel data-panel">
      <PanelHead title="Supplier credit review" description="Only approved credits reduce the outstanding invoice balance." />
      <CreditRows state={state} credits={credits} label="Supplier invoice credit notes" />
      {invoice.status === 'Approved' && <details><summary>Submit supplier credit note</summary>
        <PayableActionForm label="Submit credit note for review" save={save} read={data => ({
          type: 'credit', invoiceId: invoice.id, reference: field(data, 'creditReference'), caseId: field(data, 'creditCase'),
          amount: field(data, 'creditAmount'), category: field(data, 'creditCategory') as Credit['category'],
          reason: field(data, 'creditReason'), document: field(data, 'creditEvidence'),
        })}>
          <Entry name="creditReference" label="Credit note reference" required />
          <Choice name="creditCategory" label="Credit category" values={creditReasons} />
          <Choice name="creditCase" label="Related receiving discrepancy" values={cases.map(item => item.caseId)}
            empty="No linked receiving case" display={id => cases.find(item => item.caseId === id)?.reference ?? id} />
          <Entry name="creditAmount" label={'Credit amount (' + currency + ')'} required />
          <Entry name="creditEvidence" label="Supporting credit reference" required />
          <Notes name="creditReason" label="Credit submission reason" required />
        </PayableActionForm>
      </details>}
      {credits.filter(item => item.status === 'Pending review').map(credit => <details key={credit.id}><summary>Review {credit.reference}</summary>
        <PayableActionForm label="Record credit decision" save={save} read={data => ({
          type: 'review-credit', creditId: credit.id, approve: field(data, 'creditDecision') === 'Approve', reason: field(data, 'creditDecisionReason'),
        })}>
          <Choice name="creditDecision" label="Credit decision" values={['Approve', 'Reject']} />
          <Notes name="creditDecisionReason" label="Credit decision reason" required />
        </PayableActionForm>
      </details>)}
      {[...allocations.filter(item => !reversed(state, 'allocation', item.id)).map(item => ({ id: item.id, type: 'allocation' as const, money: item.money })),
        ...credits.filter(item => item.status === 'Approved' && !reversed(state, 'credit', item.id))
          .map(item => ({ id: item.id, type: 'credit' as const, money: item.money }))].map(item => <details key={item.id}>
        <summary>Record {item.type} correction · {moneyLabel(item.money)}</summary>
        <PayableActionForm label="Record compensating adjustment" save={save} read={data => ({
          type: 'reverse', target: item.type, targetId: item.id, reason: field(data, 'adjustmentReason'), evidence: field(data, 'adjustmentEvidence'),
        })}>
          <Entry name="adjustmentEvidence" label="Adjustment evidence reference" required /><Notes name="adjustmentReason" label="Adjustment reason" required />
        </PayableActionForm>
      </details>)}
    </section>
    <FinancialAudit state={state} supplierId={invoice.supplier.id}
      subjects={[invoice.id, ...allocations.map(item => item.id), ...credits.map(item => item.id), ...adjustments.map(item => item.id)]} />
  </>
}
