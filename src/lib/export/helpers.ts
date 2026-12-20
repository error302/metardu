import { sheetBrand, markSheet } from '@/lib/export/sheetBrand'
import { logger } from '../logger'
import { neutralizeCsvFormula } from './csvSafety'

/**
 * METARDU — Shared export utilities for PDF and CSV downloads
 *
 * Provides reusable helpers for generating and triggering downloads
 * of computation results as PDF or CSV files.
 */

// ── CSV helpers ───────────────────────────────────────────────────────────────

/** Join rows (arrays of strings) into a CSV string with proper escaping */
export function toCSV(headers: string[], rows: string[][]): string {
  const escapeCell = (v: string) => {
    const safe = neutralizeCsvFormula(v)
    if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
      return `"${safe.replace(/"/g, '""')}"`
    }
    return safe
  }
  const headerLine = headers.map(escapeCell).join(',')
  const dataLines = rows.map(row => row.map(escapeCell).join(','))
  return [headerLine, ...dataLines].join('\n')
}

/** Trigger a CSV file download in the browser */
export function downloadCSV(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

// ── PDF helpers ───────────────────────────────────────────────────────────────

export interface PdfSection {
  title: string
  rows: Array<{ label: string; value: string }>
}

export interface PdfTableSection {
  title: string
  headers: string[]
  rows: string[][]
}

export interface PdfExportMeta {
  title: string
  projectName?: string
  surveyorName?: string
  date?: string
  reference?: string
}

/**
 * Generate and download a PDF using jsPDF with METARDU branding.
 * Supports sections with key-value rows and tabular data.
 */
export async function generatePDF(
  meta: PdfExportMeta,
  sections: PdfSection[],
  tables: PdfTableSection[] = [],
): Promise<void> {
  try {
  // Load the PDF engine only when the user requests a PDF export. CSV-only
  // tools reuse this module but should not pay the jsPDF startup cost.
  const { default: jsPDF } = await import('jspdf')
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const margin = 15
  const contentWidth = pageWidth - 2 * margin
  const brand = await sheetBrand()
  const ink = '#173e34'
  const day = new Date().toISOString().slice(0,10)
  const details = [meta.projectName,meta.surveyorName,meta.date].filter(Boolean).join('   /   ')
  doc.setFont('helvetica','bold').setFontSize(16)
  const titleLines=doc.splitTextToSize(meta.title,contentWidth-42) as string[]
  doc.setFont('helvetica','normal').setFontSize(9)
  const detailLines=details ? doc.splitTextToSize(details,contentWidth) as string[] : []
  const refLines=meta.reference ? doc.splitTextToSize(meta.reference,contentWidth) as string[] : []
  const top=37+Math.max(0,titleLines.length-1)*7+5*(detailLines.length+refLines.length)
  if(top>105) throw Error('Shorten the report title and project details to fit the page header.')
  let y=top

  // ── Sections with key-value rows ────────────────────────────────────────
  for (const section of sections) {
    if (y > 260) { doc.addPage(); y = top }

    doc.setTextColor(ink)
    doc.setFontSize(10)
    doc.setFont('helvetica', 'bold')
    const lines=doc.splitTextToSize(section.title,contentWidth) as string[]
    for(const line of lines){
      if(y>266){doc.addPage();y=top}
      doc.text(line,margin,y)
      y+=5
    }
    y -= 3
    doc.setDrawColor('#8eaa9e')
    doc.line(margin, y, margin + contentWidth, y)
    y += 4

    for (const row of section.rows) {
      if (y > 275) { doc.addPage(); y = top }
      doc.setFontSize(9)
      doc.setFont('helvetica', 'normal')
      const labelLines = doc.splitTextToSize(row.label, 56) as string[]
      doc.setFont('helvetica', 'bold')
      const valueLines = doc.splitTextToSize(row.value, contentWidth - 60) as string[]
      // Keep complete labels/values inside their own columns, including when
      // a retained evidence statement continues onto another page.
      for (let line = 0; line < Math.max(labelLines.length, valueLines.length, 1); line++) {
        if (y > 275) { doc.addPage(); y = top }
        if (labelLines[line] !== undefined) {
          doc.setFont('helvetica', 'normal')
          doc.setTextColor(80, 80, 80)
          doc.text(labelLines[line], margin, y)
        }
        if (valueLines[line] !== undefined) {
          doc.setFont('helvetica', 'bold')
          doc.setTextColor(ink)
          doc.text(valueLines[line], margin + 60, y)
        }
        y += 5
      }
    }
    y += 3
  }

  // ── Table sections ──────────────────────────────────────────────────────
  for (const table of tables) {
    if (y > 250) { doc.addPage(); y = top }

    doc.setTextColor(ink)
    doc.setFontSize(10)
    doc.setFont('helvetica', 'bold')
    const titleParts=doc.splitTextToSize(table.title,contentWidth) as string[]
    for(const part of titleParts){
      if(y>250){doc.addPage();y=top}
      doc.text(part,margin,y)
      y+=5
    }
    y-=3
    doc.setDrawColor('#8eaa9e')
    doc.line(margin, y, margin + contentWidth, y)
    y += 4

    // Column widths - distribute evenly
    const colCount = table.headers.length
    if(!colCount || table.rows.some(row=>row.length!==colCount)) throw Error('Report table headings and row widths differ.')
    const colWidth = contentWidth / colCount

    const header = () => {
      doc.setFontSize(8)
      doc.setFont('helvetica', 'bold')
      const cells = table.headers.map(h => doc.splitTextToSize(h, colWidth - 4) as string[])
      const height = Math.max(1, ...cells.map(c => c.length)) * 4 + 3
      if(height>265-top) throw Error('Table headings exceed the printable area.')
      if(y+height>270){doc.addPage();y=top}
      doc.setFillColor(ink)
      doc.rect(margin, y - 3, contentWidth, height, 'F')
      doc.setTextColor(255, 255, 255)
      cells.forEach((cell, i) => doc.text(cell, margin + i * colWidth + 2, y + 1))
      y += height
      doc.setTextColor(ink)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9)
    }
    header()
    for (const [index, row] of table.rows.entries()) {
      const cells = row.map(cell => doc.splitTextToSize(cell, colWidth - 4) as string[])
      const lines = Math.max(1, ...cells.map(c => c.length))
      for (let line = 0; line < lines; line++) {
        if (y + 6 > 277) {
          doc.addPage()
          y = top
          header()
        }
        if (index % 2 === 1) {
          doc.setFillColor('#edf4f0')
          doc.rect(margin, y - 3, contentWidth, 6, 'F')
        }
        cells.forEach((cell, ci) => {
          if (cell[line]) doc.text(cell[line], margin + ci * colWidth + 2, y + 1)
        })
        y += 6
      }
    }
    y += 4
  }

  const count=doc.getNumberOfPages()
  for(let page=1;page<=count;page++){
    doc.setPage(page)
    doc.setFillColor(ink).rect(margin,10,1.5,14,'F')
    doc.setTextColor(ink).setFont('helvetica','bold').setFontSize(16)
    titleLines.forEach((value,i)=>doc.text(value,margin+5,20+7*i))
    markSheet(doc,brand,pageWidth-margin-32,12,32,10)
    doc.setFont('helvetica','normal').setFontSize(9).setTextColor('#446058')
    const start=28+(titleLines.length-1)*7
    ;[...detailLines,...refLines].forEach((value,i)=>doc.text(value,margin,start+5*i))
    doc.setDrawColor('#8eaa9e').setLineWidth(.25).line(margin,top-7,pageWidth-margin,top-7)
    doc.line(margin,280,pageWidth-margin,280)
    doc.setFontSize(8).setFont('helvetica','bold').setTextColor('#94471e')
    doc.text('DRAFT   /   INDEPENDENT REVIEW REQUIRED',margin,285)
    doc.setFont('helvetica','normal').setTextColor(ink)
    doc.text(day+'     /     '+page+' of '+count,pageWidth-margin,285,{align:'right'})
    doc.text('A licensed surveyor must verify these results before legal, construction or registration use.',margin,290)
  }
  const filename = meta.title.trim().replace(/[^a-zA-Z0-9_-]+/g, '_') || 'Survey'
  doc.save(`${filename}_${day}.pdf`)
  } catch (error) {
    logger.error('[METARDU] PDF export failed to load or render', { error: error })
    try {
      const { toast } = await import('sonner')
      toast.error('Could not create the PDF. Please try again.')
    } catch {
      if (typeof window !== 'undefined') window.alert('Could not create the PDF. Please try again.')
    }
  }
}
