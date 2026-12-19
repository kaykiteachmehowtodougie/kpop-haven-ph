import { textReportPdf } from '../../features/support/report-exports.ts'
import { formatQuoted } from '../purchase-orders/money.ts'
import { dayFrom } from '../shipments/model.ts'
import { formatCentavos } from '../suppliers/quote-money.ts'
import type { Statement } from './model.ts'

export const statementColumns = ['Manila date', 'Activity', 'Reference', 'Invoice', 'Original amount', 'PHP comparison', 'Balance effect'] as const
export function statementDocument(statement: Statement) {
  const rows = statement.rows.map(item => [
    dayFrom(item.at), item.kind, item.reference, item.invoice, formatQuoted(item.amount, item.currency), formatCentavos(item.php),
    item.delta === 0n ? 'Informational' : (item.delta < 0n ? '-' : '+') + formatQuoted(item.delta < 0n ? -item.delta : item.delta, item.currency),
  ])
  const balances = statement.balances.map(item => [item.currency, formatQuoted(item.opening, item.currency), formatQuoted(item.closing, item.currency)])
  const outstanding = statement.outstanding.map(item => [item.reference, formatQuoted(item.amount, item.currency)])
  return { rows, balances, outstanding }
}
export function supplierStatementPdf(statement: Statement) {
  const document = statementDocument(statement)
  return textReportPdf([
    'KpopHAVEN PH | Fictional local supplier statement',
    statement.supplier.legalName + ' | ' + statement.supplier.code,
    statement.supplier.address, [statement.supplier.contact, statement.supplier.email, statement.supplier.phone].filter(Boolean).join(' | '),
    'Manila period: ' + statement.from + ' through ' + statement.through, 'Prepared by ' + statement.actorName,
    '', 'Currency | Opening | Closing', ...document.balances.map(row => row.join(' | ')),
    '', statementColumns.join(' | '), ...document.rows.map(row => row.join(' | ')),
    '', 'Outstanding obligations', ...document.outstanding.map(row => row.join(' | ')),
  ], 'Supplier account statement', 'Local simulation')
}
