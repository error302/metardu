/**
 * Road design workflow page (SW-004).
 *
 * The checklist is device review notes scoped to account + project +
 * reference hash — never computed/approval evidence, and never written to
 * the old generic unscoped localStorage key.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import RoadDesignWorkflowPage from './page'

type MockSessionResult = { data: { user: { id: string } } | null; status: 'authenticated' | 'unauthenticated' | 'loading' }
const mockUseSession = jest.fn<MockSessionResult, []>()
jest.mock('next-auth/react', () => ({
  useSession: (): MockSessionResult => mockUseSession(),
}))

jest.mock('@/components/field/ProjectPicker', () => ({
  ProjectPicker: ({ onPick }: { onPick: (id: string) => void }) => (
    <button type="button" onClick={() => onPick('project-1')}>Pick project</button>
  ),
}))

const REFERENCE_HASH = 'a'.repeat(64)
const SCOPED_KEY = `metardu:road-review:v1:user-1:project-1:${REFERENCE_HASH}`

beforeEach(() => {
  localStorage.clear()
  jest.clearAllMocks()
  mockUseSession.mockReturnValue({ data: { user: { id: 'user-1' } }, status: 'authenticated' })
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ data: { referenceHash: REFERENCE_HASH } }),
  })) as unknown as typeof fetch
})

afterEach(() => {
  jest.restoreAllMocks()
})

it('requires a project before any review notes can be recorded', async () => {
  render(<RoadDesignWorkflowPage />)
  fireEvent.click(screen.getByRole('button', { name: 'Pick project' }))

  expect(await screen.findByText(/Horizontal Alignment/)).toBeTruthy()
  expect(screen.getByText(/review notes do not establish/i)).toBeTruthy()
  expect(screen.queryByText(/steps complete/i)).toBeNull()
})

it('records notes only under the account+project+reference scoped key', async () => {
  render(<RoadDesignWorkflowPage />)
  fireEvent.click(screen.getByRole('button', { name: 'Pick project' }))
  await screen.findByText(/Horizontal Alignment/)

  fireEvent.click(screen.getByLabelText('Mark Horizontal Alignment as reviewed'))

  await waitFor(() => {
    expect(localStorage.getItem(SCOPED_KEY)).toBeTruthy()
  })
  expect(JSON.parse(localStorage.getItem(SCOPED_KEY) ?? '{}')).toEqual({ version: 1, reviewed: ['horizontal'] })
  expect(localStorage.getItem('metardu_road_pipeline')).toBeNull()
  await waitFor(() => {
    expect(screen.getByText(/1 of 6 review notes checked/)).toBeTruthy()
  })
})

it('loads previously saved scoped notes for the same account, project and reference', async () => {
  localStorage.setItem(SCOPED_KEY, JSON.stringify({ version: 1, reviewed: ['vertical'] }))
  render(<RoadDesignWorkflowPage />)
  fireEvent.click(screen.getByRole('button', { name: 'Pick project' }))

  await waitFor(() => {
    expect(screen.getByText(/1 of 6 review notes checked/)).toBeTruthy()
  })
  expect(screen.getByLabelText('Mark Vertical Alignment as reviewed')).toHaveAttribute('aria-pressed', 'true')
})

it('shows a sign-in prompt instead of the checklist when unauthenticated', () => {
  mockUseSession.mockReturnValue({ data: null, status: 'unauthenticated' })
  render(<RoadDesignWorkflowPage />)
  expect(screen.getByText(/Sign in/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Pick project' })).toBeNull()
})
