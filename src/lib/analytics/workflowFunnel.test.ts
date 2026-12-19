// Task 5 (2026-12-18-tool-registry-measurement): shared workflow event
// contract. Pins the ordered funnel steps, the supported readout periods, and
// the exact property payloads the typed helpers forward through the existing
// production/authenticated trackEvent() transport.
import { WORKFLOW_FUNNEL_PERIODS, WORKFLOW_FUNNEL_STEPS } from './workflowFunnel'
import {
  trackClientPackageEmailSent,
  trackClientPackagePrepared,
  trackComputationCompleted,
  trackExportSucceeded,
  trackPointImportCompleted,
  trackProjectCreated,
} from './events'

// Shape of the trackEvent request body the transport posts to the analytics
// ingest endpoint; used to un-any the JSON.parse of each recorded call.
type TrackPayload = { event: string; properties: Record<string, unknown> }

test('workflow steps are ordered, unique, and limited to supported periods', () => {
  expect(WORKFLOW_FUNNEL_STEPS.map(step => step.event)).toEqual([
    'project_created', 'point_import_completed', 'computation_completed',
    'export_succeeded', 'client_package_prepared', 'client_package_email_sent',
  ])
  expect(new Set(WORKFLOW_FUNNEL_STEPS.map(step => step.event)).size).toBe(WORKFLOW_FUNNEL_STEPS.length)
  expect(WORKFLOW_FUNNEL_PERIODS).toEqual([7, 30, 90, 365])
})

test('the preserved trackEvent transport stays production-only', async () => {
  const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>()
  fetchMock.mockResolvedValue({ ok: true } as Response)
  const originalFetch = global.fetch
  global.fetch = fetchMock
  try {
    await trackProjectCreated('small', 'synthetic-project')
    expect(fetchMock).not.toHaveBeenCalled()
  } finally {
    global.fetch = originalFetch
  }
})

test('workflow helpers forward exact payloads through trackEvent', async () => {
  const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>()
  fetchMock.mockResolvedValue({ ok: true } as Response)
  const originalFetch = global.fetch
  global.fetch = fetchMock
  // Simulate the exact browser conditions the real transport requires: a
  // production build gate plus an authenticated session cookie.
  document.cookie = 'next-auth.session-token=contract-test'
  const previousEnv = process.env.NODE_ENV
  // Same Object.assign pattern as src/lib/security/__tests__/csp.test.ts:
  // process.env.NODE_ENV is typed read-only, so direct assignment fails typecheck.
  Object.assign(process.env, { NODE_ENV: 'production' })
  try {
    await trackProjectCreated('small', 'synthetic-project')
    await trackProjectCreated('small')
    await trackPointImportCompleted({ projectId: 'p1', format: 'csv', rows: 2 })
    await trackComputationCompleted({ tool: 'traverse', method: 'bowditch', stations: 4 })
    await trackExportSucceeded({ projectId: 'p1', format: 'pdf', mode: 'final' })
    await trackClientPackagePrepared('p1')
    await trackClientPackageEmailSent('p1')

    expect(fetchMock).toHaveBeenCalledTimes(7)
    const payloads = fetchMock.mock.calls.map(call =>
      JSON.parse((call[1] as RequestInit).body as string) as TrackPayload
    )
    expect(payloads.map(payload => payload.event)).toEqual([
      'project_created', 'project_created', 'point_import_completed',
      'computation_completed', 'export_succeeded',
      'client_package_prepared', 'client_package_email_sent',
    ])
    // Spec allows exactly: projectType and (optional) projectId.
    expect(payloads[0].properties).toEqual({ projectType: 'small', projectId: 'synthetic-project' })
    // The projectId key must be absent, not undefined, when no id exists.
    expect(Object.keys(payloads[1].properties)).toEqual(['projectType'])
    expect(payloads[2].properties).toEqual({ projectId: 'p1', format: 'csv', rows: 2 })
    expect(payloads[3].properties).toEqual({ tool: 'traverse', method: 'bowditch', stations: 4 })
    expect(payloads[4].properties).toEqual({ projectId: 'p1', format: 'pdf', mode: 'final' })
    expect(payloads[5].properties).toEqual({ projectId: 'p1' })
    expect(payloads[6].properties).toEqual({ projectId: 'p1' })
  } finally {
    Object.assign(process.env, { NODE_ENV: previousEnv })
    global.fetch = originalFetch
  }
})
