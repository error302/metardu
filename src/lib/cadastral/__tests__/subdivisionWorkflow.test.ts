/** @jest-environment node */
import {
  exportSubdivisionDeliverables,
  importBoundaryCsv,
  importProjectedParcelsGeoJson,
  runCadastralSubdivisionWorkflow,
  SUBDIVISION_TEMPLATES,
  type CadastralSubdivisionInput,
} from '../subdivisionWorkflow'
import { buildSmallCadastralFixture } from '../reconciliation/fixtures/cadastralBenchmark'
import { RULE_CODES } from '../reconciliation/types'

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

describe('runCadastralSubdivisionWorkflow', () => {
  it('runs a complete four-lot road-reserve subdivision with declared CRS, areas, access and QA', () => {
    const result = runCadastralSubdivisionWorkflow(baseInput())

    expect(result.project).toMatchObject({
      id: 'synthetic-block-7',
      name: 'Block 7 subdivision review',
      jobNumber: 'JOB-01',
      revision: 'A',
      declaredCrs: TEST_CRS,
      status: 'draft-for-review',
    })
    expect(result.crs).toMatchObject({
      code: TEST_CRS,
      units: 'metres',
      projected: true,
      zone: 37,
      hemisphere: 'S',
    })
    expect(result.plan.total).toBe(1800)
    expect(result.plan.gross).toBe(2400)
    expect(result.reserve).toMatchObject({
      accessRegionId: 'PROPOSED_ROAD_RESERVE',
      widthM: 10,
      areaM2: 600,
    })
    expect(result.lots).toHaveLength(4)
    expect(result.lots.map(lot => lot.parcelNumber)).toEqual([
      'BLK7-01',
      'BLK7-02',
      'BLK7-03',
      'BLK7-04',
    ])
    for (const lot of result.lots) {
      expect(lot.areaM2).toBeCloseTo(450, 6)
      expect(lot.hectares).toBeCloseTo(0.045, 6)
      expect(lot.ring[0]).toEqual(lot.ring[lot.ring.length - 1])
      expect(lot.directAccessRegionIds).toEqual(['PROPOSED_ROAD_RESERVE'])
      expect(lot.connectedToAccess).toBe(true)
    }
    expect(result.constructedRecords.map(record => record.sourceId)).toEqual([
      'subdivision-lot-01',
      'subdivision-lot-02',
      'subdivision-lot-03',
      'subdivision-lot-04',
    ])
    expect(result.constructedRecords.map(record => record.rings)).toEqual(
      result.lots.map(lot => [lot.ring]),
    )
    expect(result.access.withoutDirectAccessSourceIds).toEqual([])
    expect(result.access.strandedSourceIds).toEqual([])
    expect(result.reconciliation.issues).toEqual([])
    expect(result.reconciliation.notEvaluated).toEqual([])
    expect(result.issueReview.draftDeliverablesUnblocked).toBe(true)
    expect(result.annotations).toHaveLength(2)
    expect(result.annotationErrors).toEqual([])
    expect(result.boundarySchedule.headers[0]).toBe('Plot')
    expect(result.boundarySchedule.rows).toHaveLength(23)
    const plotLegs = result.boundarySchedule.rows.filter(row => row[0] !== 'ROAD')
    const reserveLegs = result.boundarySchedule.rows.filter(row => row[0] === 'ROAD')
    expect(plotLegs).toHaveLength(16)
    expect(plotLegs.every(row => row[1] === '450.0000')).toBe(true)
    expect(reserveLegs).toHaveLength(7)
    expect(reserveLegs.every(row => row[1] === '600.0000')).toBe(true)
    expect(result.lotRegisterSchedule.rows[0]).toEqual([
      '1',
      'BLK7-01',
      'Mwavumbo Family Trust',
      'BLK-7',
      '450.0000',
      '0.045000',
      'PROPOSED_ROAD_RESERVE',
    ])
    expect(result.template).toBe(SUBDIVISION_TEMPLATES['cadastral-review-draft'])
    expect(result.qa.document).toBe('metardu.cadastral-subdivision.qa-qc')
    expect(result.qa.draftReadyForReview).toBe(true)
    expect(result.qa.totals).toMatchObject({
      plotCount: 4,
      targetAreaM2: 450,
      netAreaM2: 1800,
      reserveAreaM2: 600,
      grossAreaM2: 2400,
      maxAreaDeviationM2: 0,
      boundaryLegCount: 23,
      sourceRecordCount: 4,
      openBlockingIssues: 0,
      openAdvisoryIssues: 0,
      notEvaluatedRecords: 0,
    })
    expect(result.qa.checks.find(check => check.id === 'reconciliation.blocking')?.status).toBe('pass')
    expect(result.qa.checks.find(check => check.id === 'access.connectivity')?.status).toBe('pass')
  })

  it('detects injected duplicates, overlap, gap and missing identifiers and blocks draft readiness', () => {
    const fixture = buildSmallCadastralFixture()
    const result = runCadastralSubdivisionWorkflow(
      baseInput({ importedParcels: fixture.records }),
    )

    const expectedRules = [
      RULE_CODES.exactPolygon,
      RULE_CODES.nearPolygon,
      RULE_CODES.parcelNumber,
      RULE_CODES.nearIdentifier,
      RULE_CODES.missingNumber,
      RULE_CODES.overlap,
      RULE_CODES.sliverGap,
      RULE_CODES.degenerateRing,
    ]
    for (const ruleCode of expectedRules) {
      expect({
        ruleCode,
        found: result.reconciliation.issues.some(issue => issue.ruleCode === ruleCode),
      }).toEqual({ ruleCode, found: true })
    }
    expect(result.reconciliation.notEvaluated.length).toBeGreaterThan(0)
    expect(result.qa.draftReadyForReview).toBe(false)
    expect(result.qa.checks.find(check => check.id === 'reconciliation.blocking')?.status).toBe('fail')
    expect(result.qa.totals.openBlockingIssues).toBeGreaterThan(0)
    expect(result.qa.totals.sourceRecordCount).toBe(fixture.records.length + 4)

    const waiveDecision = result.reconciliation.issues
      .filter(issue => issue.severity === 'blocking')
      .map(issue => ({
        issueId: issue.issueId,
        action: 'waive' as const,
        reviewer: 'R. Surveyor',
        reason: 'Attempted shortcut',
        decidedAt: '2026-12-20T09:00:00.000Z',
      }))
    const attempted = runCadastralSubdivisionWorkflow(
      baseInput({ importedParcels: fixture.records, reviewDecisions: waiveDecision }),
    )
    expect(attempted.issueReview.acceptedDecisions).toEqual([])
    expect(attempted.issueReview.rejectedDecisions.length).toBe(waiveDecision.length)
    expect(attempted.qa.draftReadyForReview).toBe(false)
  })

  it('resolves advisory exceptions after correction and reviewer approval, then unblocks the draft', () => {
    const fixture = buildSmallCadastralFixture()
    const nearDuplicateRecords = fixture.records.filter(
      record => record.sourceId === 'L02' || record.sourceId === 'D02',
    )
    const initial = runCadastralSubdivisionWorkflow(
      baseInput({ importedParcels: nearDuplicateRecords }),
    )
    expect(initial.reconciliation.issues.map(issue => issue.ruleCode)).toContain(
      RULE_CODES.nearPolygon,
    )
    expect(initial.reconciliation.issues.some(issue => issue.severity === 'blocking')).toBe(false)
    expect(initial.qa.draftReadyForReview).toBe(true)

    const decisions = initial.reconciliation.issues.map(issue => ({
      issueId: issue.issueId,
      action: 'waive' as const,
      reviewer: 'R. Surveyor',
      reason: 'Confirmed D02 is a superseded source representation',
      decidedAt: '2026-12-20T09:30:00.000Z',
    }))
    const resolved = runCadastralSubdivisionWorkflow(
      baseInput({ importedParcels: nearDuplicateRecords, reviewDecisions: decisions }),
    )
    expect(resolved.issueReview.acceptedDecisions).toHaveLength(decisions.length)
    expect(resolved.issueReview.issues.every(issue => issue.status === 'waived')).toBe(true)
    expect(resolved.qa.totals.openAdvisoryIssues).toBe(0)
    expect(resolved.qa.draftReadyForReview).toBe(true)
  })

  it('applies a chosen output template and its status wording to the QA report', () => {
    const result = runCadastralSubdivisionWorkflow(
      baseInput({ template: 'subdivision-scheme-draft' }),
    )
    expect(result.template).toBe(SUBDIVISION_TEMPLATES['subdivision-scheme-draft'])
    expect(result.qa.templateId).toBe('subdivision-scheme-draft')
    expect(result.qa.statusLabel).toBe('WORKING DRAFT - NOT FOR FILING')
    expect(result.qa.title).toContain('Subdivision scheme working draft')
  })

  it('reports unassessed access and missing owner text without inventing a legal conclusion', () => {
    const result = runCadastralSubdivisionWorkflow(
      baseInput({
        subdivision: { plotCount: 1, axis: 'easting' },
        lotRegister: [{ parcelNumber: 'BLK7-01' }],
        annotations: [],
      }),
    )
    expect(result.plan.total).toBe(2400)
    expect(result.reserve).toBeNull()
    expect(result.qa.checks.find(check => check.id === 'access.connectivity')?.status).toBe(
      'not_evaluated',
    )
    expect(result.qa.checks.find(check => check.id === 'register.ownership-supplied')?.status).toBe(
      'warning',
    )
    expect(result.qa.totals.openAdvisoryIssues).toBe(0)
  })

  it('rejects invalid inputs instead of producing a partial draft', () => {
    expect(() =>
      runCadastralSubdivisionWorkflow(baseInput({ boundary: boundary.slice(0, 2) })),
    ).toThrow(/three/i)
    expect(() =>
      runCadastralSubdivisionWorkflow(
        baseInput({ project: { ...baseInput().project, crs: 'EPSG:4326' } }),
      ),
    ).toThrow()
    expect(() =>
      runCadastralSubdivisionWorkflow(
        baseInput({ lotRegister: [...lotRegister.slice(0, 3), { parcelNumber: 'blk7-01' }] }),
      ),
    ).toThrow(/unique/i)
    expect(() =>
      runCadastralSubdivisionWorkflow(
        baseInput({
          boundary: boundary.map((point, index) =>
            index === 0 ? { ...point, easting: 200 } : point,
          ),
        }),
      ),
    ).toThrow(/outside EPSG:21037/i)
    expect(() =>
      runCadastralSubdivisionWorkflow(
        baseInput({ annotations: [{ target: 'plot', targetId: 'missing', text: 'Check', author: 'A' }] }),
      ),
    ).not.toThrow()
    const badAnnotation = runCadastralSubdivisionWorkflow(
      baseInput({ annotations: [{ target: 'plot', targetId: 'missing', text: 'Check', author: 'A' }] }),
    )
    expect(badAnnotation.annotationErrors).toHaveLength(1)
    expect(badAnnotation.qa.draftReadyForReview).toBe(false)
  })
})

