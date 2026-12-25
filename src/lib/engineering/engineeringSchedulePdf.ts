import { jsPDF } from 'jspdf'
import { markSheet, type sheetBrand } from '@/lib/export/sheetBrand'
import autoTable from 'jspdf-autotable'

export interface EngineeringScheduleSection {
  title: string
  headers: string[]
  rows: unknown[][]
  /** Optional printed precision; machine exports retain their source numbers. */
  decimalPlaces?: number
  /** Repeat identifier columns across groups without omitting any source column. */
  columnGroups?: number[][]
}

export interface EngineeringSchedulePdfOptions {
  title: string
  projectName: string
  coordinateReference?: string
  sections: EngineeringScheduleSection[]
  notes?: string[]
  brand?: Awaited<ReturnType<typeof sheetBrand>>
  revision?: string
  generatedAt?: Date
}

function pdfCell(value: unknown, decimalPlaces?: number): string {
  if (value === null || value === undefined || (typeof value === 'number' && !Number.isFinite(value))) return '—'
  if (typeof value === 'number' && decimalPlaces != null) return value.toFixed(decimalPlaces)
  return String(value)
}

/** Build a reviewable A3 landscape schedule report from saved project values. */
export function generateEngineeringSchedulePdf(options: EngineeringSchedulePdfOptions): Uint8Array {
  const sections = options.sections.flatMap(section => {
    if (!section.headers.length || section.rows.some(row=>row.length!==section.headers.length)) throw Error('Schedule rows must match the column headings.')
    if (section.rows.some(row=>row.some(v=>typeof v==='number'&&!Number.isFinite(v)))) throw Error('A measurement is not finite. Review the source before printing.')
    if (section.decimalPlaces != null && (!Number.isInteger(section.decimalPlaces) || section.decimalPlaces < 0 || section.decimalPlaces > 10)) throw new RangeError('Printed decimal places must be an integer from 0 to 10.')
    if (!section.columnGroups) return [section]
    const groups = section.columnGroups
    if (!groups.length || groups.some(group => !group.length || new Set(group).size !== group.length || group.some(i => !Number.isInteger(i) || i < 0 || i >= section.headers.length)) || new Set(groups.flat()).size !== section.headers.length) throw new RangeError('Printed column groups must cover every source column without invalid indices or omitted measurements.')
    return groups.map((group, i) => ({ ...section, title: `${section.title} - part ${i + 1} of ${groups.length}`,
      headers: group.map(index => section.headers[index]), rows: section.rows.map(row => group.map(index => row[index])) }))
  })
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 12

  doc.setProperties({
    title: options.title,
    subject: 'Engineering calculation schedules for review',
    author: 'METARDU',
    creator: 'METARDU',
  })
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(17)
  doc.setTextColor(23, 62, 52)
  const heading=(value:string,y:number,width:number)=>{
    if(doc.getTextWidth(value)>width || /[\r\n]/.test(value)) throw Error('Shorten the heading or project reference before export.')
    doc.text(value,margin,y)
  }
  heading(options.title,15,pageWidth-2*margin)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(50, 58, 68)
  heading(`Project: ${options.projectName || 'Unnamed project'}`,22,pageWidth-2*margin-95)
  heading(`Coordinate reference: ${options.coordinateReference || 'NOT DECLARED'}`,27,pageWidth-2*margin)
  doc.text(`Generated: ${(options.generatedAt ?? new Date()).toISOString()}`, pageWidth - margin, 22, { align: 'right' })

  doc.setFont('helvetica', 'bold')
  doc.setTextColor(150, 62, 20)
  doc.text('DRAFT - REVIEW REQUIRED - NOT APPROVED FOR CONSTRUCTION', margin, 34)

  let cursorY = 42
  for (const section of sections) {
    if (cursorY > pageHeight - 40) {
      doc.addPage()
      cursorY = 18
    }
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(23, 62, 52)
    heading(section.title,cursorY,pageWidth-2*margin)

    if (section.rows.length === 0) {
      doc.setFont('helvetica', 'italic')
      doc.setFontSize(8)
      doc.setTextColor(90, 90, 90)
      doc.text('No rows available in the saved project data.', margin, cursorY + 6)
      cursorY += 14
      continue
    }

    autoTable(doc, {
      startY: cursorY + 3,
      margin: { left: margin, right: margin, top: 20, bottom: 18 },
      head: [section.headers],
      body: section.rows.map(row => row.map(value => pdfCell(value, section.decimalPlaces))),
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 9, cellPadding: 1.9, overflow: 'linebreak', textColor: [35, 42, 50] },
      headStyles: { fillColor: [23, 62, 52], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [238, 246, 242] },
      rowPageBreak: 'avoid',
    })
    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 12
    cursorY = finalY + 9
  }

  if (options.notes?.length) {
    if (cursorY > pageHeight - 35) {
      doc.addPage()
      cursorY = 18
    }
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.setTextColor(23, 62, 52)
    doc.text('Review notes', margin, cursorY)
    cursorY += 6
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(50, 58, 68)
    for (const note of options.notes) {
      const lines = doc.splitTextToSize(`- ${note}`, pageWidth - margin * 2) as string[]
      for (const line of lines) {
        if (cursorY > pageHeight - 18) {
          doc.addPage()
          cursorY = 18
        }
        doc.text(line, margin, cursorY)
        cursorY += 4
      }
    }
  }

  const pageCount = doc.getNumberOfPages()
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page)
    doc.setDrawColor(190, 198, 208)
    doc.line(margin, pageHeight - 14, pageWidth - margin, pageHeight - 14)
    doc.setFont('helvetica', 'normal')
    if(page>1){
      doc.setFontSize(9)
      doc.setTextColor(23,62,52)
      heading(options.projectName || 'Unnamed project',10,pageWidth-2*margin)
    }
    doc.setTextColor(23,62,52)
    markSheet(doc,options.brand===undefined?'free':options.brand,margin,pageHeight-12,32,9)
    doc.setFontSize(8.5)
    doc.setTextColor(90, 98, 108)
    doc.text('DRAFT - NOT APPROVED FOR CONSTRUCTION | Verify against approved project documents and field conditions', margin+37, pageHeight - 6)
    if(options.revision) doc.text('Source '+options.revision,pageWidth-115,pageHeight-6)
    doc.text(`Page ${page} of ${pageCount}`, pageWidth - margin, pageHeight - 6, { align: 'right' })
  }

  return new Uint8Array(doc.output('arraybuffer'))
}
