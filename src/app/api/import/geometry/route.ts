/**
 * POST /api/import/geometry
 *
 * Preview a GeoJSON or Shapefile import without committing anything.
 *
 * Accepts multipart/form-data:
 *  - `file`: a .geojson/.json file, or a ZIP containing a shapefile
 *  - or `shp` (+ optional `dbf`, `prj`) for a raw shapefile
 *
 * The response is the bounded preview plus the full error/skip report, so the
 * caller can confirm the mapping before any coordinates are stored. Nothing is
 * written to the database here.
 */

import { NextResponse } from 'next/server'
import { apiHandler } from '@/lib/apiHandler'
import { GEOMETRY_IMPORT_LIMITS, previewGeometryImport } from '@/lib/import/geometryImport'
import { importGeoJSON } from '@/lib/import/geojsonImport'
import { importShapefile, importShapefileZip } from '@/lib/import/shapefileImport'

export const dynamic = 'force-dynamic'

async function readBytes(entry: FormDataEntryValue | null, field: string): Promise<Uint8Array | null> {
  if (!(entry instanceof File)) return null
  if (entry.size > GEOMETRY_IMPORT_LIMITS.maxBytes) {
    throw new Error(`${field} (${entry.name}) exceeds the ${GEOMETRY_IMPORT_LIMITS.maxBytes}-byte import limit.`)
  }
  return new Uint8Array(await entry.arrayBuffer())
}

export const POST = apiHandler({ auth: true, rawBody: true, rateLimit: { max: 30, windowMs: 60000 } }, async (req) => {
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return NextResponse.json({ error: 'Send the import as multipart/form-data.' }, { status: 400 })
  }

  try {
    const shp = await readBytes(form.get('shp'), 'shp')
    if (shp) {
      const dbf = await readBytes(form.get('dbf'), 'dbf')
      const prjEntry = form.get('prj')
      const prj = prjEntry instanceof File ? await prjEntry.text() : undefined
      const report = importShapefile({ shp, dbf: dbf ?? undefined, prj })
      return NextResponse.json({ ...report, preview: previewGeometryImport(report) })
    }

    const file = form.get('file')
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Upload a 'file' (GeoJSON or Shapefile ZIP) or 'shp' parts." }, { status: 400 })
    }
    const bytes = await readBytes(file, 'file')
    if (!bytes) return NextResponse.json({ error: 'The uploaded file could not be read.' }, { status: 400 })

    const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b
    const report = isZip ? await importShapefileZip(bytes) : importGeoJSON(bytes)
    return NextResponse.json({ ...report, preview: previewGeometryImport(report) })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'The import could not be read.' },
      { status: 400 },
    )
  }
})
