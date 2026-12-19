import { useEffect, useRef, useState } from 'react'
import { money } from '../../utils/money'
import { downloadReportCsv, type Cell } from '../csv'
import { DataTable, PanelHead } from '../components/Workspace'

export default function ReportTable({ title, file, columns, rows, currency = [], dataset, loadExportRows, pageOnly = false }: {
  title: string; file: string; columns: string[]; rows: Cell[][]; currency?: number[]; dataset?: string
  loadExportRows?: (signal: AbortSignal) => Promise<Cell[][]>
  pageOnly?: boolean
}) {
  const request = useRef<AbortController | null>(null)
  const [exportState, setExportState] = useState<'loading' | 'cancelling' | 'cancelled' | 'error'>()
  const exporting = exportState === 'loading' || exportState === 'cancelling'
  const scope = loadExportRows ? 'CSV covers all rows matching the filters.' : pageOnly ? 'CSV covers this page only.' : ''
  useEffect(() => () => request.current?.abort(), [])

  async function download() {
    if (!loadExportRows) {
      setExportState(undefined)
      try { downloadReportCsv(file, columns, rows, dataset) }
      catch { setExportState('error') }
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
      if (controller.signal.aborted) setExportState((state) => state === 'cancelling' ? 'cancelled' : state)
    }
  }

  return <section className="panel orders-panel">
    <PanelHead title={title} description={[rows.length + (dataset ? ' rows' : ' sample rows'), scope].filter(Boolean).join(' · ')}>
      <div className="table-actions">
        <button type="button" disabled={!rows.length || exporting} onClick={() => void download()}>
          {exporting ? 'Preparing CSV…' : 'Download CSV'}
        </button>
        {exporting && <button type="button" disabled={exportState === 'cancelling'} onClick={() => {
          setExportState('cancelling')
          request.current?.abort()
        }}>Cancel export</button>}
      </div>
    </PanelHead>
    {exporting && <p role="status">{exportState === 'cancelling' ? 'Cancelling export…' : 'Preparing the filtered export…'}</p>}
    {exportState === 'cancelled' && <p role="status">CSV export cancelled.</p>}
    {exportState === 'error' && <p role="alert">Could not export the report. Try again.</p>}
    <DataTable label={title} columns={columns} empty={!rows.length ? 'No data for this selection.' : undefined}>
      {rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((value, index) =>
        <td key={columns[index]}>{index === 0 ? <strong>{value}</strong> : currency.includes(index) ? money(Number(value)) : value}</td>,
      )}</tr>)}
    </DataTable>
  </section>
}
