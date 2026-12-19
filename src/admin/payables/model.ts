import { canUsePurchaseOrders, type PoActor, type PurchaseOrder } from '../purchase-orders/model.ts'
import type { ChargeCategory } from './money.ts'
import type { ChangeIdentity } from '../shipments/model.ts'
import type { SupplierCurrency } from '../suppliers/model.ts'
import type { Rate } from '../suppliers/quotation.ts'
import type { ReviewRow } from './reconciliation.ts'

export const payablesPath = '/admin/supplier-payments'
export const invoiceStates = ['Draft', 'Under Review', 'Disputed', 'Approved'] as const
export type InvoiceStatus = typeof invoiceStates[number]
export const creditReasons = ['Damaged merchandise', 'Missing quantities', 'Incorrect merchandise', 'Supplier price adjustment',
  'Shipping discrepancy', 'Duplicate invoice line'] as const
export const defaultPaymentMethods = ['Bank transfer', 'International bank transfer', 'Other approved payment arrangement'] as readonly string[]
export const canManagePayables = (actor?: PoActor): actor is PoActor => canUsePurchaseOrders(actor) && actor.role === 'admin'
export type MoneySnapshot = Readonly<{ currency: SupplierCurrency; amount: bigint; fx: Readonly<Rate>; php: bigint; rounding: 'half-up' }>
export type InvoiceLine = Readonly<{ lineId: string; units: bigint; price: bigint }>
export type DocumentedCharge = Readonly<{ category: ChargeCategory; amount: bigint; reference: string; description: string }>
export type InvoiceVersion = ChangeIdentity & Readonly<{
  supplierReference: string; invoiceDay: string; dueDay: string; terms: string; notes: string; reason: string
  shipmentIds: readonly string[]; receiptIds: readonly string[]; lines: readonly InvoiceLine[]; charges: readonly DocumentedCharge[]
  merchandise: bigint; total: MoneySnapshot
}>
export type EvidenceUse = Readonly<{ receiptId: string; manifestId: string; lineId: string; units: bigint }>
export type Invoice = Readonly<{
  id: string; reference: string; supplier: PurchaseOrder['supplier']; orderId: string; orderReference: string
  destination: PurchaseOrder['destination']; poVersionId: string; status: InvoiceStatus
  versions: readonly InvoiceVersion[]; approval?: ChangeIdentity & { reason: string; evidence: readonly EvidenceUse[]; rows: readonly ReviewRow[] }
}>
export type Payment = ChangeIdentity & Readonly<{
  reference: string; supplierId: string; invoiceId: string; date: string; money: MoneySnapshot; method: string
  transaction: string; notes: string; status: 'Pending verification' | 'Verified' | 'Rejected'
  decision?: ChangeIdentity & { reason: string }
}>
export type Allocation = ChangeIdentity & Readonly<{ paymentId: string; invoiceId: string; money: MoneySnapshot; reason: string }>
export type Credit = ChangeIdentity & Readonly<{
  reference: string; invoiceId: string; category: typeof creditReasons[number]; reason: string; document: string; caseId: string
  money: MoneySnapshot; status: 'Pending review' | 'Approved' | 'Rejected'; decision?: ChangeIdentity & { reason: string }
}>
export type Adjustment = ChangeIdentity & Readonly<{ target: 'allocation' | 'credit'; targetId: string; invoiceId: string; reason: string; evidence: string }>
export type Audit = ChangeIdentity & Readonly<{ action: string; subject: string; supplierId: string; detail: string }>
export type StatementRow = Readonly<{ id: string; at: string; kind: string; reference: string; invoice: string
  currency: SupplierCurrency; amount: bigint; delta: bigint; php: bigint }>
export type Statement = ChangeIdentity & Readonly<{ supplier: PurchaseOrder['supplier']; from: string; through: string
  rows: readonly StatementRow[]; balances: readonly { currency: SupplierCurrency; opening: bigint; closing: bigint }[]
  outstanding: readonly { reference: string; currency: SupplierCurrency; amount: bigint }[] }>
export type Payables = Readonly<{
  invoices: readonly Invoice[]; payments: readonly Payment[]; allocations: readonly Allocation[]; credits: readonly Credit[]
  adjustments: readonly Adjustment[]; statements: readonly Statement[]; audit: readonly Audit[]
}>
export const emptyPayables: Payables = { invoices: [], payments: [], allocations: [], credits: [], adjustments: [], statements: [], audit: [] }
export const invoiceVersion = (invoice: Invoice) => invoice.versions.at(-1)!
