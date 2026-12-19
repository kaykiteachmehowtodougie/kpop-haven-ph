import { useState } from 'react'
import { DataTable } from '../../admin/components/Workspace'
import { demoCsv } from '../../admin/csv'
import { originalDecimal } from '../../admin/payables/money'
import { usePayables } from '../../admin/payables/store'
import type { SupplierCurrency } from '../../admin/suppliers/model'
import { deliveryExceptions } from '../delivery-exceptions/preview'
import { paymentAdmin, paymentPreview } from '../payment-preview/service'
import { reservationPreview } from '../reservations/service'
import { walletPreview } from '../wallet-preview/service'
import { classifications, consolidatedLedger } from './consolidated-ledger'
import { reconciliation } from './service'

const columns = ['Date', 'Source', 'Record ID', 'Reference', 'Related reference', 'Classification', 'Activity', 'Currency', 'Amount']
const money = (amount: bigint, currency: string) => (amount < 0n ? '-' : '') + originalDecimal(amount < 0n ? -amount : amount, currency as SupplierCurrency)

export function ConsolidatedLedger() {
  const payables = usePayables()
  const [filter, setFilter] = useState('')
  const report = consolidatedLedger({ payables, electronic: reconciliation.ledgerFacts(paymentAdmin),
    reservation: reservationPreview.ledgerFacts(paymentAdmin), wallet: walletPreview.ledgerEntries(paymentAdmin),
    cod: deliveryExceptions.cashFacts(paymentAdmin), discrepancies: paymentPreview.ledgerDiscrepancies(paymentAdmin) })
  const cells = report.rows.filter(row => !filter || row.classification === filter).map(row => [
    row.at, row.source, row.id, row.reference, row.related, classifications[row.classification], row.activity,
    row.amount === null ? '' : row.currency, row.amount === null ? '' : money(row.amount, row.currency),
  ])
  function download() {
    const url = URL.createObjectURL(new Blob([demoCsv(columns, cells, 'Fictional consolidated financial ledger')], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'fictional-consolidated-financial-ledger.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <section className="panel support-card" aria-label="Consolidated financial ledger">
    <h2>Consolidated financial ledger</h2>
    <p>Fictional reconciliation preview. Amounts are shown in original currency. Wallet fixtures use independent balances.</p>
    <dl>
      <dt>Verified customer inflow</dt><dd>PHP {money(report.customerInflow, 'PHP')}</dd>
      <dt>Customer refunds and provider outflows</dt><dd>PHP {money(report.customerOutflow, 'PHP')}</dd>
      <dt>Unmatched provider receipts</dt><dd>PHP {money(report.unmatched, 'PHP')}</dd>
      <dt>Verified supplier outflows</dt><dd>{report.supplierOutflows.map(row => row.currency + ' ' + money(row.amount, row.currency)).join(' · ') || 'No verified supplier payments'}</dd>
    </dl>
    <div className="support-actions">
      <label className="support-field">Transaction classification<select value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="">All classifications</option>
        {Object.entries(classifications).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <button className="row-action" type="button" onClick={download}>Download ledger CSV</button>
    </div>
    <DataTable label="Classified financial transactions" columns={columns} empty={!cells.length ? 'No transactions in this classification.' : undefined}>
      {cells.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{cell || '—'}</td>)}</tr>)}
    </DataTable>
  </section>
}
