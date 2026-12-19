import type { SupportReport } from './analytics.ts'

export const reportColumns = ['Section', 'Measure', 'Value']
export const reportDataset = 'Fictional support preview'
export const reportCells = (report: SupportReport) => report.rows.map(row => [row.section, row.measure, row.value])
const encode = (text: string) => new TextEncoder().encode(text)

function pdfText(value: string) {
  return value.replaceAll('·','-').replace(/[^ -~]/g,' ').replace(/[\\()]/g,'\\$&')
}

export function supportPdf(report: SupportReport, title = 'Support report', dataset = reportDataset) {
  return textReportPdf(reportCells(report).map(row => row.join(' | ')), title, dataset)
}

export function textReportPdf(rows: readonly string[], title: string, dataset: string) {
  const content = rows.flatMap(row => row.split(/\r?\n/).flatMap(line => line.match(/.{1,90}/g) ?? ['']))
  const pages: string[][] = []
  for (let index = 0; index < content.length; index += 49) pages.push(content.slice(index,index+49))
  if (!pages.length) pages.push([])
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_,index) => `${4+index*2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
  ]
  for (const [index, lines] of pages.entries()) {
    const page = 4 + index*2
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${page+1} 0 R >>`)
    const stream = 'BT /F1 9 Tf 14 TL 36 752 Td\n'
      + [`${title} | ${dataset} | Page ${index+1} of ${pages.length}`,...lines].map(line => `(${pdfText(line)}) Tj T*`).join('\n')
      + '\nET\n'
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`)
  }
  let document = '%PDF-1.4\n'
  const offsets = objects.map((object,index) => {
    const offset = document.length
    document += `${index+1} 0 obj\n${object}\nendobj\n`
    return offset
  })
  const xref = document.length
  document += `xref\n0 ${offsets.length+1}\n0000000000 65535 f \n`
    + offsets.map(offset => String(offset).padStart(10,'0') + ' 00000 n \n').join('')
    + `trailer\n<< /Size ${offsets.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return encode(document)
}

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

// A workbook has five small fixed parts. ZIP's stored-entry mode needs no compression library.
function zip(parts: Record<string,string>) {
  const objects: Uint8Array[] = [], central: Uint8Array[] = []
  let offset = 0
  for (const [name,value] of Object.entries(parts)) {
    const path = encode(name), data = encode(value), crc = crc32(data)
    const file = new Uint8Array(30), header = new DataView(file.buffer)
    header.setUint32(0,0x04034b50,true); header.setUint16(4,20,true); header.setUint16(12,33,true)
    header.setUint32(14,crc,true); header.setUint32(18,data.length,true); header.setUint32(22,data.length,true); header.setUint16(26,path.length,true)
    const record = new Uint8Array(46), index = new DataView(record.buffer)
    index.setUint32(0,0x02014b50,true); index.setUint16(4,20,true); index.setUint16(6,20,true); index.setUint16(14,33,true)
    index.setUint32(16,crc,true); index.setUint32(20,data.length,true); index.setUint32(24,data.length,true)
    index.setUint16(28,path.length,true); index.setUint32(42,offset,true)
    central.push(record,path); objects.push(file,path,data)
    offset += file.length+path.length+data.length
  }
  const size = central.reduce((sum,item)=>sum+item.length,0), entries = Object.keys(parts).length
  const end = new Uint8Array(22), footer = new DataView(end.buffer)
  footer.setUint32(0,0x06054b50,true); footer.setUint16(8,entries,true); footer.setUint16(10,entries,true)
  footer.setUint32(12,size,true); footer.setUint32(16,offset,true)
  const bytes = new Uint8Array(offset+size+end.length)
  let cursor = 0
  for (const item of [...objects,...central,end]) { bytes.set(item,cursor); cursor += item.length }
  return bytes
}

const xml = (text: string) => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
export function supportXlsx(report: SupportReport, title = 'Support report', dataset = reportDataset) {
  const values = [['Dataset',...reportColumns],...reportCells(report).map(row => [dataset,...row])]
  const rows = values.map((row,index) => `<row r="${index+1}">${row.map((cell,col) => {
    const coordinate = String.fromCharCode(65+col) + String(index+1)
    return typeof cell === 'number' ? `<c r="${coordinate}"><v>${cell}</v></c>`
      : `<c r="${coordinate}" t="inlineStr"><is><t xml:space="preserve">${xml(cell)}</t></is></c>`
  }).join('')}</row>`).join('')
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const pack = 'http://schemas.openxmlformats.org/package/2006/relationships'
  const sheets = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  return zip({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels': `<Relationships xmlns="${pack}"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${sheets}" xmlns:r="${office}"><sheets><sheet name="${xml(title).replaceAll('"','&quot;')}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${pack}"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${sheets}"><cols><col min="1" max="4" width="30" customWidth="1"/></cols><sheetData>${rows}</sheetData></worksheet>`,
  })
}
