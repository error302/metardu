/** @jest-environment node */
import { NextRequest, type NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireProjectOwnership, requireProjectReadAccess } from '@/lib/auth/ownership'
import { GET, POST } from '@/app/api/project/[id]/points/route'

jest.mock('@/lib/apiHandler', () => ({
  apiHandler: (_options: unknown, handler: unknown) => handler,
}))
jest.mock('@/lib/db', () => ({ db: { query: jest.fn(), transaction: jest.fn() } }))
jest.mock('@/lib/subscription/subscriptionEngine', () => ({
  checkPointsLimit: jest.fn(async () => ({ allowed: true })),
}))
import { checkPointsLimit } from '@/lib/subscription/subscriptionEngine'
jest.mock('@/lib/auth/ownership', () => ({
  requireProjectOwnership: jest.fn(),
  requireProjectReadAccess: jest.fn(),
}))

const mockDb = db.query as jest.Mock
const mockOwnership = requireProjectOwnership as jest.Mock
const mockReadAccess = requireProjectReadAccess as jest.Mock
const invoke = () => {
  const handler = GET as unknown as (
    request: NextRequest,
    context: { params: { id: string }; userId: string },
  ) => Promise<NextResponse>
  return handler(
    new NextRequest('http://localhost/api/project/project-1/points'),
    { params: { id: 'project-1' }, userId: 'alice' },
  )
}

beforeEach(() => {
  mockDb.mockReset()
  mockOwnership.mockReset().mockResolvedValue({ ok: true, projectUserId: 'alice' })
  mockReadAccess.mockReset().mockResolvedValue({ ok: true, projectUserId: 'alice' })
})

test('returns the declared project CRS from the canonical reference-system record', async () => {
  mockDb.mockResolvedValueOnce({ rows: [] })
  mockDb.mockResolvedValueOnce({ rows: [{ horizontal_crs: 'EPSG:21036' }] })

  const response = await invoke()
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    meta: { project_crs: { horizontal_crs: 'EPSG:21036' } },
  })
  expect(mockDb).toHaveBeenNthCalledWith(2, expect.stringContaining('FROM project_reference_systems'), ['project-1'])
  expect(mockDb).toHaveBeenNthCalledWith(1, expect.stringContaining('AND deleted_at IS NULL'), ['project-1'])
  expect(response.headers.get('cache-control')).toBe('private, no-store')
})

test('returns a missing declaration as null instead of consulting legacy CRS defaults', async () => {
  mockDb.mockResolvedValueOnce({ rows: [] })
  mockDb.mockResolvedValueOnce({ rows: [] })

  const response = await invoke()
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ meta: { project_crs: null } })
  expect(mockDb).toHaveBeenNthCalledWith(
    2,
    expect.not.stringContaining('FROM projects'),
    ['project-1'],
  )
})

test.each([
  { horizontalCrs: 'EPSG:' + 21037, verticalDatum: 'Current benchmark' },
  { horizontalCrs: 'EPSG:' + 32737, verticalDatum: 'Superseded benchmark' },
])('rejects a reference change before any point write (%o)', async expectedReference => {
  const query = jest.fn()
    .mockResolvedValueOnce({ rows: [{ user_id: 'alice' }] })
    .mockResolvedValueOnce({ rows: [{ horizontal_crs: 'EPSG:' + 32737, horizontal_name: 'Synthetic grid', datum_name: 'WGS84', units: 'metres', zone: 37, hemisphere: 'S', distance_mode: 'grid', coordinate_precision: 3, vertical_datum: 'Current benchmark' }] })
  jest.mocked(db.transaction).mockImplementation(operation => operation({ query } as never))
  const request = new NextRequest('http://localhost/api/project/project-1/points', { method: 'POST' })
  const body = { pointName: 'CREW-A-024', easting: 500000, northing: 9850000, elevation: 0, expectedReference }
  await expect(POST(request, { params: { id: 'project-1' }, userId: 'alice', body } as never)).rejects.toMatchObject({ code: 'POINT_REFERENCE_CHANGED' })
  expect(query).toHaveBeenCalledTimes(2)
})

test('rejects with PLAN_POINTS_LIMIT before any point write when the plan allowance is full', async () => {
  jest.mocked(checkPointsLimit).mockResolvedValueOnce({
    allowed: false,
    reason: 'Point limit reached (50/50) for this project',
    upgradeTo: 'pro',
  })
  const query = jest.fn()
    .mockResolvedValueOnce({ rows: [{ user_id: 'alice' }] })
    .mockResolvedValueOnce({ rows: [{ horizontal_crs: 'EPSG:' + 32737, horizontal_name: 'Synthetic grid', datum_name: 'WGS84', units: 'metres', zone: 37, hemisphere: 'S', distance_mode: 'grid', coordinate_precision: 3, vertical_datum: 'Current benchmark' }] })
    .mockResolvedValueOnce({ rows: [], rowCount: 0 })
  jest.mocked(db.transaction).mockImplementation(operation => operation({ query } as never))
  const request = new NextRequest('http://localhost/api/project/project-1/points', { method: 'POST' })
  const body = { pointName: 'CREW-A-024', easting: 500000, northing: 9850000, elevation: 0 }
  await expect(POST(request, { params: { id: 'project-1' }, userId: 'alice', body } as never)).rejects.toMatchObject({ code: 'PLAN_POINTS_LIMIT' })
  expect(query).toHaveBeenCalledTimes(3)
  expect(query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO survey_points'))).toBe(false)
})
