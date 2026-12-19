import { money } from '../../utils/money'
import type { FinancialAmounts, ReportEnvironment } from './report-api'

export function reportDataset(environment: ReportEnvironment) {
  return environment === 'development' ? 'Development data' : 'Production data'
}

export function ReportEnvironmentNotice({ environment }: { environment: ReportEnvironment | 'staging' }) {
  if (environment === 'production') return null
  return <p className="notice report-environment">
    {environment === 'development' ? 'Development data' : 'Staging data'} · Isolated project with fictional transactions.
  </p>
}

export default function FinancialSummary({ totals, customer = false }: { totals: FinancialAmounts; customer?: boolean }) {
  return <div className="report-financial-summary" aria-label="Collections summary">
    <dl>
      <div><dt>Verified collections</dt><dd>{money(totals.collections / 100)}</dd></div>
      <div><dt>Late receipts</dt><dd>{money(totals.late_receipts / 100)}</dd></div>
      <div><dt>Completed refunds</dt><dd>{money(totals.refunds / 100)}</dd></div>
      <div><dt>Net collections</dt><dd>{money(totals.net_collections / 100)}</dd></div>
      {!customer && <>
        <div><dt>Gross merchandise</dt><dd>{money(totals.gross_merchandise / 100)}</dd></div>
        <div><dt>Merchandise discounts</dt><dd>{money(totals.discounts / 100)}</dd></div>
        <div><dt>Shipping on settled orders</dt><dd>{money(totals.shipping / 100)}</dd></div>
      </>}
    </dl>
  </div>
}
