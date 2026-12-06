import type { jsPDF } from 'jspdf'
import { normalizeBearing } from '@/lib/engine/angles'
import type { NamedPoint2D } from '@/lib/engine/types'
import { CRS, metres, ratio, type SampleTraverse } from './survey'

const WATERMARK = 'SYNTHETIC PRACTICE SAMPLE - NOT FOR SUBMISSION'
const PRACTICE_PREFIX = 'METARDU_Sample_Parcel_01'
const DRAWING_NUMBER = 'MET-DEMO-BP-01'
const REVISION = 'P01'
const SHEET = '1 of 1'
const SCALE_RATIO = 1250
const GRID_INTERVAL = 50
const SCALE_MM_PER_METRE = 1000 / SCALE_RATIO

export interface PracticeBoundaryLeg {
  from: string
  to: string
  bearing: number
  distance: number
}

export function practiceBoundaryLegs(points: NamedPoint2D[]): PracticeBoundaryLeg[] {
  if (points.length < 3) throw new Error('A closed boundary needs at least three stations.')

  return points.map((point, index) => {
    const next = points[(index + 1) % points.length]
    const deltaE = next.easting - point.easting
    const deltaN = next.northing - point.northing

    return {
      from: point.name,
      to: next.name,
      bearing: normalizeBearing(Math.atan2(deltaE, deltaN) * 180 / Math.PI),
      distance: Math.hypot(deltaE, deltaN),
    }
  })
}

function compactBearing(bearing: number): string {
  const totalSeconds = Math.round(normalizeBearing(bearing) * 3600)
  const degrees = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return `${String(degrees).padStart(3, '0')}° ${String(minutes).padStart(2, '0')}' ${String(seconds).padStart(2, '0')}"`
}

function sheetFont(document: jsPDF, family: 'helvetica' | 'courier', style: 'normal' | 'bold', size: number): jsPDF {
  return document.setFont(family, style).setFontSize(size)
}

function headerBlock(document: jsPDF): void {
  document.setFillColor('#12211e').rect(8, 8, 404, 26, 'F')
  sheetFont(document, 'helvetica', 'bold', 12).setTextColor('#d17b47').text('METARDU', 14, 19)
  sheetFont(document, 'helvetica', 'normal', 6.5).setTextColor('#d7e3df').text('GUIDED PRACTICE WORKSPACE', 14, 26)

  sheetFont(document, 'helvetica', 'bold', 16).setTextColor('#ffffff').text('BOUNDARY TRAVERSE PLAN', 210, 20, { align: 'center' })
  sheetFont(document, 'helvetica', 'normal', 7.5).setTextColor('#d7e3df').text('Sample Parcel 01 | Synthetic practice survey', 210, 27, { align: 'center' })

  sheetFont(document, 'helvetica', 'normal', 6.8).setTextColor('#ffffff')
    .text(`Drawing no. ${DRAWING_NUMBER}`, 406, 18, { align: 'right' })
  sheetFont(document, 'helvetica', 'normal', 6.8).setTextColor('#d7e3df')
    .text(`Revision ${REVISION} | Sheet ${SHEET}`, 406, 25, { align: 'right' })
}

function keyValueRows(document: jsPDF, rows: [string, string][], x: number, width: number, startY: number): number {
  let y = startY
  for (const [label, value] of rows) {
    sheetFont(document, 'helvetica', 'normal', 6.5).setTextColor('#596865').text(label, x + 4, y)
    sheetFont(document, 'courier', 'bold', 6.5).setTextColor('#172522').text(value, x + width - 4, y, { align: 'right' })
    document.setDrawColor('#dbe4e1').setLineWidth(0.12).line(x + 4, y + 1.7, x + width - 4, y + 1.7)
    y += 4
  }
  return y
}

