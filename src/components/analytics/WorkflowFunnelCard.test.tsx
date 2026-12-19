import { render, screen } from '@testing-library/react'
import WorkflowFunnelCard from './WorkflowFunnelCard'
const originalFetch = global.fetch
const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>()
const response = (body: unknown) => ({ ok: true, json: async () => body }) as Response
beforeEach(() => { fetchMock.mockReset(); global.fetch = fetchMock })
afterEach(() => { global.fetch = originalFetch })

test('shows ordered completion counts for the selected period', async () => {
  fetchMock.mockResolvedValue(response({
    days: 7,
    steps: [
      { event: 'project_created', label: 'Projects created', count: 2 },
      { event: 'point_import_completed', label: 'Point imports confirmed', count: 1 },
      { event: 'computation_completed', label: 'Computations completed', count: 0 },
      { event: 'export_succeeded', label: 'Exports downloaded', count: 0 },
      { event: 'client_package_prepared', label: 'Client packages prepared', count: 0 },
      { event: 'client_package_email_sent', label: 'Client package emails sent', count: 0 },
    ],
  }))
  render(<WorkflowFunnelCard period="7d" />)
  expect(await screen.findByText('Projects created')).toBeInTheDocument()
  expect(screen.getByText('2')).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledWith('/api/analytics/funnel?days=7', expect.anything())
  const [, init] = fetchMock.mock.calls[0]
  expect(init?.signal).toBeInstanceOf(AbortSignal)
})

test('shows an honest empty state when every completion count is zero', async () => {
  fetchMock.mockResolvedValue(response({
    days: 30,
    steps: ['project_created', 'point_import_completed', 'computation_completed', 'export_succeeded', 'client_package_prepared', 'client_package_email_sent']
      .map(event => ({ event, label: event, count: 0 })),
  }))
  render(<WorkflowFunnelCard period="30d" />)
  expect(await screen.findByText('No completed workflow steps in this period.')).toBeInTheDocument()
})

test('shows an unavailable message without replacing it with zeroes', async () => {
  fetchMock.mockResolvedValue({ ok: false } as Response)
  render(<WorkflowFunnelCard period="30d" />)
  expect(await screen.findByText('Workflow completions are unavailable right now.')).toBeInTheDocument()
})
