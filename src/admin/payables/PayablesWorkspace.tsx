import { Link, Route, Routes, useParams } from 'react-router'
import { PageHeading } from '../components/Workspace'
import { useAdmin } from '../context'
import { usePurchaseOrders } from '../purchase-orders/store'
import { useReceipts } from '../receiving/store'
import { useShipments } from '../shipments/store'
import { useProcurement } from '../suppliers/procurement-store'
import { procurementDay } from '../suppliers/quotation'
import { useSuppliers } from '../suppliers/supplier-store'
import InvoiceDetail from './InvoiceDetail'
import { canManagePayables, defaultPaymentMethods, payablesPath, type Payables } from './model'
import InvoiceForm, { PaymentForm, type WorkspacePayables } from './PayableForms'
import PayablesDashboard from './PayablesDashboard'
import PaymentDetail from './PaymentDetail'
import StatementDocument from './StatementDocument'
import SupplierAccount from './SupplierAccount'
import { dispatchPayables, usePayables } from './store'
import '../shipments/shipments.css'
import '../purchase-orders/purchase-orders.css'
import './payables.css'

function Missing() {
  return <PageHeading title="Supplier finance record unavailable" description="Administrator access and a valid local reference are required.">
    <Link to={payablesPath} className="row-action">Accounts payable</Link>
  </PageHeading>
}

export default function PayablesWorkspace() {
  const { preview, connected } = useAdmin()
  const orders = usePurchaseOrders()
  const receipts = useReceipts()
  const shipments = useShipments()
  const suppliers = useSuppliers()
  const { rates } = useProcurement()
  const state = usePayables()
  const actor = preview?.actor && { ...preview.actor, verified: preview.security.entryAllowed }
  if (connected || !canManagePayables(actor)) return <Missing />
  const context: WorkspacePayables = { actor, orders, receipts, shipments, suppliers, rates, methods: defaultPaymentMethods, today: procurementDay() }
  return <div className="shipment-workspace payables-workspace"><Routes>
    <Route index element={<PayablesDashboard context={context} state={state} />} />
    <Route path="invoices/new" element={<InvoiceForm context={context} state={state} />} />
    <Route path="invoices/:id" element={<Detail context={context} state={state} mode="invoice" />} />
    <Route path="invoices/:id/edit" element={<Detail context={context} state={state} mode="edit" />} />
    <Route path="payments/new" element={<PaymentForm context={context} state={state} />} />
    <Route path="payments/:id" element={<Detail context={context} state={state} mode="payment" />} />
    <Route path="suppliers/:id" element={<Detail context={context} state={state} mode="supplier" />} />
    <Route path="statements/:id" element={<Detail context={context} state={state} mode="statement" />} />
    <Route path="*" element={<Missing />} />
  </Routes></div>
}

function Detail({ context, state, mode }: { context: WorkspacePayables; state: Payables; mode: 'invoice' | 'edit' | 'payment' | 'supplier' | 'statement' }) {
  const { id } = useParams()
  const save = (action: Parameters<typeof dispatchPayables>[0]) => {
    const result = dispatchPayables(action, state.audit.length, context)
    if ('error' in result) return result.error
  }
  if (mode === 'supplier') {
    const supplier = context.suppliers.find(item => item.id === id)
    return supplier ? <SupplierAccount key={id} supplier={supplier} context={context} state={state} /> : <Missing />
  }
  if (mode === 'statement') {
    const statement = state.statements.find(item => item.id === id)
    return statement ? <StatementDocument statement={statement} /> : <Missing />
  }
  if (mode === 'payment') {
    const payment = state.payments.find(item => item.id === id)
    return payment ? <PaymentDetail key={id} payment={payment} state={state} save={save} /> : <Missing />
  }
  const invoice = state.invoices.find(item => item.id === id)
  if (!invoice) return <Missing />
  if (mode === 'edit') return invoice.status === 'Approved' ? <Missing /> : <InvoiceForm key={id} invoice={invoice} context={context} state={state} />
  return <InvoiceDetail key={id} invoice={invoice} context={context} state={state} save={save} />
}
