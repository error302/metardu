import type { NamedPoint2D } from '@/lib/engine/types'
import { CONTROL, CRS, metres, type SampleTraverse } from './survey'

const WATERMARK = 'SYNTHETIC PRACTICE SAMPLE - NOT FOR SUBMISSION'
const FILE_PREFIX = 'METARDU_Sample_Parcel_01'

export function coordinateCsv(points: NamedPoint2D[]) {
  const header = 'Station,Easting_m,Northing_m,CRS,Status'
  return [header, ...points.map(point =>
    `${point.name},${metres(point.easting)},${metres(point.northing)},${CRS},${WATERMARK}`
  )].join('\r\n') + '\r\n'
}

export async function exportSample(format: 'csv' | 'dxf' | 'pdf', survey: SampleTraverse) {
  if (!survey.adjustment || !survey.area) throw new Error('Review the passing traverse first.')
  const { points } = survey
  if (format === 'csv') {
    const { downloadBlob } = await import('@/lib/field/export')
    downloadBlob(coordinateCsv(points), `${FILE_PREFIX}_Coordinates.csv`, 'text/csv;charset=utf-8')
    return
  }

  if (format === 'dxf') {
    const [{ default: Drawing }, { downloadBlob }] = await Promise.all([
      import('dxf-writer'),
      import('@/lib/field/export'),
    ])
    const drawing = new Drawing()
    drawing.setUnits('Meters')
    drawing.addLayer('BOUNDARY', Drawing.ACI.GREEN, 'CONTINUOUS')
    drawing.addLayer('BEACONS', Drawing.ACI.WHITE, 'CONTINUOUS')
    drawing.addLayer('SAMPLE_NOTES', Drawing.ACI.YELLOW, 'CONTINUOUS')
    drawing.setActiveLayer('BOUNDARY')
    drawing.drawPolyline(points.map(point => [point.easting, point.northing]), true)
    drawing.setActiveLayer('BEACONS')
    for (const point of points) {
      drawing.drawPoint(point.easting, point.northing)
      drawing.drawText(point.easting + 2, point.northing + 2, 2.5, 0, point.name)
    }
    drawing.setActiveLayer('SAMPLE_NOTES')
    drawing.drawText(CONTROL.easting - 24, CONTROL.northing - 201, 4, 0, WATERMARK)
    drawing.drawText(CONTROL.easting - 24, CONTROL.northing - 208, 3, 0, CRS)
    downloadBlob(drawing.toDxfString(), `${FILE_PREFIX}_Boundary.dxf`, 'application/dxf')
    return
  }

  const { downloadPracticePlanPdf } = await import('./practicePlanPdf')
  await downloadPracticePlanPdf(survey)
}
