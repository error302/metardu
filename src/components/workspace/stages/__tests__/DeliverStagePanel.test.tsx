import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import DeliverStagePanel from '../DeliverStagePanel'

jest.mock('@/components/workspace/FormC22Generator', () => ({ __esModule: true, default: () => null }))
const originalFetch = global.fetch
const mockFetch = jest.fn<Promise<Response>, Parameters<typeof fetch>>()
const document = { id: 'd1', project_id: 'p1', document_type: 'deed_plan', title: 'Synthetic retained plan', source_revision: 'source-r4', current_revision: 2, status: 'APPROVED' }
const response = (body: unknown) => ({ ok: true, json: async () => body }) as Response
beforeEach(() => { mockFetch.mockReset(); global.fetch = mockFetch })
afterEach(() => { global.fetch = originalFetch })

test('does not claim an empty register or known approval before the first read completes', () => {
  mockFetch.mockReturnValue(new Promise(() => {}))
  render(<DeliverStagePanel projectId="p1" projectName="Synthetic survey" />)
  expect(screen.getByRole('status')).toHaveTextContent('Loading document register')
  expect(screen.queryByText(/Nothing issued yet/)).not.toBeInTheDocument()
  expect(screen.getByText('APPROVAL NOT CONFIRMED')).toBeInTheDocument()
})

test.each([{}, { data: { deliverables: null } }, { data: { deliverables: [{ ...document, project_id: 'p2' }] } }])('malformed or foreign records remain unavailable (%j)', async payload => {
  mockFetch.mockResolvedValue(response(payload))
  render(<DeliverStagePanel projectId="p1" projectName="Synthetic survey" />)
  await act(async () => {})
  expect(screen.getByRole('alert')).toHaveTextContent('Document register could not be loaded')
  expect(screen.queryByText(/Nothing issued yet/)).not.toBeInTheDocument()
})

test('preserves confirmed records after a failed refresh and allows retry', async () => {
  mockFetch.mockResolvedValueOnce(response({ data: { deliverables: [document] } })).mockRejectedValueOnce(new Error('Synthetic offline')).mockResolvedValueOnce(response({ data: { deliverables: [] } }))
  render(<DeliverStagePanel projectId="p1" projectName="Synthetic survey" />)
  await act(async () => {})
  expect(screen.getByText(/Synthetic retained plan/)).toBeInTheDocument()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Refresh document register' })) })
  expect(screen.getByRole('alert')).toBeInTheDocument()
  expect(screen.getByText(/Synthetic retained plan/)).toBeInTheDocument()
  expect(screen.getByText('APPROVAL NOT CONFIRMED')).toBeInTheDocument()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry document register' })) })
  expect(screen.getByText(/Nothing issued yet/)).toBeInTheDocument()
})

test('a project switch hides old records and aborts its read', async () => {
  let finish!: (value: Response) => void
  mockFetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValueOnce(response({ data: { deliverables: [] } }))
  const view = render(<DeliverStagePanel projectId="p1" projectName="First survey" />)
  const signal = mockFetch.mock.calls[0][1]?.signal
  view.rerender(<DeliverStagePanel projectId="p2" projectName="Second survey" />)
  await act(async () => { finish(response({ data: { deliverables: [document] } })) })
  expect(signal?.aborted).toBe(true)
  expect(screen.queryByText(/Synthetic retained plan/)).not.toBeInTheDocument()
  expect(screen.getByText(/Nothing issued yet/)).toBeInTheDocument()
})

const clientPackage = { data: { url: 'https://metardu.test/api/public/client-package/abc.def', expiresAt: '2026-12-08T00:00:00.000Z', ref: 'PKG-1' } }

test('a prepared client package is shared by email and WhatsApp with its 7-day honesty intact', async () => {
  mockFetch.mockResolvedValueOnce(response({ data: { deliverables: [document] } })).mockResolvedValueOnce(response(clientPackage)).mockResolvedValueOnce(response({ data: { sent: true, recipient: 'client@example.test' } }))
  Object.assign(navigator, { clipboard: { writeText: jest.fn(async () => undefined) } })
  render(<DeliverStagePanel projectId="p1" projectName="Synthetic survey" />)
  await act(async () => {})

  fireEvent.click(screen.getByRole('button', { name: /Prepare client package/ }))
  expect(await screen.findByText(/link expires 2026-12-08/)).toBeInTheDocument()
  expect(screen.getByText(/computed draft unless its plan shows APPROVED/)).toBeInTheDocument()
  expect(screen.getByText(/PKG-1/)).toBeInTheDocument()

  const whatsapp = screen.getByRole('link', { name: 'Share on WhatsApp' })
  expect(whatsapp).toHaveAttribute('href', expect.stringContaining('https://wa.me/?text='))
  expect(decodeURIComponent(whatsapp.getAttribute('href') ?? '')).toContain('https://metardu.test/api/public/client-package/abc.def')

  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
  expect(await screen.findByText('Link copied.')).toBeInTheDocument()

  fireEvent.change(screen.getByLabelText('Client email address'), { target: { value: 'client@example.test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send by email' }))
  expect(await screen.findByText(/Sent to client@example\.test/)).toBeInTheDocument()
  const emailCall = mockFetch.mock.calls.find(([input]) => String(input).endsWith('/client-package/email'))
  expect(emailCall).toBeDefined()
  expect(JSON.parse(String(emailCall?.[1]?.body))).toEqual({ recipient: 'client@example.test', token: 'abc.def' })
})