describe('imports', () => {
  it('imports ordered boundary CSV in both supported column layouts', () => {
    const named = importBoundaryCsv(
      'name,easting,northing\nA,500000,9600000\nB,500060,9600000\nC,500060,9600040\nD,500000,9600040\n',
    )
    expect(named).toEqual(boundary)
    const twoColumn = importBoundaryCsv('500000,9600000\n500060,9600000\n500060,9600040\n')
    expect(twoColumn.map(point => point.name)).toEqual(['P1', 'P2', 'P3'])
    expect(() => importBoundaryCsv('A,500000,9600000\nB,north,9600000\nC,500060,9600040')).toThrow()
  })

  it('imports projected parcel GeoJSON and retains source properties without transforming coordinates', () => {
    const geojson = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 'neighbour-1',
          properties: {
            sourceId: 'SRC-01',
            parcelId: 'PARCEL-01',
            parcelNumber: 'BLK6-14',
            blockId: 'BLK-6',
            ownerText: 'Neighbour Owner',
            revision: 'R2',
          },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [500100, 9600000],
                [500130, 9600000],
                [500130, 9600020],
                [500100, 9600020],
                [500100, 9600000],
              ],
            ],
          },
        },
      ],
    }
    const imported = importProjectedParcelsGeoJson(JSON.stringify(geojson))
    expect(imported.errors).toEqual([])
    expect(imported.records).toHaveLength(1)
    expect(imported.records[0]).toMatchObject({
      sourceId: 'SRC-01',
      parcelId: 'PARCEL-01',
      parcelNumber: 'BLK6-14',
      blockId: 'BLK-6',
      ownerText: 'Neighbour Owner',
      revision: 'R2',
    })
    expect(imported.records[0].rings[0][0]).toEqual([500100, 9600000])

    const workflow = runCadastralSubdivisionWorkflow(
      baseInput({ importedParcels: imported.records }),
    )
    expect(workflow.reconciliation.issues).toEqual([])
    expect(workflow.qa.totals.sourceRecordCount).toBe(5)
  })

  it('reports invalid projected parcel imports instead of silently dropping them', () => {
    const result = importProjectedParcelsGeoJson(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { sourceId: 'BAD' },
            geometry: { type: 'Point', coordinates: [500000, 9600000] },
          },
        ],
      }),
    )
    expect(result.records).toEqual([])
    expect(result.errors.length).toBeGreaterThan(0)
  })
})

