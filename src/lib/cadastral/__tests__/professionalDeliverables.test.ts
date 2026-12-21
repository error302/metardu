/** @jest-environment node */
import { PDFDocument } from 'pdf-lib'
import { parseDXFFileContent } from '@/lib/parsers/parseDXF'
import {
  DEFAULT_COMPANY_TEMPLATE,
  buildAnnotationRegisterCsv,
  buildDeliverableAnnotations,
  exportProfessionalDxf,
  exportProfessionalGeoJson,
  normalizeCompanyTemplate,
} from '../professionalDeliverables'
import {
  exportSubdivisionDeliverables,
  runCadastralSubdivisionWorkflow,
  type CadastralSubdivisionInput,
  type CadastralSubdivisionResult,
} from '../subdivisionWorkflow'

const TEST_CRS = 'EPSG:21037'

const boundary = [
  { name: 'A', easting: 500000, northing: 9600000 },
  { name: 'B', easting: 500060, northing: 9600000 },
  { name: 'C', easting: 500060, northing: 9600040 },
  { name: 'D', easting: 500000, northing: 9600040 },
]

const lotRegister = [
  { parcelNumber: 'BLK7-01', ownerText: 'Mwavumbo Family Trust', blockId: 'BLK-7' },
  { parcelNumber: 'BLK7-02', ownerText: 'Mwavumbo Family Trust', blockId: 'BLK-7' },
  { parcelNumber: 'BLK7-03', ownerText: 'Ochieng Holdings', blockId: 'BLK-7' },
  { parcelNumber: 'BLK7-04', ownerText: 'Ochieng Holdings', blockId: 'BLK-7' },
]

function baseInput(overrides: Partial<CadastralSubdivisionInput> = {}): CadastralSubdivisionInput {
  return {
    project: {
      id: 'synthetic-block-7',
      name: 'Block 7 subdivision review',
      jobNumber: 'JOB-01',
      revision: 'A',
      crs: TEST_CRS,
      surveyDate: '2026-12-20',
      preparedBy: 'Synthetic surveyor',
    },
    boundary,
    subdivision: {
      plotCount: 4,
      axis: 'easting',
      roadReserveWidthM: 10,
      minFrontageM: 15,
    },
    lotRegister,
    annotations: [
      {
        id: 'note-1',
        target: 'project',
        text: 'Synthetic demonstration only; verify beacons in the field.',
        author: 'Synthetic surveyor',
      },
      {
        id: 'note-2',
        target: 'plot',
        targetId: 'BLK7-01',
        text: 'Confirm corner beacon type.',
        author: 'Synthetic surveyor',
      },
    ],
    template: 'cadastral-review-draft',
    ...overrides,
  }
}

function baseResult(): CadastralSubdivisionResult {
  return runCadastralSubdivisionWorkflow(baseInput())
}

describe('normalizeCompanyTemplate', () => {
  it('returns validated defaults and preserves caller template fields', () => {
    expect(normalizeCompanyTemplate()).toEqual(DEFAULT_COMPANY_TEMPLATE)
    const custom = normalizeCompanyTemplate({
      id: 'acme-draft',
      name: 'Acme survey draft',
      companyName: 'Acme Surveys',
      companyAddress: 'Nairobi',
      surveyorName: 'A. Surveyor',
      registrationNo: 'LS-001',
      accentColor: '#112233',
      footerNote: 'Acme draft issue only.',
      includeSchedules: false,
      includeAnnotations: false,
      includeAuditTrail: false,
    })
    expect(custom).toMatchObject({
      id: 'acme-draft',
      companyName: 'Acme Surveys',
      accentColor: '#112233',
      includeSchedules: false,
      includeAnnotations: false,
      includeAuditTrail: false,
    })
  })

  it('rejects missing company names and invalid accent colours', () => {
    expect(() => normalizeCompanyTemplate({ companyName: '   ' })).toThrow(/company name/i)
    expect(() => normalizeCompanyTemplate({ accentColor: 'green' })).toThrow(/hex colour/i)
  })
})