function sidePanel(document: jsPDF, survey: SampleTraverse, legs: PracticeBoundaryLeg[]): void {
  const x = 270
  const width = 142
  document.setFillColor('#ffffff').setDrawColor('#a9bfba').setLineWidth(0.4).rect(x, 38, width, 225, 'FD')

  document.setFillColor('#12211e').rect(x, 38, width, 38, 'F')
  sheetFont(document, 'helvetica', 'bold', 13).setTextColor('#ffffff').text('SAMPLE PARCEL 01', x + width / 2, 53, { align: 'center' })
  sheetFont(document, 'helvetica', 'normal', 6.5).setTextColor('#d7e3df').text('Synthetic boundary traverse', x + width / 2, 61, { align: 'center' })
  sheetFont(document, 'helvetica', 'normal', 6).setTextColor('#d17b47').text('Uncertified training output', x + width / 2, 69, { align: 'center' })

  document.setDrawColor('#dbe4e1').setLineWidth(0.18).line(x, 80, x + width, 80)
  sheetFont(document, 'helvetica', 'bold', 6.5).setTextColor('#172522').text('PROJECT & GRID', x + 4, 85)
  keyValueRows(document, [
    ['Drawing no.', DRAWING_NUMBER],
    ['Revision', REVISION],
    ['Dataset', 'Synthetic practice'],
    ['Coordinate system', CRS],
    ['Units', 'metre'],
    ['Scale', `1:${SCALE_RATIO.toLocaleString('en-GB')} at A3`],
    ['Adjustment', 'Bowditch'],
    ['Survey date', 'Not applicable'],
    ['Prepared by', 'METARDU guided practice'],
  ], x, width, 91)

  document.setDrawColor('#dbe4e1').setLineWidth(0.18).line(x, 135, x + width, 135)
  sheetFont(document, 'helvetica', 'bold', 6.5).setTextColor('#172522').text('TRAVERSE SUMMARY', x + 4, 140)
  keyValueRows(document, [
    ['Grid area', `${survey.area?.areaHa.toFixed(4) ?? '—'} ha`],
    ['Boundary length', `${metres(survey.area?.perimeter ?? 0)} m`],
    ['Observed length', `${metres(survey.raw.totalDistance)} m`],
    ['Linear misclosure', `${metres(survey.misclosure)} m`],
    ['Relative precision', ratio(survey.precision)],
    ['Adjustment method', 'Bowditch'],
  ], x, width, 146)

  document.setDrawColor('#dbe4e1').setLineWidth(0.18).line(x, 174, x + width, 174)
  sheetFont(document, 'helvetica', 'bold', 6.5).setTextColor('#172522').text('BEARING & DISTANCE SCHEDULE', x + 4, 179)
  document.setFillColor('#eef4f2').rect(x + 2, 182, width - 4, 6, 'F')
  sheetFont(document, 'helvetica', 'bold', 5.8).setTextColor('#3f4f4b')
    .text('From', x + 4, 186)
    .text('To', x + 24, 186)
    .text('Grid bearing', x + 45, 186)
    .text('Distance (m)', x + width - 4, 186, { align: 'right' })

  legs.forEach((leg, index) => {
    const y = 193 + index * 6
    sheetFont(document, 'helvetica', 'normal', 6.2).setTextColor('#172522').text(leg.from, x + 4, y)
    sheetFont(document, 'helvetica', 'normal', 6.2).setTextColor('#172522').text(leg.to, x + 24, y)
    sheetFont(document, 'courier', 'normal', 6).setTextColor('#172522').text(compactBearing(leg.bearing), x + 45, y)
    sheetFont(document, 'courier', 'bold', 6.2).setTextColor('#172522').text(metres(leg.distance), x + width - 4, y, { align: 'right' })
  })

  document.setDrawColor('#dbe4e1').setLineWidth(0.18).line(x, 224, x + width, 224)
  sheetFont(document, 'helvetica', 'bold', 6.5).setTextColor('#172522').text('COORDINATE SCHEDULE', x + 4, 229)
  document.setFillColor('#eef4f2').rect(x + 2, 232, width - 4, 6, 'F')
  sheetFont(document, 'helvetica', 'bold', 5.8).setTextColor('#3f4f4b')
    .text('Station', x + 4, 236)
    .text('Easting (m)', x + 88, 236, { align: 'right' })
    .text('Northing (m)', x + width - 4, 236, { align: 'right' })

  survey.points.forEach((point, index) => {
    const y = 243 + index * 4.5
    sheetFont(document, 'helvetica', 'bold', 6.2).setTextColor('#172522').text(point.name, x + 4, y)
    sheetFont(document, 'courier', 'normal', 6).setTextColor('#172522')
      .text(metres(point.easting), x + 88, y, { align: 'right' })
      .text(metres(point.northing), x + width - 4, y, { align: 'right' })
  })
}

