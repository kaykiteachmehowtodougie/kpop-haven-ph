import { Link } from 'react-router'
import { PanelHead } from '../components/Workspace'
import type { PoActor, PurchaseOrder } from '../purchase-orders/model'
import type { Supplier } from '../suppliers/model'
import { procurementDay } from '../suppliers/quotation'
import { canManagePayables, payablesPath } from './model'
import { InvoiceRows } from './PayablesTables'
import { approvedOrder } from './reconciliation'
import { usePayables } from './store'
import { SupplierAccountHistory } from './SupplierAccount'

export function SupplierFinanceHistory({ supplier, actor }: { supplier: Supplier; actor?: PoActor }) {
  const state = usePayables()
  if (!canManagePayables(actor)) return null
  return <>
    <section className="panel data-panel">
      <PanelHead title="Supplier accounts payable" description="Fictional Administrator financial records.">
        <Link className="row-action" to={payablesPath + '/suppliers/' + supplier.id}>Open supplier account and statements</Link>
      </PanelHead>
    </section>
    {state.invoices.some(item => item.supplier.id === supplier.id) && <SupplierAccountHistory supplier={supplier} state={state} today={procurementDay()} />}
  </>
}

export function PurchaseOrderInvoices({ order, actor }: { order: PurchaseOrder; actor?: PoActor }) {
  const state = usePayables()
  if (!canManagePayables(actor)) return null
  return <section className="panel data-panel">
    <PanelHead title="Supplier invoices" description="Approved POs require separate invoice review before becoming financial obligations.">
      {approvedOrder(order) && <Link to={payablesPath + '/invoices/new?po=' + order.id} className="row-action">Register supplier invoice</Link>}
    </PanelHead>
    <InvoiceRows state={state} invoices={state.invoices.filter(item => item.orderId === order.id)} today={procurementDay()} label="Purchase order invoice history" />
  </section>
}
