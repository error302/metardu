import { render, screen } from '@testing-library/react'
import SubmissionPage from './page'
import { loadProjectWorkflowEvidence } from '@/lib/workflows/projectWorkflowEvidence'
import type { ProjectWorkflowData } from '@/lib/workflows/projectWorkflowEngine'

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
  then: (resolve: (value: { data: unknown[] }) => unknown) => unknown
}
const builder: Builder = {
  select: jest.fn(() => builder),
  eq: jest.fn(() => builder),
  limit: jest.fn(() => builder),
  single: jest.fn(),
  then: (resolve: (value: { data: unknown[] }) => unknown) => resolve({ data: [] }),
}
const from = jest.fn(() => builder)

jest.mock('@/lib/api-client/server', () => ({
  createClient: jest.fn(async () => ({ from })),
}))

jest.mock('@/lib/workflows/projectWorkflowEvidence', () => ({
  loadProjectWorkflowEvidence: jest.fn(),
}))

jest.mock('./SubmissionClient', () => ({
  __esModule: true,
  default: ({ project }: { project: { survey_type: string } }) => (
    <div data-testid="submission-client">Submission controls for {project.survey_type}</div>
  ),
}))

const projectId = '11111111-1111-4111-8111-111111111111'

function workflowData(overrides: Partial<ProjectWorkflowData> = {}): ProjectWorkflowData {
  return {
    id: projectId,
    name: 'QA submission project',
    surveyType: 'engineering',
    location: 'Nairobi',
    utmZone: 37,
    hemisphere: 'S',
    currentStep: 4,
    maxUnlocked: 4,
    pointCount: 10,
    fieldbookEntryCount: 4,
    hasComputationResults: true,
    toleranceCheckPassed: true,
    toleranceAcknowledged: false,
    hasDeedPlan: true,
    hasSubmissionPackage: false,
    ...overrides,
  }
}

function loadedEvidence(overrides: Partial<ProjectWorkflowData> = {}) {
  return {
    data: workflowData(overrides),
    quality: { kind: 'quality_check' as const, checkId: 'check-1', status: 'pass' as const, score: '99.5', fingerprint: 'a'.repeat(64) },
    reviewOutcome: null,
    workflowStep: 6,
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  builder.single.mockResolvedValue({ data: { id: projectId, name: 'QA submission project', survey_type: 'engineering' } })
  jest.mocked(loadProjectWorkflowEvidence).mockResolvedValue(loadedEvidence())
})

test('an unresolved survey type renders the shared gate before evidence or submission controls load', async () => {
  builder.single.mockResolvedValue({ data: { id: projectId, name: 'QA submission project', survey_type: 'soil_profile' } })

  render(await SubmissionPage({ params: Promise.resolve({ id: projectId }) }))

  expect(screen.getByText(/survey type could not be interpreted/i)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /project settings/i })).toHaveAttribute('href', `/project/${projectId}/settings`)
  expect(loadProjectWorkflowEvidence).not.toHaveBeenCalled()
  expect(screen.queryByTestId('submission-client')).not.toBeInTheDocument()
})

test('submission admission blocks direct access until the submission entry evidence is complete', async () => {
  jest.mocked(loadProjectWorkflowEvidence).mockResolvedValue(loadedEvidence({ hasDeedPlan: false }))

  render(await SubmissionPage({ params: Promise.resolve({ id: projectId }) }))

  expect(screen.getByText(/submission is not available yet/i)).toBeInTheDocument()
  expect(screen.getByText(/generate a deed plan before assembling the submission package/i)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /return to workspace/i })).toHaveAttribute('href', `/project/${projectId}/workspace?step=4`)
  expect(screen.queryByTestId('submission-client')).not.toBeInTheDocument()
  expect(from).not.toHaveBeenCalledWith('submission_documents')
})

test('complete evidence admits the submission client with the resolved survey type', async () => {
  render(await SubmissionPage({ params: Promise.resolve({ id: projectId }) }))

  expect(screen.getByTestId('submission-client')).toHaveTextContent('Submission controls for engineering')
  expect(loadProjectWorkflowEvidence).toHaveBeenCalledWith(projectId)
})