function drawingSheet(document: jsPDF, survey: SampleTraverse, legs: PracticeBoundaryLeg[]): void {
  const frameX = 8
  const frameY = 38
  const frameWidth = 258
  const frameHeight = 225
  const viewportX = 14
  const viewportY = 52
  const viewportWidth = 246
  const viewportHeight = 190

  document.setFillColor('#ffffff').setDrawColor('#a9bfba').setLineWidth(0.4).rect(frameX, frameY, frameWidth, frameHeight, 'FD')
  sheetFont(document, 'helvetica', 'bold', 7).setTextColor('#3f4f4b').text('ADJUSTED BOUNDARY | GRID REFERENCED | NORTH UP', frameX + 6, frameY + 8)
  document.setDrawColor('#dbe4e1').setLineWidth(0.18).line(frameX + 6, frameY + 11, frameX + frameWidth - 6, frameY + 11)

  document.setFillColor('#eef4f2').rect(viewportX, viewportY, viewportWidth, viewportHeight, 'F')

  const points = survey.points
  const eastings = points.map(point => point.easting)
  const northings = points.map(point => point.northing)
  const minE = Math.min(...eastings)
  const maxE = Math.max(...eastings)
  const minN = Math.min(...northings)
  const maxN = Math.max(...northings)
  const drawnWidth = (maxE - minE) * SCALE_MM_PER_METRE
  const drawnHeight = (maxN - minN) * SCALE_MM_PER_METRE
  const offsetX = (viewportWidth - drawnWidth) / 2
  const offsetY = (viewportHeight - drawnHeight) / 2
  const toSheet = (point: NamedPoint2D): [number, number] => [
    viewportX + offsetX + (point.easting - minE) * SCALE_MM_PER_METRE,
    viewportY + offsetY + (maxN - point.northing) * SCALE_MM_PER_METRE,
  ]
  const sheetPoints = points.map(toSheet)
  const centroidX = sheetPoints.reduce((sum, [x]) => sum + x, 0) / sheetPoints.length
  const centroidY = sheetPoints.reduce((sum, [, y]) => sum + y, 0) / sheetPoints.length

  document.setDrawColor('#c8d4d0').setLineWidth(0.12)
  const firstEastingGrid = Math.ceil((minE - GRID_INTERVAL) / GRID_INTERVAL) * GRID_INTERVAL
  const lastEastingGrid = Math.floor((maxE + GRID_INTERVAL) / GRID_INTERVAL) * GRID_INTERVAL
  for (let easting = firstEastingGrid; easting <= lastEastingGrid; easting += GRID_INTERVAL) {
    const [, firstY] = toSheet({ name: 'grid', easting, northing: maxN })
    const [, lastY] = toSheet({ name: 'grid', easting, northing: minN })
    if (firstY < viewportY || lastY > viewportY + viewportHeight) continue
    const x = toSheet({ name: 'grid', easting, northing: maxN })[0]
    document.line(x, viewportY, x, viewportY + viewportHeight)
    sheetFont(document, 'courier', 'normal', 4.3).setTextColor('#74827e')
      .text(String(Math.round(easting)), x + 0.8, viewportY + 3)
  }

  const firstNorthingGrid = Math.ceil((minN - GRID_INTERVAL) / GRID_INTERVAL) * GRID_INTERVAL
  const lastNorthingGrid = Math.floor((maxN + GRID_INTERVAL) / GRID_INTERVAL) * GRID_INTERVAL
  for (let northing = firstNorthingGrid; northing <= lastNorthingGrid; northing += GRID_INTERVAL) {
    const [firstX] = toSheet({ name: 'grid', easting: minE, northing })
    const [lastX] = toSheet({ name: 'grid', easting: maxE, northing })
    if (firstX < viewportX || lastX > viewportX + viewportWidth) continue
    const y = toSheet({ name: 'grid', easting: minE, northing })[1]
    document.line(viewportX, y, viewportX + viewportWidth, y)
    sheetFont(document, 'courier', 'normal', 4.3).setTextColor('#74827e')
      .text(String(Math.round(northing)), viewportX + 1.2, y - 0.8)
  }

  const polygonPath = sheetPoints.slice(0, -1).map((point, index) => {
    const next = sheetPoints[(index + 1) % sheetPoints.length]
    return [next[0] - point[0], next[1] - point[1]]
  })
  document.setFillColor('#cfe1d7').setDrawColor('#174c43').setLineWidth(0.65)
  document.lines(polygonPath, sheetPoints[0][0], sheetPoints[0][1], [1, 1], 'FD', true)

  sheetPoints.forEach(([x, y], index) => {
    const isControl = index === 0
    document.setFillColor(isControl ? '#174c43' : '#ffffff').setDrawColor('#174c43').setLineWidth(0.45)
    if (isControl) {
      document.rect(x - 1.6, y - 1.6, 3.2, 3.2, 'FD')
    } else {
      document.circle(x, y, 1.45, 'FD')
    }

    const dx = x - centroidX
    const dy = y - centroidY
    const length = Math.hypot(dx, dy) || 1
    const labelX = x + (dx / length) * 5.2
    const labelY = y + (dy / length) * 5.2
    sheetFont(document, 'helvetica', 'bold', 7).setTextColor('#172522')
      .text(points[index].name, labelX, labelY, { align: dx < 0 ? 'right' : 'left', baseline: 'middle' })
  })

  legs.forEach((leg, index) => {
    const from = sheetPoints[index]
    const to = sheetPoints[(index + 1) % sheetPoints.length]
    const midX = (from[0] + to[0]) / 2
    const midY = (from[1] + to[1]) / 2
    const dx = midX - centroidX
    const dy = midY - centroidY
    const length = Math.hypot(dx, dy) || 1
    let angle = Math.atan2(to[1] - from[1], to[0] - from[0]) * 180 / Math.PI
    if (angle > 90) angle -= 180
    if (angle < -90) angle += 180

    sheetFont(document, 'courier', 'normal', 4.9).setTextColor('#204a41')
      .text(`${compactBearing(leg.bearing)} | ${metres(leg.distance)} m`, midX + (dx / length) * 9, midY + (dy / length) * 9, {
        align: 'center',
        angle,
        baseline: 'middle',
      })
  })

  sheetFont(document, 'helvetica', 'bold', 11).setTextColor('#174c43').text('SAMPLE PARCEL 01', centroidX, centroidY - 1.5, { align: 'center' })
  sheetFont(document, 'helvetica', 'normal', 6.5).setTextColor('#3f4f4b').text(`${survey.area?.areaHa.toFixed(4) ?? '—'} ha`, centroidX, centroidY + 4, { align: 'center' })

  const northX = viewportX + viewportWidth - 9
  const northTipY = viewportY + 15
  document.setDrawColor('#174c43').setFillColor('#174c43').setLineWidth(0.4)
  document.line(northX, northTipY + 14, northX, northTipY)
  document.lines([[1.7, 4.2], [-1.7, 0]], northX, northTipY, [1, 1], 'F', true)
  sheetFont(document, 'helvetica', 'bold', 7.5).setTextColor('#174c43').text('N', northX, northTipY - 2, { align: 'center' })

  const scaleBaseY = viewportY + viewportHeight + 10
  const scaleWidth = GRID_INTERVAL * 2 * SCALE_MM_PER_METRE
  document.setDrawColor('#174c43').setLineWidth(0.28)
  document.setFillColor('#174c43').rect(viewportX, scaleBaseY - 1.5, GRID_INTERVAL * SCALE_MM_PER_METRE, 1.8, 'F')
  document.setFillColor('#ffffff').rect(viewportX + GRID_INTERVAL * SCALE_MM_PER_METRE, scaleBaseY - 1.5, GRID_INTERVAL * SCALE_MM_PER_METRE, 1.8, 'F')
  document.rect(viewportX, scaleBaseY - 1.5, scaleWidth, 1.8, 'S')
  sheetFont(document, 'helvetica', 'normal', 5.2).setTextColor('#3f4f4b')
    .text('0', viewportX, scaleBaseY + 3.5, { align: 'center' })
    .text(`${GRID_INTERVAL}`, viewportX + GRID_INTERVAL * SCALE_MM_PER_METRE, scaleBaseY + 3.5, { align: 'center' })
    .text(`${GRID_INTERVAL * 2} m`, viewportX + scaleWidth, scaleBaseY + 3.5, { align: 'center' })

  const legendY = scaleBaseY
  document.setDrawColor('#174c43').setLineWidth(0.65).line(viewportX + 96, legendY - 0.5, viewportX + 108, legendY - 0.5)
  sheetFont(document, 'helvetica', 'normal', 5.2).setTextColor('#3f4f4b').text('Adjusted boundary', viewportX + 112, legendY + 1)
  document.setFillColor('#174c43').circle(viewportX + 166, legendY - 0.5, 0.8, 'F')
  sheetFont(document, 'helvetica', 'normal', 5.2).setTextColor('#3f4f4b').text('Beacon / station', viewportX + 170, legendY + 1)
  sheetFont(document, 'helvetica', 'normal', 5.2).setTextColor('#3f4f4b').text(`Grid interval ${GRID_INTERVAL} m`, viewportX + 212, legendY + 1)
}

