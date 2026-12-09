/** @jest-environment node */
import { NextRequest } from 'next/server'
import { buildProjectReferenceSystem, toReferenceSystemRow } from '@/lib/spatial/projectReferenceSystem'

const mockQuery = jest.fn<Promise<{ rows: unknown[] }>, [string, unknown[]?]>()
const mockRegister = jest.fn<Promise<void>, [unknown]>().mockResolvedValue(undefined)
const mockLoadReadiness = jest.fn<Promise<{
  readiness: { ready: boolean; blockers: Array<{ id: string; message: string }> }
  evidence: Record<string, unknown>
}>, [string, { crsDeclared: boolean }]>()
jest.mock('@/lib/apiHandler', () => ({ apiHandler: (_options: unknown, handler: unknown) => handler, apiSuccess: jest.fn() }))
jest.mock('@/lib/db', () => ({ db: { query: (...args: [string, unknown[]?]) => mockQuery(...args) } }))
jest.mock('@/lib/auth/ownership', () => ({ requireProjectOwnership: jest.fn().mockResolvedValue({ ok: true }) }))
jest.mock('@/lib/deliverables/deliverableRegister', () => ({ registerDeliverable: (input: unknown) => mockRegister(input) }))
jest.mock('@/lib/workflows/exportReadinessLoader', () => ({
  loadExportReadiness: (...args: [string, { crsDeclared: boolean }]) => mockLoadReadiness(...args),
}))
import { GET } from '@/app/api/project/[id]/export/route'

const projectId = '10000000-0000-4000-8000-000000000010'
const prs = buildProjectReferenceSystem({ datum: 'WGS84', utmZone: 36, hemisphere: 'N', distanceMode: 'grid', coordinatePrecision: 3 })
const declared = toReferenceSystemRow(projectId, { prs }, 'owner')
let reference: Record<string, unknown> | undefined
let stations: unknown[] | undefined
let rawCrs: string | null
let isControl: boolean
const request = (query = 'format=csv') => new NextRequest(`http://localhost/api/project/${projectId}/export?${query}`)
const context = { params: { id: projectId }, userId: 'owner' }

const readyReadiness = {
  readiness: { ready: true, blockers: [] },
  evidence: {
    surveyType: 'cadastral',
    workflowStep: 6,
    submissionStepIndex: 6,
    qualityState: 'passed',
    qualityFingerprint: 'fingerprint-current',
    reviewOutcome: 'passed',
    statutoryPassed: true,
    statutoryBlockingViolations: 0,
    crsDeclared: true,
  },
}

beforeEach(() => {
  jest.clearAllMocks()
  reference = declared
  stations = undefined
  rawCrs = prs.horizontalCrs
  isControl = false
  mockLoadReadiness.mockResolvedValue(readyReadiness)
  mockQuery.mockImplementation(async sql => {
    if (sql.includes('FROM project_reference_systems')) return { rows: reference ? [reference] : [] }
    if (sql.includes('FROM survey_points')) return { rows: [{ point_name: 'SYN-ZERO', easting: '500000', northing: '0', elevation: null, horizontal_crs: rawCrs, is_control: isControl }] }
    if (sql.includes('SELECT updated_at')) return { rows: [{ updated_at: '2026-10-10', revision: null }] }
    if (sql.includes('FROM user_subscriptions')) return { rows: [{ plan_id: 'pro', status: 'active', trial_ends_at: null, current_period_start: '2026-01-01', current_period_end: '2099-01-01', payment_method: 'admin', currency: 'KES', seat_count: 1 }] }
    if (sql.includes('FROM projects')) return { rows: [{ id: projectId, name: 'SYNTHETIC EXPORT', utm_zone: 37, hemisphere: 'S', datum: 'ARC1960', boundary_data: stations ? { adjustedStations: stations } : null }] }
    throw new Error('Unexpected query')
  })
})

test('legacy display fields do not authorize export without a saved declaration', async () => {
  reference = undefined
  const response = await GET(request(), context)
  expect(response.status).toBe(400)
  expect(await response.json()).toMatchObject({ code: 'CRS_UNDECLARED' })
  expect(mockRegister).not.toHaveBeenCalled()
})

test('saved declaration governs the register and preserves zero northing privately', async () => {
  const response = await GET(request(), context)
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(await response.text()).toContain('"SYN-ZERO",500000.0000,0.0000,,survey')
  expect(mockRegister).toHaveBeenCalledWith(expect.objectContaining({ projectCrs: prs.horizontalCrs }))
  expect(mockQuery.mock.calls.find(([sql]) => sql.includes('FROM survey_points'))?.[0]).toMatch(/deleted_at IS NULL/)
})