describe('buildDeliverableAnnotations', () => {
  it('generates deterministic lot, reserve and boundary labels plus manual anchors', () => {
    const result = baseResult()
    const annotations = buildDeliverableAnnotations(result)

    expect(annotations.automatic).toHaveLength(9)
    expect(annotations.automatic.filter(item => item.category === 'lot-label')).toHaveLength(4)
    expect(annotations.automatic.filter(item => item.category === 'boundary-point')).toHaveLength(4)
    expect(annotations.automatic.filter(item => item.category === 'road-reserve')).toHaveLength(1)
    expect(annotations.manual).toHaveLength(2)
    expect(annotations.all).toHaveLength(11)

    const firstLot = annotations.automatic.find(item => item.id === 'auto-lot-01')
    expect(firstLot?.text).toContain('BLK7-01')
    expect(firstLot?.text).toContain('450.00 m²')
    const reserve = annotations.automatic.find(item => item.id === 'auto-road-reserve')
    expect(reserve?.text).toContain('ROAD RESERVE 10 m')
    expect(reserve?.text).toContain('600.00 m²')

    const plotNote = annotations.manual.find(item => item.id === 'note-2')
    expect(plotNote).toMatchObject({ category: 'plot-note', target: 'plot', targetId: 'BLK7-01' })
    const projectNote = annotations.manual.find(item => item.id === 'note-1')
    expect(projectNote?.northing).toBeGreaterThan(9600040)

    expect(buildDeliverableAnnotations(result)).toEqual(annotations)
  })

  it('serializes an annotation register CSV with automatic and manual rows', () => {
    const csv = buildAnnotationRegisterCsv(buildDeliverableAnnotations(baseResult()))
    expect(csv).toContain('Type,Annotation ID,Category')
    expect(csv).toContain('Automatic,auto-lot-01,lot-label')
    expect(csv).toContain('Manual,note-2,plot-note')
    expect(csv).toContain('Confirm corner beacon type.')
  })
})

describe('projected GIS export', () => {
  it('exports parent, lots and reserve as projected GeoJSON without a WGS 84 transform', () => {
    const result = baseResult()
    const geojson = JSON.parse(
      exportProfessionalGeoJson(result, { companyName: 'Acme Surveys' }),
    ) as {
      type: string
      crs: { properties: { name: string } }
      metardu: {
        companyTemplate: { companyName: string }
        annotations: unknown[]
        coordinateNote: string
      }
      features: Array<{
        id: string
        properties: Record<string, unknown>
        geometry: { type: string; coordinates: number[][][] }
      }>
    }

    expect(geojson.type).toBe('FeatureCollection')
    expect(geojson.crs.properties.name).toBe(TEST_CRS)
    expect(geojson.metardu.companyTemplate.companyName).toBe('Acme Surveys')
    expect(geojson.metardu.annotations).toHaveLength(11)
    expect(geojson.metardu.coordinateNote).toMatch(/no WGS 84 transform/i)
    expect(geojson.features).toHaveLength(6)

    const parent = geojson.features.find(feature => feature.properties.featureType === 'parent_boundary')
    expect(parent?.geometry.coordinates[0][0]).toEqual([500000, 9600000])
    const lots = geojson.features.filter(feature => feature.properties.featureType === 'lot')
    expect(lots).toHaveLength(4)
    expect(lots[0].properties).toMatchObject({
      parcelNumber: 'BLK7-01',
      crs: TEST_CRS,
      ownerText: 'Mwavumbo Family Trust',
      plotIndex: 1,
    })
    expect(lots[0].geometry.coordinates[0][0]).toEqual([500000, 9600010])
    const first = lots[0].geometry.coordinates[0][0]
    const last = lots[0].geometry.coordinates[0][lots[0].geometry.coordinates[0].length - 1]
    expect(first).toEqual(last)
    const reserve = geojson.features.find(feature => feature.properties.featureType === 'road_reserve')
    expect(reserve?.properties.areaM2).toBe(600)
  })
})