describe('exportSubdivisionDeliverables', () => {
  it('serializes A3 PDF, schedules, DXF, LandXML, QA/QC JSON and a manifest', async () => {
    const result = runCadastralSubdivisionWorkflow(baseInput())
    const files = await exportSubdivisionDeliverables(result)

    expect(files.filenames.planPdf).toBe('JOB-01-A-plan-draft.pdf')
    expect(new TextDecoder('latin1').decode(files.planPdf.slice(0, 5))).toBe('%PDF-')
    expect(files.boundaryScheduleCsv).toContain('Plot,Area (m²)')
    expect(files.boundaryScheduleCsv).toContain('ROAD,600.0000')
    expect(files.lotRegisterCsv).toContain('Parcel number,Owner (as supplied)')
    expect(files.lotRegisterCsv).toContain('Mwavumbo Family Trust')
    expect(files.dxf).toContain('DRAFT_EPSG_21037')
    expect(files.landXml).toContain('epsgCode="21037"')
    const qa = JSON.parse(files.qaQcReportJson) as { document: string; draftReadyForReview: boolean }
    expect(qa.document).toBe('metardu.cadastral-subdivision.qa-qc')
    expect(qa.draftReadyForReview).toBe(true)
    const manifest = JSON.parse(files.manifestJson) as {
      status: string
      files: Array<{ key: string; byteLength?: number }>
      draftNotice: string
    }
    expect(manifest.status).toBe('DRAFT FOR PROFESSIONAL REVIEW')
    expect(manifest.draftNotice).toMatch(/not a registry filing/i)
    expect(manifest.files.find(file => file.key === 'planPdf')?.byteLength).toBe(
      files.planPdf.byteLength,
    )
    expect(manifest.files.find(file => file.key === 'qaQcReportJson')?.byteLength).toBeGreaterThan(0)
  })
})
