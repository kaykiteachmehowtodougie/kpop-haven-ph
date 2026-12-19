import { demoCsv } from '../../admin/csv.ts'
import { reportCells, reportColumns, supportPdf, supportXlsx } from '../support/report-exports.ts'
import { paymentLabel } from '../payment-preview/model.ts'
import { moneyFields, totals, type DayState, type Slice, type Totals } from './model.ts'

export const reconciliationDataset = 'Fictional electronic reconciliation preview'
const title = 'Electronic reconciliation'
const measureLabels = {
  ...moneyFields, actualNet:'Actual net external collections', recordedNet:'Recorded net external collections',
  variance:'Net cash difference', unexplained:'Unexplained net difference',
}
export function reconciliationReport(slices: readonly (Slice & { state: DayState })[]) {
  const measures = (section: string, values: Totals) => (Object.keys(measureLabels) as (keyof Totals)[]).map(key =>
    ({ section, measure:measureLabels[key] + ' (PHP centavos)', value:values[key] }))
  return {
    total:slices.length,
    rows:[
      ...measures('Filtered total',totals(slices)),
      ...slices.flatMap(row => {
        const section = [row.day,row.method === 'wallet' ? 'Wallet' : paymentLabel(row.method),row.account,row.branch].join(' / ')
        return [
          { section,measure:'Reconciliation status',value:row.state },
          { section,measure:'Outstanding discrepancy count',value:row.cases.filter(item => item.status !== 'Resolved').length },
          ...measures(section,totals([row])),
        ]
      }),
    ],
  }
}
export function reconciliationExport(report: ReturnType<typeof reconciliationReport>, format: 'csv'|'xlsx'|'pdf') {
  if (format === 'csv') return new TextEncoder().encode('\uFEFF' + demoCsv(reportColumns,reportCells(report),reconciliationDataset))
  return format === 'xlsx' ? supportXlsx(report,title,reconciliationDataset) : supportPdf(report,title,reconciliationDataset)
}
