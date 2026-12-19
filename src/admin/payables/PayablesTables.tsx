import { Link } from 'react-router'
import { DataTable, PanelHead } from '../components/Workspace'
import { formatQuoted } from '../purchase-orders/money'
import { formatTime } from '../shipments/components'
import { formatCentavos } from '../suppliers/quote-money'
import { invoiceBalance, reversed, settlementLabel, unallocated } from './ledger'
import { invoiceVersion, payablesPath, type Credit, type Invoice, type MoneySnapshot, type Payables, type Payment } from './model'

export const invoicePath = (id: string) => payablesPath + '/invoices/' + id
export const paymentPath = (id: string) => payablesPath + '/payments/' + id
export const moneyLabel = (money: MoneySnapshot) => formatQuoted(money.amount, money.currency)

export function FxSummary({ money }: { money: MoneySnapshot }) {
  return <>{formatCentavos(money.php)}<small>FX {money.fx.rate} · {money.fx.source} · {money.fx.effectiveOn}</small>
    <small>Recorded {formatTime(money.fx.recordedAt)} · {money.fx.id} · {money.fx.evidence} · provisional {money.rounding}</small></>
}

export function InvoiceRows({ state, invoices, today, label }: { state: Payables; invoices: readonly Invoice[]; today: string; label: string }) {
  return <DataTable label={label} columns={['Invoice and supplier', 'PO / branch', 'Invoice / due date', 'Original amount', 'Approved balance', 'Status']}
    empty={invoices.length ? undefined : 'No supplier invoices match.'}>
    {invoices.map(invoice => {
      const version = invoiceVersion(invoice)
      const due = invoiceBalance(state, invoice).outstanding
      return <tr key={invoice.id}><td><Link to={invoicePath(invoice.id)}>{invoice.reference}</Link>
        <small>{version.supplierReference} · {invoice.supplier.name}</small></td><td>{invoice.orderReference}<small>{invoice.destination}</small></td>
        <td>{version.invoiceDay}<small>{version.dueDay}</small></td><td>{moneyLabel(version.total)}</td>
        <td>{invoice.status === 'Approved' ? formatQuoted(due, version.total.currency) : 'Pending approval'}</td>
        <td>{settlementLabel(state, invoice)}{due > 0n && version.dueDay < today && <small className="shipment-overdue">Overdue</small>}</td></tr>
    })}
  </DataTable>
}

export function PaymentRows({ state, payments, label }: { state: Payables; payments: readonly Payment[]; label: string }) {
  return <DataTable label={label} columns={['Payment', 'Supplier and initial invoice', 'Payment date', 'Original amount', 'PHP comparison and FX', 'Verification', 'Unallocated verified']}
    empty={payments.length ? undefined : 'No fictional payments match.'}>
    {payments.map(payment => {
      const invoice = state.invoices.find(item => item.id === payment.invoiceId)
      return <tr key={payment.id}><td><Link to={paymentPath(payment.id)}>{payment.reference}</Link><small>{payment.method} · {payment.transaction}</small></td>
        <td>{invoice?.supplier.name}<small>{invoice?.reference}</small></td><td>{payment.date}<small>{payment.actorName}</small></td>
        <td>{moneyLabel(payment.money)}</td><td><FxSummary money={payment.money} /></td><td>{payment.status}</td>
        <td>{payment.status === 'Verified' ? formatQuoted(unallocated(state, payment), payment.money.currency) : '—'}</td></tr>
    })}
  </DataTable>
}

export function CreditRows({ state, credits, label }: { state: Payables; credits: readonly Credit[]; label: string }) {
  return <DataTable label={label} columns={['Credit and invoice', 'Reason and evidence', 'Original amount', 'Review', 'Decision reason']}
    empty={credits.length ? undefined : 'No credit notes recorded.'}>
    {credits.map(credit => <tr key={credit.id}><td>{credit.reference}<small>
      <Link to={invoicePath(credit.invoiceId)}>{state.invoices.find(invoice => invoice.id === credit.invoiceId)?.reference}</Link></small></td>
      <td>{credit.category}<small>{credit.reason} · {credit.document}</small>{credit.caseId && <small>Receiving case ID {credit.caseId}</small>}</td>
      <td>{moneyLabel(credit.money)}</td><td>{credit.status}{reversed(state, 'credit', credit.id) && <small>Reversed by adjustment</small>}
        {credit.decision && <small>{credit.decision.actorName} · {formatTime(credit.decision.at)}</small>}</td><td>{credit.decision?.reason || '—'}</td></tr>)}
  </DataTable>
}

export function AllocationHistory({ state, ids, heading = 'Payment allocation history' }: {
  state: Payables; ids: readonly string[]; heading?: string
}) {
  const rows = state.allocations.filter(item => ids.includes(item.invoiceId))
  return <section className="panel data-panel">
    <PanelHead title={heading} />
    <DataTable label={heading} columns={['Payment', 'Invoice', 'Amount and FX', 'Manila time / actor', 'Reason', 'Status']}
      empty={rows.length ? undefined : 'No allocations recorded.'}>
      {rows.map(item => <tr key={item.id}><td><Link to={paymentPath(item.paymentId)}>{state.payments.find(payment => payment.id === item.paymentId)?.reference}</Link></td>
        <td><Link to={invoicePath(item.invoiceId)}>{state.invoices.find(invoice => invoice.id === item.invoiceId)?.reference}</Link></td>
        <td>{moneyLabel(item.money)}<small><FxSummary money={item.money} /></small></td><td>{formatTime(item.at)}<small>{item.actorName}</small></td>
        <td>{item.reason}</td><td>{reversed(state, 'allocation', item.id) ? 'Reversed by adjustment' : 'Allocated'}</td></tr>)}
    </DataTable>
  </section>
}

export function FinancialAudit({ state, supplierId, subjects }: { state: Payables; supplierId: string; subjects?: readonly string[] }) {
  const rows = state.audit.filter(item => item.supplierId === supplierId && (!subjects || subjects.includes(item.subject)))
  return <section className="panel data-panel">
    <PanelHead title="Supplier financial audit preview" />
    <DataTable label="Supplier financial audit" columns={['Event ID', 'Manila time', 'Actor', 'Action', 'Detail']}
      empty={rows.length ? undefined : 'No supplier finance audit events.'}>
      {[...rows].reverse().map(item => <tr key={item.id}><td>{item.id}</td><td>{formatTime(item.at)}</td><td>{item.actorName}</td>
        <td>{item.action}</td><td>{item.detail}</td></tr>)}
    </DataTable>
  </section>
}
