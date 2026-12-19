import { Link } from 'react-router'
import { DataTable } from '../components/Workspace'
import { Facts } from '../purchase-orders/PurchaseOrderDocument'
import { receivingPath, type Receipt } from './model'
import { receivingPdf, receivingReport } from './report'

export default function ReceivingDocument({ receipt }: { receipt: Receipt }) {
  const report = receivingReport(receipt)
  const tables = [
    ['Manifest receipt totals', report.headings, report.totals],
    ['Inspection results', ['Product and variant', 'Outcome', 'Quantity', 'Inspector', 'Date', 'Notes', 'Evidence'], report.inspections],
    ['Discrepancy references', ['Reference', 'Purchase order', 'Category', 'State', 'Proposal'], report.cases],
    ['Approval and posting', ['Decision', 'Quantity', 'Product and variant', 'Actor', 'Date', 'Reason', 'Movement'], report.approval],
  ] as const
  function download() {
    const url = URL.createObjectURL(new Blob([receivingPdf(receipt)], { type: 'application/pdf' }))
    const link = document.createElement('a')
    link.href = url
    link.download = receipt.reference + '-receiving-preview.pdf'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <div className="po-print-view receiving-print">
    <div className="shipment-actions po-print-controls">
      <Link className="row-action" to={receivingPath + '/' + receipt.id}>Back to goods receipt</Link>
      <button className="row-action" type="button" onClick={download}>Download receiving PDF</button>
      <button className="row-action primary-action" type="button" onClick={() => window.print()}>Print receiving report</button>
    </div>
    <article className="panel po-paper" aria-label="Printable receiving report">
      <h1>{report.title}</h1><p>KpopHAVEN PH · Fictional goods receiving and inspection report</p>
      <Facts values={report.facts} />
      {tables.map(([name, headers, rows]) => <section key={name}><h2>{name}</h2>
        <DataTable label={name} columns={[...headers]} empty={rows.length ? undefined : 'No records.'}>
          {rows.map((row, index) => <tr key={index}>{row.map((value, column) => <td key={column}>{value}</td>)}</tr>)}
        </DataTable>
      </section>)}
    </article>
  </div>
}