function footerBlock(document: jsPDF): void {
  document.setDrawColor('#a9bfba').setLineWidth(0.4).rect(8, 267, 404, 22, 'S')
  sheetFont(document, 'helvetica', 'bold', 6.3).setTextColor('#172522')
    .text('PRACTICE OUTPUT - NOT A CERTIFIED SURVEY. Do not use for registration, construction or boundary determination.', 12, 274)
  sheetFont(document, 'helvetica', 'normal', 5.9).setTextColor('#596865')
    .text('Horizontal grid observations only. Angular closure and elevations were not evaluated.', 12, 280)
    .text('Generated from synthetic observations. No client, field verification, surveyor attestation or jurisdictional acceptance is implied.', 12, 285)

  document.setDrawColor('#b85c2b').setFillColor('#fff7f1').setLineWidth(0.35).rect(312, 271, 96, 14, 'FD')
  sheetFont(document, 'helvetica', 'bold', 6.4).setTextColor('#b85c2b')
    .text('SYNTHETIC PRACTICE SAMPLE', 360, 277, { align: 'center' })
    .text('NOT FOR SUBMISSION', 360, 282, { align: 'center' })
}

export async function buildPracticePlanPdf(survey: SampleTraverse): Promise<jsPDF> {
  if (!survey.adjustment || !survey.area || survey.points.length < 3) {
    throw new Error('Review the passing traverse first.')
  }

  const legs = practiceBoundaryLegs(survey.points)
  const { jsPDF: JsPdf } = await import('jspdf')
  const document = new JsPdf({ orientation: 'landscape', format: 'a3', unit: 'mm', compress: true })
  document.setProperties({
    title: 'METARDU | Sample Parcel 01 | Practice Boundary Plan',
    subject: WATERMARK,
    author: 'METARDU guided practice',
    creator: 'METARDU guided practice',
  })

  headerBlock(document)
  drawingSheet(document, survey, legs)
  sidePanel(document, survey, legs)
  footerBlock(document)

  return document
}

export async function downloadPracticePlanPdf(survey: SampleTraverse): Promise<void> {
  const document = await buildPracticePlanPdf(survey)
  document.save(`${PRACTICE_PREFIX}_Practice_Plan.pdf`)
}
