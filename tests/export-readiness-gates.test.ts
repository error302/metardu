/** @jest-environment node */
//
// SW-006 — every final export path is fail-closed.
//
// The IFC and contour-shapefile exports are professional exchange files: a
// STEP file and a binary shapefile ZIP have nowhere to carry an unambiguous
// in-file draft notice, so neither can be issued as a draft. Both must
// refuse to produce anything while the project's evidence is incomplete.

import { NextRequest } from 'next/server'

const mockQuery = jest.fn<Promise<{ rows: unknown[] }>, [string, unknown[]?]>()
const mockRegister = jest.fn<Promise<unknown>, [unknown]>().mockResolvedValue({ deliverable: { id: 'd1' }, revision: { revision: 1 } })
const mockLoadReadiness = jest.fn<Promise<ExportReadinessFixture>, [string, { crsDeclared: boolean }]>()
const mockOwnership = jest.fn<Promise<{ ok: boolean; error?: unknown }>, [string, string]>()
const mockSession = jest.fn<Promise<{ user: { id: string } }>, unknown[]>()

interface ExportReadinessFixture {
  readiness: { ready: boolean; blockers: Array<{ id: string; message: string }> }
  evidence: Record<string, unknown>
}

jest.mock('@/lib/apiHandler', () => ({ apiHandler: (_options: unknown, handler: unknown) => handler, apiSuccess: jest.fn() }))
jest.mock('@/lib/db', () => ({ db: { query: (...args: [string, unknown[]?]) => mockQuery(...args) }, setCurrentUserId: jest.fn() }))
jest.mock('@/lib/auth/ownership', () => ({ requireProjectOwnership: (...args: [string, string]) => mockOwnership(...args) }))
jest.mock('@/lib/deliverables/deliverableRegister', () => ({ registerDeliverable: (input: unknown) => mockRegister(input) }))
jest.mock('@/lib/workflows/exportReadinessLoader', () => ({
  loadExportReadiness: (...args: [string, { crsDeclared: boolean }]) => mockLoadReadiness(...args),
}))
jest.mock('@/lib/engineering/designRevisions', () => ({
  currentDesignRevision: jest.fn(async () => ({ revision: 'R03', crs: 'SYNTHETIC-PROJECT-CRS' })),
}))
jest.mock('next-auth', () => ({
  getServerSession: (...args: unknown[]) => mockSession(...args),
  authOptions: {},
}))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('shp-write', () => ({
  __esModule: true,
  default: { zip: jest.fn(async () => Buffer.from('SYNTHETIC ZIP')) },
}))

import { GET as IFC_GET } from '@/app/api/project/[id]/export/ifc/route'
import { POST as SHAPEFILE_POST } from '@/app/api/topo/export/shapefile/route'

const projectId = '55555555-5555-4555-8555-555555555555'
const ownerId = 'owner-1'

const readyReadiness = {
  readiness: { ready: true, blockers: [] },
  evidence: {
    surveyType: 'topographic',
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

const blockedReadiness = {
  readiness: {
    ready: false,
    blockers: [{ id: 'quality_not_passed', message: 'The current quality evidence could not be established.' }],
  },
  evidence: {
    surveyType: 'topographic',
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

beforeEach(() => {
  jest.clearAllMocks()
  mockLoadReadiness.mockResolvedValue(readyReadiness)
  mockOwnership.mockResolvedValue({ ok: true })
  mockSession.mockResolvedValue({ user: { id: ownerId } })
  mockQuery.mockImplementation(async sql => {
    if (sql.includes('FROM projects')) {
      return { rows: [{ name: 'Synthetic survey', utm_zone: 37, hemisphere: 'S', datum: 'WGS84', survey_type: 'topographic', client_name: 'Client', surveyor_name: 'Surveyor', surveyor_license: 'LIC-1' }] }
    }
    if (sql.includes('FROM survey_points')) return { rows: [] }
    if (sql.includes('FROM parcels')) return { rows: [] }
    if (sql.includes('FROM traverse_stations')) return { rows: [] }
    if (sql.includes('FROM equipment')) return { rows: [] }
    if (sql.includes('FROM road_alignments')) return { rows: [] }
    return { rows: [] }
  })
})

test('the IFC export refuses to produce a file while the evidence is incomplete', async () => {
  mockLoadReadiness.mockResolvedValue(blockedReadiness)
  const request = new NextRequest(`http://localhost/api/project/${projectId}/export/ifc?format=ifc4`)
  // apiHandler is mocked as identity, so the handler receives this context
  // directly; `as never` bridges the Next promised-params type (see
  // civil-surface-export-api.test.ts for the same pattern).
  const response = await IFC_GET(request, { params: { id: projectId }, userId: ownerId } as never)
  expect(response.status).toBe(409)
  const body = await response.json() as { code: string; blockers: Array<{ id: string }> }
  expect(body.code).toBe('EXPORT_NOT_READY')
  expect(body.blockers.map(blocker => blocker.id)).toContain('quality_not_passed')
})

test('the IFC export issues the file once every gate has a current successful result', async () => {
  const request = new NextRequest(`http://localhost/api/project/${projectId}/export/ifc?format=ifc4`)
  const response = await IFC_GET(request, { params: { id: projectId }, userId: ownerId } as never)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('application/x-step')
  expect(mockLoadReadiness).toHaveBeenCalledWith(projectId, { crsDeclared: true })
})

test('the contour shapefile export refuses to produce a file while the evidence is incomplete', async () => {
  mockLoadReadiness.mockResolvedValue(blockedReadiness)
  const request = new NextRequest('http://localhost/api/topo/export/shapefile', {
    method: 'POST',
    body: JSON.stringify({ contours: [], spotHeights: [], projectId }),
  })
  const response = await SHAPEFILE_POST(request)
  expect(response.status).toBe(409)
  expect((await response.json() as { code: string }).code).toBe('EXPORT_NOT_READY')
  expect(mockRegister).not.toHaveBeenCalled()
})

test('the contour shapefile export belongs to the project owner', async () => {
  mockOwnership.mockResolvedValue({ ok: false, error: new Response('not found', { status: 404 }) })
  const request = new NextRequest('http://localhost/api/topo/export/shapefile', {
    method: 'POST',
    body: JSON.stringify({ contours: [], spotHeights: [], projectId }),
  })
  const response = await SHAPEFILE_POST(request)
  expect(response.status).toBe(404)
  expect(mockLoadReadiness).not.toHaveBeenCalled()
})

test('the contour shapefile export requires a project', async () => {
  const request = new NextRequest('http://localhost/api/topo/export/shapefile', {
    method: 'POST',
    body: JSON.stringify({ contours: [], spotHeights: [] }),
  })
  const response = await SHAPEFILE_POST(request)
  expect(response.status).toBe(400)
  expect((await response.json() as { code: string }).code).toBe('PROJECT_REQUIRED')
})

test('the contour shapefile export registers against the owned project when the evidence passes', async () => {
  const request = new NextRequest('http://localhost/api/topo/export/shapefile', {
    method: 'POST',
    body: JSON.stringify({ contours: [], spotHeights: [], projectId }),
  })
  const response = await SHAPEFILE_POST(request)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('application/zip')
  expect(mockRegister).toHaveBeenCalledWith(expect.objectContaining({ projectId }))
})