describe('professional DXF export', () => {
  it('writes explicit layers, labels, annotations and a company title block in metres', async () => {
    const result = baseResult()
    const dxf = exportProfessionalDxf(result, {
      companyName: 'Acme Surveys',
      surveyorName: 'A. Surveyor',
      registrationNo: 'LS-001',
    })

    expect(dxf).toContain('DRAFT_EPSG_21037')
    expect(dxf).toContain('LOT_LABELS')
    expect(dxf).toContain('ANNOTATIONS')
    expect(dxf).toContain('TITLE_BLOCK')
    expect(dxf).toContain('Acme Surveys')
    expect(dxf).toContain('BLK7-01')
    expect(dxf).toContain('Confirm corner beacon type.')
    expect(dxf).toContain('DRAFT FOR PROFESSIONAL REVIEW')

    const parsed = await parseDXFFileContent(dxf, 'draft.dxf')
    expect(parsed.errors).toEqual([])
    expect(parsed.cad?.units).toBe('meters')
    const layers = new Set(parsed.cad?.entities.map(entity => entity.layer))
    expect(layers.has('DRAFT_EPSG_21037')).toBe(true)
    expect(layers.has('LOT_LABELS')).toBe(true)
    expect(layers.has('ANNOTATIONS')).toBe(true)
    expect(layers.has('TITLE_BLOCK')).toBe(true)
  })

  it('rejects text the DXF draft font cannot encode instead of corrupting it', () => {
    const result = runCadastralSubdivisionWorkflow(
      baseInput({
        annotations: [
          { target: 'project', text: 'ملاحظة ميدانية', author: 'Synthetic surveyor' },
        ],
      }),
    )
    expect(() => exportProfessionalDxf(result)).toThrow(/Latin transcription/i)
  })
})

describe('composed plan set deliverables', () => {
  it('exports the vector plan set, schedules, annotations, GeoJSON and manifest with a company template', async () => {
    const result = baseResult()
    const files = await exportSubdivisionDeliverables(result, {
      companyTemplate: {
        id: 'acme-draft',
        name: 'Acme draft template',
        companyName: 'Acme Surveys',
        surveyorName: 'A. Surveyor',
        registrationNo: 'LS-001',
        accentColor: '#112233',
      },
    })

    expect(files.filenames.planSetPdf).toBe('JOB-01-A-plan-set-draft.pdf')
    expect(files.filenames.geojson).toBe('JOB-01-A-parcels-draft.geojson')
    expect(files.filenames.annotationsCsv).toBe('JOB-01-A-annotations.csv')
    expect(new TextDecoder('latin1').decode(files.planSetPdf.slice(0, 5))).toBe('%PDF-')
    expect(files.companyTemplate.companyName).toBe('Acme Surveys')
    expect(files.deliverableAnnotations.automatic).toHaveLength(9)

    const planSet = await PDFDocument.load(files.planSetPdf)
    expect(planSet.getPageCount()).toBeGreaterThanOrEqual(6)

    const parsedGeoJson = JSON.parse(files.geojson) as {
      type: string
      metardu: { companyTemplate: { id: string } }
    }
    expect(parsedGeoJson.type).toBe('FeatureCollection')
    expect(parsedGeoJson.metardu.companyTemplate.id).toBe('acme-draft')
    expect(files.annotationsCsv).toContain('Automatic,auto-lot-01')
    expect(files.annotationsCsv).toContain('Manual,note-2')
    expect(files.dxf).toContain('Acme Surveys')
    expect(files.dxf).toContain('LOT_LABELS')

    const manifest = JSON.parse(files.manifestJson) as {
      companyTemplate: { id: string; companyName: string }
      annotations: { automatic: number; manual: number; total: number }
      files: Array<{ key: string; byteLength?: number }>
    }
    expect(manifest.companyTemplate).toMatchObject({
      id: 'acme-draft',
      companyName: 'Acme Surveys',
    })
    expect(manifest.annotations).toMatchObject({ automatic: 9, manual: 2, total: 11 })
    expect(manifest.files.find(file => file.key === 'planSetPdf')?.byteLength).toBe(
      files.planSetPdf.byteLength,
    )
    expect(manifest.files.find(file => file.key === 'geojson')?.byteLength).toBeGreaterThan(0)
    expect(manifest.files.find(file => file.key === 'annotationsCsv')?.byteLength).toBeGreaterThan(0)
  })

  it('honours company template section toggles in the composed plan set', async () => {
    const result = baseResult()
    const files = await exportSubdivisionDeliverables(result, {
      companyTemplate: {
        includeSchedules: false,
        includeAnnotations: false,
        includeAuditTrail: false,
      },
    })
    const planSet = await PDFDocument.load(files.planSetPdf)
    expect(planSet.getPageCount()).toBe(2)
  })
})