test.each([
  { pointName: 'SYN-INCOMPLETE', adjustedEasting: 500000, northing: 0 },
  { pointName: 'SYN-NONFINITE', adjustedEasting: 500000, adjustedNorthing: Infinity },
  { pointName: 'SYN-COERCED', adjustedEasting: true, adjustedNorthing: [] },
])('refuses unusable adjusted coordinates without inventing replacements: $pointName', async station => {
  stations = [station]
  expect((await GET(request(), context)).status).toBe(400)
  expect(mockRegister).not.toHaveBeenCalled()
})

test('a corrupt declaration cannot fall back to legacy display fields', async () => {
  reference = { ...declared, distance_mode: 'corrupt' }
  expect((await GET(request(), context)).status).toBe(400)
  expect(mockRegister).not.toHaveBeenCalled()
})

test('raw points require source CRS evidence matching the saved declaration', async () => {
  rawCrs = null
  expect((await GET(request(), context)).status).toBe(400)
  expect(mockRegister).not.toHaveBeenCalled()
})

test('a complete adjustment takes both axes from that result and retains its precision', async () => {
  stations = [{ pointName: 'SYN-ADJUSTED', adjustedEasting: 500000.1234, adjustedNorthing: 0, easting: 499999, northing: 100 }]
  const response = await GET(request(), context)
  expect(response.status).toBe(200)
  expect(await response.text()).toContain('"SYN-ADJUSTED",500000.1234,0.0000,,survey')
})

test('coordinate schedule preserves the canonical saved control flag', async () => {
  isControl = true
  const response = await GET(request(), context)
  expect(response.status).toBe(200)
  expect(await response.text()).toContain('"SYN-ZERO",500000.0000,0.0000,,control')
})

// ─── SW-006: fail-closed final export, watermarked draft ────────────────────

const blockedReadiness = {
  readiness: {
    ready: false,
    blockers: [
      { id: 'quality_not_passed', message: 'The current quality evidence could not be established.' },
      { id: 'review_outcome_missing', message: 'No review decision is recorded against the current evidence.' },
    ],
  },
  evidence: {
    surveyType: 'cadastral',
    workflowStep: 6,
    submissionStepIndex: 6,
    qualityState: 'unknown',
    qualityFingerprint: 'fingerprint-current',
    reviewOutcome: null,
    statutoryPassed: true,
    statutoryBlockingViolations: 0,
    crsDeclared: true,
  },
}

test('a final export is refused while the current evidence is incomplete', async () => {
  mockLoadReadiness.mockResolvedValue(blockedReadiness)
  const response = await GET(request(), context)
  expect(response.status).toBe(409)
  const body = await response.json() as { code: string; blockers: Array<{ id: string; message: string }> }
  expect(body.code).toBe('EXPORT_NOT_READY')
  expect(body.blockers.map(blocker => blocker.id)).toEqual(['quality_not_passed', 'review_outcome_missing'])
  expect(mockRegister).not.toHaveBeenCalled()
})

test('the CRS declaration the export uses is the declaration the gate is given', async () => {
  await GET(request(), context)
  expect(mockLoadReadiness).toHaveBeenCalledWith(projectId, { crsDeclared: true })
})

test('a draft export is issued while the evidence is incomplete, without entering the register', async () => {
  mockLoadReadiness.mockResolvedValue(blockedReadiness)
  const response = await GET(request('format=dxf&draft=1'), context)
  expect(response.status).toBe(200)
  expect(response.headers.get('x-metardu-export-mode')).toBe('draft')
  expect(response.headers.get('content-disposition')).toContain('DRAFT_')
  expect(await response.text()).toContain('not valid for submission')
  expect(mockRegister).not.toHaveBeenCalled()
})

test('a draft GeoJSON carries the notice inside the document and stays valid JSON', async () => {
  mockLoadReadiness.mockResolvedValue(blockedReadiness)
  const response = await GET(request('format=geojson&draft=1'), context)
  expect(response.status).toBe(200)
  const body = JSON.parse(await response.text()) as Record<string, unknown>
  expect(body.metardu_draft).toMatchObject({ status: 'DRAFT' })
  expect(body.features).toHaveLength(1)
  expect(mockRegister).not.toHaveBeenCalled()
})

test('a coordinate schedule offers no draft because it cannot carry an in-file notice', async () => {
  mockLoadReadiness.mockResolvedValue(blockedReadiness)
  const response = await GET(request('format=csv&draft=1'), context)
  expect(response.status).toBe(400)
  expect(await response.json()).toMatchObject({ code: 'DRAFT_UNSUPPORTED_FORMAT' })
  expect(mockRegister).not.toHaveBeenCalled()
})

test('a ready final export is registered as a deliverable without a draft notice', async () => {
  const response = await GET(request(), context)
  expect(response.status).toBe(200)
  expect(response.headers.get('x-metardu-export-mode')).toBe('final')
  expect(await response.text()).not.toContain('not valid for submission')
  expect(mockRegister).toHaveBeenCalledTimes(1)
})
