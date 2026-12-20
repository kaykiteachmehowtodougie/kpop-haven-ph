
export type Cell = number | string

function escapeCell(value: Cell) {
  const text = String(value).replaceAll('\u0000', '\uFFFD')
  const unsafe = typeof value === 'string' && (value.startsWith('\u0000') || /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/.test(value))
  return '"' + (unsafe ? 'Text: ' : '') + text.replaceAll('"', '""') + '"'
}

export function toCsv(columns: string[], rows: Cell[][], dataset: string) {
  return [['Dataset', ...columns], ...rows.map((row) => [dataset, ...row])]
    .map((row) => row.map(escapeCell).join(',')).join('\r\n')
}

export function downloadReportCsv(file: string, columns: string[], rows: Cell[][], dataset = 'Store report') {
  const url = URL.createObjectURL(new Blob(['\uFEFF', toCsv(columns, rows, dataset)], { type: 'text/csv;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = file + '.csv'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
