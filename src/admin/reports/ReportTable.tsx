import { useEffect, useRef, useState } from 'react'
import { money } from '../../utils/money'
import { downloadReportCsv, type Cell } from '../csv'
import { DataTable, PanelHead } from '../components/Workspace'

export default function ReportTable({ title, file, columns, rows, currency = [], dataset, loadExportRows }: {
  title: string; file: string; columns: string[]; rows: Cell[][]; currency?: number[]; dataset?: string
  loadExportRows?: (signal: AbortSignal) => Promise<Cell[][]>
}) {
  const request = useRef<AbortController | null>(null)
  const [exportState, setExportState] = useState<'loading' | 'error'>()
  useEffect(() => () => request.current?.abort(), [])

  async function download() {
    if (!loadExportRows) {
      downloadReportCsv(file, columns, rows, dataset)
      return
    }
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setExportState('loading')
    try {
      const allRows = await loadExportRows(controller.signal)
      if (!controller.signal.aborted) {
        downloadReportCsv(file, columns, allRows, dataset)
        setExportState(undefined)
      }
    } catch {
      if (!controller.signal.aborted) setExportState('error')
    } finally {
      request.current = null
    }
  }

  return <section className="panel orders-panel">
    <PanelHead title={title} description={rows.length + (dataset ? ' rows' : ' sample rows')}>
      <button type="button" disabled={!rows.length || exportState === 'loading'} onClick={() => void download()}>
        {exportState === 'loading' ? 'Preparing CSV…' : 'Download CSV'}
      </button>
    </PanelHead>
    {exportState === 'error' && <p role="alert">Could not export the report. Try again.</p>}
    <DataTable label={title} columns={columns} empty={!rows.length ? 'No data for this selection.' : undefined}>
      {rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((value, index) =>
        <td key={columns[index]}>{index === 0 ? <strong>{value}</strong> : currency.includes(index) ? money(Number(value)) : value}</td>,
      )}</tr>)}
    </DataTable>
  </section>
}
