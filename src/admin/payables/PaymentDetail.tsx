import { Link } from 'react-router'
import { DataTable, PageHeading, PanelHead } from '../components/Workspace'
import { formatQuoted } from '../purchase-orders/money'
import { Choice, Entry, field, formatTime, Notes, ShipmentFacts } from '../shipments/components'
import { activeAllocations, invoiceBalance, reversed, unallocated } from './ledger'
import { invoiceVersion, payablesPath, type Payables, type Payment } from './model'
import { PayableActionForm, type SavePayables } from './PayableForms'
import { FinancialAudit, FxSummary, invoicePath, moneyLabel } from './PayablesTables'

export default function PaymentDetail({ payment, state, save }: { payment: Payment; state: Payables; save: SavePayables }) {
  const currency = payment.money.currency
  const supplier = state.invoices.find(item => item.id === payment.invoiceId)?.supplier
  const existing = state.allocations.filter(item => item.paymentId === payment.id)
  const targets = state.invoices.filter(item => item.supplier.id === payment.supplierId && invoiceVersion(item).total.currency === currency &&
    invoiceBalance(state, item).outstanding > 0n && !activeAllocations(state).some(row => row.paymentId === payment.id && row.invoiceId === item.id))
  return <>
    <PageHeading title={'Payment ' + payment.reference} description={payment.status + ' · Fictional supplier payment record'}>
      <Link to={payablesPath} className="row-action">Accounts payable</Link>
    </PageHeading>
    <section className="panel data-panel">
      <PanelHead title="Payment verification" />
      <ShipmentFacts values={[
        ['Supplier', supplier?.name ?? payment.supplierId], ['Date', payment.date], ['Transaction reference', payment.transaction],
        ['Fictional payment method', payment.method], ['Original amount', moneyLabel(payment.money)], ['Recorded by', payment.actorName],
        ['Unallocated verified payment', payment.status === 'Verified' ? formatQuoted(unallocated(state, payment), currency) : 'Awaiting verification'],
        ['Notes', payment.notes],
      ]} />
      <p><FxSummary money={payment.money} /></p><Link to={invoicePath(payment.invoiceId)}>Originally referenced invoice</Link>
      {payment.decision && <p>{payment.decision.actorName} · {formatTime(payment.decision.at)} · {payment.decision.reason}</p>}
      {payment.status === 'Pending verification' && <PayableActionForm label="Record payment verification" save={save}
        read={data => ({ type: 'verify-payment', paymentId: payment.id, approve: field(data, 'paymentDecision') === 'Verify',
          reason: field(data, 'paymentDecisionReason') })}>
        <Choice name="paymentDecision" label="Verification decision" values={['Verify', 'Reject']} />
        <Notes name="paymentDecisionReason" label="Payment verification reason" required />
      </PayableActionForm>}
    </section>
    <section className="panel data-panel">
      <PanelHead title="Explicit payment allocations" description="Select each invoice to apply a verified amount in the same original currency." />
      <DataTable label="Payment allocations" columns={['Invoice', 'Allocated original', 'PHP comparison and FX', 'Actor and Manila time', 'Reason', 'Status']}
        empty={existing.length ? undefined : 'No allocations recorded.'}>
        {existing.map(item => {
          const invoice = state.invoices.find(row => row.id === item.invoiceId)!
          return <tr key={item.id}><td><Link to={invoicePath(invoice.id)}>{invoice.reference}</Link></td>
            <td>{moneyLabel(item.money)}</td><td><FxSummary money={item.money} /></td>
            <td>{item.actorName}<small>{formatTime(item.at)}</small></td><td>{item.reason}</td>
            <td>{reversed(state, 'allocation', item.id) ? 'Reversed' : 'Allocated'}</td></tr>
        })}
      </DataTable>
      {payment.status === 'Verified' && unallocated(state, payment) > 0n && targets.length > 0 &&
        <PayableActionForm label="Allocate verified payment" save={save} read={data => ({
          type: 'allocate', paymentId: payment.id, invoiceId: field(data, 'allocationInvoice'), amount: field(data, 'allocationAmount'),
          reason: field(data, 'allocationReason'),
        })}>
          <Choice name="allocationInvoice" label="Approved invoice to allocate" values={targets.map(item => item.id)}
            empty="Choose invoice explicitly" display={id => {
              const item = targets.find(invoice => invoice.id === id)!
              return item.reference + ' · ' + formatQuoted(invoiceBalance(state, item).outstanding, currency)
            }} />
          <Entry name="allocationAmount" label={'Allocation amount (' + currency + ')'} required />
          <Notes name="allocationReason" label="Payment allocation reason" required />
        </PayableActionForm>}
    </section>
    <FinancialAudit state={state} supplierId={payment.supplierId}
      subjects={[payment.id, ...existing.map(item => item.id), ...state.adjustments.filter(item => existing.some(row => row.id === item.targetId)).map(item => item.id)]} />
  </>
}
