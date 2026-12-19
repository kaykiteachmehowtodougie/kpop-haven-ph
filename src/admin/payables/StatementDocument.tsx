import { Link } from 'react-router'
import { DataTable } from '../components/Workspace'
import { payablesPath, type Statement } from './model'
import { supplierStatementPdf, statementColumns, statementDocument } from './statement-document'

export default function StatementDocument({ statement }: { statement: Statement }) {
  const data = statementDocument(statement)
  function download() {
    const url = URL.createObjectURL(new Blob([supplierStatementPdf(statement)], { type: 'application/pdf' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'supplier-statement-' + statement.supplier.code + '-' + statement.through + '.pdf'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const tables = [
    ['Statement currency balances', ['Currency', 'Opening balance', 'Closing balance'], data.balances],
    ['Statement activity', statementColumns, data.rows],
    ['Outstanding statement obligations', ['Invoice', 'Outstanding original currency'], data.outstanding],
  ] as const
  return <div className="po-print-view payables-print">
    <div className="po-print-controls shipment-actions">
      <Link to={payablesPath + '/suppliers/' + statement.supplier.id} className="row-action">Back to supplier account</Link>
      <button className="row-action" type="button" onClick={download}>Download supplier statement PDF</button>
      <button className="row-action primary-action" type="button" onClick={() => window.print()}>Print supplier statement</button>
    </div>
    <article className="panel po-paper" aria-label="Printable supplier statement">
      <h1>Supplier account statement</h1>
      <p>KpopHAVEN PH · Fictional local statement</p>
      <p>{statement.supplier.legalName} · {statement.supplier.code}</p>
      {statement.supplier.address && <p>{statement.supplier.address}</p>}
      <p>{[statement.supplier.contact, statement.supplier.email, statement.supplier.phone].filter(Boolean).join(' · ')}</p>
      <p>Manila period · {statement.from} through {statement.through} · Prepared by {statement.actorName}</p>
      {tables.map(([label, headings, rows]) => <section key={label}>
        <h2>{label}</h2>
        <DataTable label={label} columns={[...headings]} empty={rows.length ? undefined : 'No activity for this period.'}>
          {rows.map((row, index) => <tr key={index}>{row.map((value, column) => <td key={column}>{value}</td>)}</tr>)}
        </DataTable>
      </section>)}
    </article>
  </div>
}
