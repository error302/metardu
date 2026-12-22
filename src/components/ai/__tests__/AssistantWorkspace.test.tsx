import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import AssistantWorkspace from '../AssistantWorkspace'
import { buildDeterministicProposal } from '@/lib/assistant/deterministicPlanner'
import {
  appendAssistantAudit,
  approvePlanStep,
  createAssistantPlan,
  executeAssistantPlan,
  revalidateSubmittedPlan,
} from '@/lib/assistant/planner'
import { deterministicProvider } from '@/lib/assistant/providers'
import { listToolDescriptors } from '@/lib/assistant/toolRegistry'
import type { AssistantPlan, ProjectContext } from '@/lib/assistant/types'

const project: ProjectContext = {
  id: '00000000-0000-4000-8000-000000000010',
  name: 'Synthetic parcel survey',
  surveyType: 'cadastral',
  location: 'Nakuru',
  crs: 'EPSG:32637',
  clientName: 'Test client',
  surveyorName: 'Test surveyor',
}

const mockFetch = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit?]>()
const saveReportDraft = jest.fn(async () => ({ id: 'report-1', reportNumber: 'MD-ASSIST-UI' }))

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response
}

async function handlePlan(payload: { request: string; projectId?: string | null }): Promise<Response> {
  const selected = payload.projectId ? project : null
  const proposal = buildDeterministicProposal({ request: payload.request, project: selected })
  const plan = createAssistantPlan({
    request: payload.request,
    project: selected,
    proposal,
    providerId: proposal.providerId,
    providerLabel: deterministicProvider.label,
    actor: 'surveyor@example.test',
  })
  return jsonResponse({ plan })
}

async function handleExecute(payload: { plan: AssistantPlan; approvals: Array<{ stepId: string; approver: string }> }): Promise<Response> {
  const selected = payload.plan.projectId === project.id ? project : null
  let plan = revalidateSubmittedPlan(payload.plan, selected)
  for (const approval of payload.approvals) {
    plan = approvePlanStep({ plan, stepId: approval.stepId, approver: approval.approver, actor: 'surveyor@example.test' })
  }
  const executed = await executeAssistantPlan(plan, {
    actor: 'surveyor@example.test',
    userId: '00000000-0000-4000-8000-000000000001',
    project: selected,
    saveReportDraft,
  })
  const next = executed.plan
  next.answer = await deterministicProvider.composeAnswer({ request: next.request, project: selected, plan: next })
  appendAssistantAudit(next, 'plan_completed', 'surveyor@example.test', 'UI test completion')
  return jsonResponse({
    plan: next,
    executedStepIds: executed.executedStepIds,
    awaitingApprovalStepIds: executed.awaitingApprovalStepIds,
    failedStepIds: executed.failedStepIds,
  })
}

beforeEach(() => {
  saveReportDraft.mockClear()
  mockFetch.mockReset()
  mockFetch.mockImplementation(async (url, init) => {
    if (String(url) !== '/api/ai/assistant') return jsonResponse({ error: 'Unexpected request' }, 404)
    if (!init || init.method === 'GET' || !init.method) {
      return jsonResponse({
        projects: [project],
        tools: listToolDescriptors(),
        providers: [{ id: 'deterministic', label: deterministicProvider.label, kind: 'deterministic', available: true, note: 'Local' }],
      })
    }
    const payload = JSON.parse(String(init.body)) as { action: string; request?: string; projectId?: string | null; plan?: AssistantPlan; approvals?: Array<{ stepId: string; approver: string }> }
    if (payload.action === 'plan') return handlePlan({ request: payload.request ?? '', projectId: payload.projectId })
    if (payload.action === 'execute') {
      return handleExecute({ plan: payload.plan as AssistantPlan, approvals: payload.approvals ?? [] })
    }
    return jsonResponse({ error: 'Unknown action' }, 400)
  })
  global.fetch = mockFetch as unknown as typeof fetch
})

test('write steps stay blocked until the user checks approval and enters an approver', async () => {
  render(<AssistantWorkspace />)
  const projectSelect = await screen.findByLabelText('Project (optional)')
  fireEvent.change(projectSelect, { target: { value: project.id } })
  fireEvent.click(screen.getByRole('button', { name: 'Report draft (needs approval)' }))
  fireEvent.click(screen.getByRole('button', { name: 'Build plan for review' }))

  expect(await screen.findByText('step-2 · Save report draft')).toBeInTheDocument()
  expect(screen.getByText(/Typed tool registry/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Run plan' })).toBeEnabled()

  fireEvent.click(screen.getByRole('button', { name: 'Run plan' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/awaiting approval/i)
  expect(saveReportDraft).not.toHaveBeenCalled()

  fireEvent.click(screen.getByLabelText(/I approve this write step/))
  fireEvent.change(screen.getByLabelText(/Approver name for checked write steps/), { target: { value: 'A. Surveyor' } })
  fireEvent.click(screen.getByRole('button', { name: 'Run plan' }))

  await waitFor(() => expect(saveReportDraft).toHaveBeenCalledTimes(1))
  expect(await screen.findByText(/Assistant answer/)).toBeInTheDocument()
  expect(screen.getByText(/step_approved/)).toBeInTheDocument()
  const executeCall = mockFetch.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init?.body)) as { action: string; approvals?: Array<{ stepId: string; approver: string }> })
    .find((payload) => payload.action === 'execute' && (payload.approvals?.length ?? 0) > 0)
  expect(executeCall?.approvals).toEqual([{ stepId: 'step-2', approver: 'A. Surveyor' }])
})

test('deed example runs without a project and shows extracted calls, warnings and legal notice', async () => {
  render(<AssistantWorkspace />)
  await screen.findByLabelText('Project (optional)')
  fireEvent.click(screen.getByRole('button', { name: 'Interpret a deed' }))
  expect((screen.getByLabelText('Request') as HTMLTextAreaElement).value).toContain('LR No. 209/1234')
  fireEvent.click(screen.getByRole('button', { name: 'Build plan for review' }))

  expect(await screen.findByText('step-1 · Deed text interpretation')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Run plan' }))

  expect(await screen.findByText('Deed interpretation (deterministic extraction)')).toBeInTheDocument()
  expect(screen.getAllByText(/not a legal interpretation, title opinion/).length).toBeGreaterThan(0)
  expect(screen.getAllByText(/LR No\. 209\/1234/).length).toBeGreaterThan(0)
  expect(screen.getAllByText(/1200\.0/).length).toBeGreaterThan(0)
  expect(screen.getAllByText(/step-1 · deed\.interpret/).length).toBeGreaterThan(0)
  expect(saveReportDraft).not.toHaveBeenCalled()
})
