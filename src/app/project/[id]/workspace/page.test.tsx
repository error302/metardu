import { render, screen } from '@testing-library/react'
import ProjectWorkspacePage from './page'

jest.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`)
  },
}))

jest.mock('@/lib/auth/session', () => ({
  getAuthUser: jest.fn(async () => ({ id: 'owner-1' })),
}))

interface Builder {
  select: () => Builder
  eq: () => Builder
  limit: () => Builder
  single: jest.Mock
}
const builder: Builder = {
  select: jest.fn(() => builder),
  eq: jest.fn(() => builder),
  limit: jest.fn(() => builder),
  single: jest.fn(),
}
const from = jest.fn(() => builder)

jest.mock('@/lib/api-client/server', () => ({
  createClient: jest.fn(async () => ({
    projectRole: jest.fn(async () => 'surveyor'),
    from,
  })),
}))

jest.mock('../ProjectWorkspaceClient', () => ({
  __esModule: true,
  default: () => <div data-testid="workspace-client" />,
}))

const projectId = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  jest.clearAllMocks()
  builder.single.mockResolvedValue({
    data: {
      id: projectId,
      user_id: 'owner-1',
      name: 'QA workspace project',
      survey_type: 'soil_profile',
      project_type: 'small',
      location: null,
      datum: null,
      utm_zone: null,
      hemisphere: null,
      workflow_step: 1,
      workflow_max_unlocked: 1,
      boundary_data: null,
    },
    error: null,
  })
})

test('an unresolved survey type renders the shared gate instead of a defaulted workspace', async () => {
  render(await ProjectWorkspacePage({
    params: Promise.resolve({ id: projectId }),
    searchParams: Promise.resolve({}),
  }))

  expect(screen.getByText(/survey type could not be interpreted/i)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /project settings/i })).toHaveAttribute('href', `/project/${projectId}/settings`)
  expect(screen.queryByTestId('workspace-client')).not.toBeInTheDocument()
})
