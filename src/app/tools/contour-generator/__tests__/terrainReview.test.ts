/** @jest-environment node */
import { expect, it } from '@jest/globals'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildTINSurface, generateContours, interpolateElevation } from '@/lib/engine/contours'
import { generateContourCSV, generateContourPDF, generateDXF, generateSVGExport } from '../generators'

const fixtureGrid = 'EPSG:32737'

it('retains level sets across two hills and a drainage valley in the exported survey', async () => {
  const points = Array.from({ length: 53 * 37 }, (_, i) => {
    const x = i % 53 * 2.5, y = Math.floor(i / 53) * 2.5
    const hill = (e: number, n: number, r: number) => Math.exp(-((x-e)**2 + (y-n)**2)/(2*r*r))
    const valley = Math.exp(-((x - 64 - 7 * Math.sin(y/18)) ** 2) / 340)
    const z = 102.23 + y * .066 + x * .018 + 10 * hill(31, 54, 17) + 8 * hill(102, 37, 15) - 4 * valley
    return { name: 'T' + (i+1), easting: 550000+x, northing: 9550000+y, elevation: Number(z.toFixed(3)) }
  })
  const bounds = { minE: 550000, maxE: 550130, minN: 9550000, maxN: 9550090,
    minZ: Math.min(...points.map(p => p.elevation)), maxZ: Math.max(...points.map(p => p.elevation)) }
  const metadata = { title: 'Twin Ridge   /   Synthetic terrain study   /   R01', horizontalCrs: fixtureGrid,
    verticalDatum: 'Synthetic local heights (m)', contourInterval: 1, heightsInMetres: true }
  const tin = buildTINSurface(points)
  const lines = generateContours(points, 1, 5)
  const closed = lines.filter(l => l.points[0].easting === l.points.at(-1)?.easting && l.points[0].northing === l.points.at(-1)?.northing)
  expect(closed.filter(l => l.elevation === 110)).toHaveLength(2)
  let maxError = 0
  for (const line of lines) for (const p of line.points) {
    const z = interpolateElevation(tin, p.easting, p.northing)
    if (z === null) throw Error('Contour vertex outside TIN')
    maxError = Math.max(maxError, Math.abs(z - line.elevation))
  }
  expect(maxError).toBeLessThan(1e-6)
  const pdf = await generateContourPDF(lines, bounds, points, metadata)
  expect(pdf.size).toBeGreaterThan(1000)
  const out = process.env.METARDU_TERRAIN_QA_DIR
  if (out) {
    writeFileSync(join(out, 'Twin-Ridge.pdf'), Buffer.from(await pdf.arrayBuffer()))
    writeFileSync(join(out, 'Twin-Ridge.dxf'), generateDXF(lines, bounds, metadata))
    writeFileSync(join(out, 'Twin-Ridge.svg'), generateSVGExport(lines, bounds, points, metadata))
    writeFileSync(join(out, 'Contours.csv'), generateContourCSV(lines, metadata))
    writeFileSync(join(out, 'Observations.csv'), ['Name,Easting,Northing,Elevation', ...points.map(p => Object.values(p).join(','))].join('\n'))
    writeFileSync(join(out, 'Checks.json'), JSON.stringify({ metadata, bounds, lines: lines.length, closed: closed.length, maxError }, null, 2))
  }
})
