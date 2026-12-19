import { Link } from 'react-router'
import { poAmountFacts, poDocumentFacts, poDocumentLabel, poLineFacts, purchaseOrderPdf } from './document'
import { purchaseOrderPath, type PoVersion, type PurchaseOrder } from './model'

export function Facts({ values }: { values: string[][] }) {
  return <dl className="po-facts">{values.map(([label, value]) => <div key={label}>
    <dt>{label}</dt><dd>{value}</dd>
  </div>)}</dl>
}

export function LineDetails({ version }: { version: PoVersion }) {
  return <div className="po-document-lines">{version.lines.map((line, index) => <section key={line.id}>
    <h3>Line {index + 1}</h3>
    <Facts values={poLineFacts(version, index)} />
  </section>)}</div>
}

export default function PurchaseOrderDocument({ order, version }: { order: PurchaseOrder; version: PoVersion }) {
  function download() {
    const bytes = purchaseOrderPdf(order, version)
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
    const link = document.createElement('a')
    link.href = url
    link.download = order.reference + '-v' + version.number + '-preview.pdf'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <div className="po-print-view">
    <div className="po-actions po-print-controls">
      <Link className="row-action" to={purchaseOrderPath + '/' + order.id}>Back to purchase order</Link>
      <button type="button" className="row-action" onClick={download}>Download PDF preview</button>
      <button type="button" className="row-action primary-action" onClick={() => window.print()}>Print or save as PDF</button>
    </div>
    <article className="panel po-paper" aria-label="Printable purchase order">
      <div className="po-document-heading">
        <p>KpopHAVEN PH · Philippines</p>
        <h1>Purchase order {order.reference}</h1>
        <p><strong>{poDocumentLabel}</strong> · Simulation only. No purchase commitment.</p>
      </div>
      <Facts values={poDocumentFacts(order, version)} />
      <h2>Quoted lines</h2>
      <LineDetails version={version} />
      <h2>Quoted totals</h2>
      <Facts values={poAmountFacts(version)} />
    </article>
  </div>
}
