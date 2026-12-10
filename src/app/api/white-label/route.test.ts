/** @jest-environment node */
import { NextRequest } from 'next/server'
import { PUT, POST } from './route'
import { db } from '@/lib/db'
import { checkFeatureAccess } from '@/lib/subscription/subscriptionEngine'

jest.mock('@/lib/db', () => ({
  db: {
    query: jest.fn(async () => ({
      rows: [{
        id: 'wl1', user_id: 'u1', enabled: true, organization_name: 'Acme Surveys',
        logo_url: null, favicon_url: null, primary_color: '#112233', custom_css: null,
        custom_domain: null, email_footer: null, logo_file_key: null, favicon_file_key: null,
        created_at: new Date(0), updated_at: new Date(0),
      }],
    })),
  },
}))
jest.mock('@/lib/subscription/subscriptionEngine', () => ({ checkFeatureAccess: jest.fn() }))
jest.mock('@/lib/apiHandler', () => ({
  apiHandler: (_options: unknown, handler: (req: NextRequest, context: unknown) => unknown) =>
    async (req: NextRequest) => handler(req, {
      userId: 'u1',
      session: { user: { email: 'crew@example.com' } },
      body: req.method === 'PUT' ? await req.json() as unknown : {},
      params: {},
    }),
}))

const mockQuery = jest.mocked(db.query)
const mockAccess = jest.mocked(checkFeatureAccess)

function putRequest() {
  return new NextRequest('http://localhost/api/white-label', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: true, organizationName: 'Acme Surveys' }),
  })
}

beforeEach(() => { jest.clearAllMocks() })

it('denies config saves without the white_label entitlement and writes nothing', async () => {
  mockAccess.mockResolvedValue({ allowed: false, reason: 'white_label requires a higher plan', upgradeTo: 'firm' })
  const res = await PUT(putRequest())
  expect(res.status).toBe(403)
  expect(mockQuery).not.toHaveBeenCalled()
})

it('denies uploads without the white_label entitlement', async () => {
  mockAccess.mockResolvedValue({ allowed: false, reason: 'white_label requires a higher plan', upgradeTo: 'firm' })
  const res = await POST(new NextRequest('http://localhost/api/white-label', { method: 'POST' }))
  expect(res.status).toBe(403)
  expect(mockAccess).toHaveBeenCalledWith('u1', 'white_label', 'crew@example.com')
})

it('allows config saves with the entitlement', async () => {
  mockAccess.mockResolvedValue({ allowed: true })
  const res = await PUT(putRequest())
  expect(res.status).toBe(200)
  expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO white_label_configs'), expect.any(Array))
})