test('a QA-blocked package is refused with its blockers instead of a silent link', async () => {
  mockFetch.mockResolvedValueOnce(response({ data: { deliverables: [document] } })).mockResolvedValueOnce({
    ok: false,
    status: 422,
    json: async () => ({ error: 'The package cannot be issued to a client until the QA blockers are resolved.', blockers: ['Traverse does not close.'] }),
  } as unknown as Response)
  render(<DeliverStagePanel projectId="p1" projectName="Synthetic survey" />)
  await act(async () => {})

  fireEvent.click(screen.getByRole('button', { name: /Prepare client package/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/QA blockers are resolved\. Blockers: Traverse does not close\./)
  expect(screen.queryByText(/Share on WhatsApp/)).not.toBeInTheDocument()
})

test('an email send that the mail service refuses keeps the link usable instead of losing it', async () => {
  mockFetch.mockResolvedValueOnce(response({ data: { deliverables: [document] } })).mockResolvedValueOnce(response(clientPackage)).mockResolvedValueOnce({ ok: false, status: 502, json: async () => ({ error: 'The email service is not available right now. The link itself is still valid — copy it and send it directly, or retry later.' }) } as unknown as Response)
  render(<DeliverStagePanel projectId="p1" projectName="Synthetic survey" />)
  await act(async () => {})

  fireEvent.click(screen.getByRole('button', { name: /Prepare client package/ }))
  fireEvent.change(await screen.findByLabelText('Client email address'), { target: { value: 'client@example.test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send by email' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/link itself is still valid/)
  expect(screen.getByRole('link', { name: 'Share on WhatsApp' })).toBeInTheDocument()
})

// ─── SW-006: a blocked export explains itself and keeps a draft available ───

const blockedExport = {
  ok: false,
  status: 409,
  json: async () => ({
    error: 'This export is blocked until the current evidence passes every required gate.',
    code: 'EXPORT_NOT_READY',
    blockers: [
      { id: 'quality_not_passed', message: 'The current quality evidence could not be established.' },
      { id: 'review_outcome_missing', message: 'No review decision is recorded against the current evidence.' },
    ],
  }),
} as unknown as Response

beforeEach(() => {
  Object.assign(window.URL, {
    createObjectURL: jest.fn(() => 'blob:synthetic'),
    revokeObjectURL: jest.fn(),
  })
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
})

afterEach(() => {
  jest.restoreAllMocks()
})

test('a blocked export names the blockers instead of failing silently', async () => {
  mockFetch.mockResolvedValueOnce(response({ data: { deliverables: [] } })).mockResolvedValueOnce(blockedExport)
  render(<DeliverStagePanel projectId="p1" projectName="Synthetic survey" />)
  await act(async () => {})

  fireEvent.click(screen.getByRole('button', { name: /AutoCAD DXF/ }))
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(/blocked until the current evidence passes/)
  expect(alert).toHaveTextContent('The current quality evidence could not be established.')
  expect(alert).toHaveTextContent('No review decision is recorded against the current evidence.')
  expect(mockFetch.mock.calls.some(([url]) => String(url).includes('format=dxf') && !String(url).includes('draft=1'))).toBe(true)
})

test('a blocked export still offers a watermarked draft working copy', async () => {
  mockFetch
    .mockResolvedValueOnce(response({ data: { deliverables: [] } }))
    .mockResolvedValueOnce(blockedExport)
    .mockResolvedValueOnce(new Response('DRAFT CONTENT', { status: 200 }))
  render(<DeliverStagePanel projectId="p1" projectName="Synthetic survey" />)
  await act(async () => {})

  fireEvent.click(screen.getByRole('button', { name: /AutoCAD DXF/ }))
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: /Download draft working copy/ }))

  await waitFor(() => {
    expect(mockFetch.mock.calls.some(([url]) => String(url).includes('format=dxf&draft=1'))).toBe(true)
  })
  // A draft is a working copy: it is never entered in the document register.
  expect(mockFetch.mock.calls.some(([url]) => String(url).includes('/deliverables'))).toBe(true)
})

test('a blocked coordinate schedule offers no draft it cannot watermark', async () => {
  mockFetch.mockResolvedValueOnce(response({ data: { deliverables: [] } })).mockResolvedValueOnce(blockedExport)
  render(<DeliverStagePanel projectId="p1" projectName="Synthetic survey" />)
  await act(async () => {})

  fireEvent.click(screen.getByRole('button', { name: /Coordinates CSV/ }))
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(/cannot carry an in-file draft watermark/)
  expect(screen.queryByRole('button', { name: /Download draft working copy/ })).not.toBeInTheDocument()
})
