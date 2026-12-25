/** @jest-environment node */
import { interpretDeed } from '../deedInterpretation'
import { buildDeterministicProposal } from '../deterministicPlanner'
import {
  appendAssistantAudit,
  approvePlanStep,
  createAssistantPlan,
  executeAssistantPlan,
  PlanValidationError,
  revalidateSubmittedPlan,
} from '../planner'
import {
  composeDeterministicAnswer,
  createLocalLlmProvider,
  createNvidiaProvider,
  deterministicProvider,
  proposePlanWithProvider,
} from '../providers'
import { getSurveyTool, listToolDescriptors } from '../toolRegistry'
import type { AssistantPlan, ProjectContext } from '../types'

const sampleDeed =
  'ALL THAT piece of land known as LR No. 209/1234, Section 1, containing 0.25 hectares. ' +
  'Thence from beacon AB1 on bearing N 45°12\'30" E a distance of 30.0 m to beacon AB2; ' +
  'thence S 44°47\'30" E 40.0 m to beacon AB3; ' +
  'thence S 45°12\'30" W 30.0 m to beacon AB4; ' +
  'thence N 44°47\'30" W 40.0 m back to beacon AB1.'

const project: ProjectContext = {
  id: '00000000-0000-4000-8000-000000000010',
  name: 'Synthetic parcel survey',
  surveyType: 'cadastral',
  location: 'Nakuru',
  crs: 'EPSG:32637',
  clientName: 'Test client',
  surveyorName: 'Test surveyor',
}

const ctxBase = {
  userId: '00000000-0000-4000-8000-000000000001',
  actor: 'surveyor@example.test',
  project,
}

function buildPlan(request: string, projectValue: ProjectContext | null = project): AssistantPlan {
  const proposal = buildDeterministicProposal({ request, project: projectValue })
  return createAssistantPlan({
    request,
    project: projectValue,
    proposal,
    providerId: proposal.providerId,
    providerLabel: 'Deterministic local planner',
    actor: ctxBase.actor,
  })
}

describe('deed interpretation', () => {
  test('extracts quadrant bearings, distances, parcel reference, area and closes a candidate polygon', () => {
    const result = interpretDeed(sampleDeed, new Date('2026-12-21T09:00:00.000Z'))
    expect(result.calls).toHaveLength(4)
    expect(result.parcelReferences).toEqual(['LR No. 209/1234'])
    expect(result.areaMentions).toHaveLength(1)
    expect(result.areaMentions[0].squareMetres).toBeCloseTo(2500, 5)
    expect(result.calls[0].bearing.azimuthDeg).toBeCloseTo(45.208333, 5)
    expect(result.calls[1].bearing.azimuthDeg).toBeCloseTo(135.208333, 5)
    expect(result.calls[0].distanceM).toBeCloseTo(30, 6)
    expect(result.candidateReconstruction).not.toBeNull()
    expect(result.candidateReconstruction?.isClosedWithinOneCentimetre).toBe(true)
    expect(result.candidateReconstruction?.perimeterM).toBeCloseTo(140, 6)
    expect(result.candidateReconstruction?.areaM2).toBeCloseTo(1200, 4)
    expect(result.confidence).toBe('high')
    expect(result.legalNotice).toMatch(/not a legal interpretation/i)
  })

  test('returns warnings and no reconstruction when no bearings are present', () => {
    const result = interpretDeed('A plot near the old market with no survey bearings.', new Date('2026-12-21T09:00:00.000Z'))
    expect(result.calls).toHaveLength(0)
    expect(result.candidateReconstruction).toBeNull()
    expect(result.confidence).toBe('low')
    expect(result.warnings.join(' ')).toMatch(/No quadrant or whole-circle bearings/)
    expect(result.warnings.join(' ')).toMatch(/Fewer than three complete metre calls/)
  })

  test('converts feet to metres and records the uncertainty', () => {
    const text = 'Thence N 0°00\'00" E 100 ft to beacon A; thence S 90°00\'00" E 100 ft; thence S 0°00\'00" W 100 ft.'
    const result = interpretDeed(text, new Date('2026-12-21T09:00:00.000Z'))
    expect(result.calls).toHaveLength(3)
    expect(result.calls[0].distanceM).toBeCloseTo(30.48, 6)
    expect(result.calls[0].distanceUnit).toBe('ft')
    expect(result.uncertainties.join(' ')).toMatch(/Feet were converted/)
  })

  test('treats the spelled unit feet as feet, including mixed case', () => {
    const text = 'Thence N 0°00\'00" E 50 FEET to beacon A; thence S 90°00\'00" E 50 Feet; thence S 0°00\'00" W 50 feet.'
    const result = interpretDeed(text, new Date('2026-12-21T09:00:00.000Z'))
    expect(result.calls).toHaveLength(3)
    expect(result.calls.map((call) => call.distanceUnit)).toEqual(['ft', 'ft', 'ft'])
    expect(result.calls[0].distanceM).toBeCloseTo(15.24, 6)
    expect(result.uncertainties.join(' ')).toMatch(/Feet were converted/)
  })

  test('keeps metre calls in metres and does not treat unrelated tokens as feet', () => {
    const text = 'Thence N 0°00\'00" E 30.0 metres to beacon A; thence S 90°00\'00" E 40 m; thence S 0°00\'00" W 30 meters.'
    const result = interpretDeed(text, new Date('2026-12-21T09:00:00.000Z'))
    expect(result.calls).toHaveLength(3)
    expect(result.calls.map((call) => call.distanceUnit)).toEqual(['m', 'm', 'm'])
    expect(result.calls[0].distanceM).toBeCloseTo(30, 6)
    expect(result.uncertainties.join(' ')).not.toMatch(/Feet were converted/)
  })
})

describe('typed tool registry and deterministic planner', () => {
  test('registry exposes read, compute and approval-gated write tools', () => {
    const tools = listToolDescriptors()
    expect(tools.map((tool) => tool.id)).toEqual([
      'project.summary',
      'survey.distanceBearing',
      'survey.area',
      'survey.settingOut',
      'deed.interpret',
      'project.reportDraft',
    ])
    expect(tools.find((tool) => tool.id === 'project.summary')?.risk).toBe('read')
    expect(tools.find((tool) => tool.id === 'project.reportDraft')?.requiresApproval).toBe(true)
  })

  test('planner adds project summary and deed interpretation for a deed request', () => {
    const proposal = buildDeterministicProposal({ request: `Interpret deed: ${sampleDeed}`, project })
    expect(proposal.steps.map((step) => step.toolId)).toEqual(['project.summary', 'deed.interpret'])
    expect(proposal.steps[1].arguments).toMatchObject({ text: sampleDeed })
  })

  test('planner extracts coordinate operations without inventing values', () => {
    const area = buildDeterministicProposal({
      request: 'Area from coordinates: 500000,9600000; 500060,9600000; 500060,9600040; 500000,9600040',
      project: null,
    })
    expect(area.steps).toHaveLength(1)
    expect(area.steps[0].toolId).toBe('survey.area')
    expect((area.steps[0].arguments.points as unknown[]).length).toBe(4)

    const settingOut = buildDeterministicProposal({
      request: 'Setting out from 500000,9600000 to 500060,9600020; 500060,9600040',
      project: null,
    })
    expect(settingOut.steps[0].toolId).toBe('survey.settingOut')
    expect((settingOut.steps[0].arguments.targets as Array<{ pointId: string }>).map((target) => target.pointId)).toEqual([
      'P1',
      'P2',
    ])
  })

  test('planner refuses report draft without a project and marks write step for approval with one', () => {
    const withoutProject = buildDeterministicProposal({
      request: 'Create report draft title: Site note\ncontent: Draft content for review.',
      project: null,
    })
    expect(withoutProject.steps).toHaveLength(0)
    expect(withoutProject.notes.join(' ')).toMatch(/Select a project/)

    const plan = buildPlan('Create report draft title: Site note\ncontent: Draft content for review.')
    expect(plan.steps.map((step) => step.toolId)).toEqual(['project.summary', 'project.reportDraft'])
    expect(plan.steps[1].requiresApproval).toBe(true)
    expect(plan.status).toBe('awaiting_approval')
    expect(plan.auditTrail[0].action).toBe('plan_created')
  })

  test('createAssistantPlan rejects unknown tools, bad arguments and missing owned project', () => {
    expect(() =>
      createAssistantPlan({
        request: 'Run something',
        project: null,
        proposal: { providerId: 'test', steps: [{ toolId: 'nope.tool', arguments: {} }], notes: [] },
        providerId: 'test',
        providerLabel: 'Test',
        actor: ctxBase.actor,
      }),
    ).toThrow(PlanValidationError)

    expect(() =>
      createAssistantPlan({
        request: 'Area',
        project: null,
        proposal: {
          providerId: 'test',
          steps: [{ toolId: 'survey.area', arguments: { points: [{ easting: 1, northing: 2 }] } }],
          notes: [],
        },
        providerId: 'test',
        providerLabel: 'Test',
        actor: ctxBase.actor,
      }),
    ).toThrow(/invalid arguments/i)

    expect(() =>
      createAssistantPlan({
        request: 'Summary',
        project: null,
        proposal: { providerId: 'test', steps: [{ toolId: 'project.summary', arguments: {} }], notes: [] },
        providerId: 'test',
        providerLabel: 'Test',
        actor: ctxBase.actor,
      }),
    ).toThrow(/needs a selected owned project/i)
  })
})

describe('tool execution and approval gate', () => {
  test('distance/bearing, area and setting out use deterministic engines', async () => {
    const requireTool = (id: string) => {
      const tool = getSurveyTool(id)
      if (!tool) throw new Error(`Missing test tool ${id}`)
      return tool
    }
    const distanceTool = requireTool('survey.distanceBearing')
    const areaTool = requireTool('survey.area')
    const settingTool = requireTool('survey.settingOut')
    const ctx = { userId: ctxBase.userId, planId: 'plan', project: null }

    const inverse = (await distanceTool.execute(
      { from: { easting: 500000, northing: 9600000 }, to: { easting: 500060, northing: 9600020 } },
      ctx,
    )) as { distanceM: number; azimuthDeg: number; backAzimuthDeg: number }
    expect(inverse.distanceM).toBeCloseTo(Math.hypot(60, 20), 6)
    expect(inverse.azimuthDeg).toBeCloseTo(71.565051, 4)
    expect(inverse.backAzimuthDeg).toBeCloseTo(251.565051, 4)

    const area = (await areaTool.execute(
      {
        points: [
          { easting: 500000, northing: 9600000 },
          { easting: 500060, northing: 9600000 },
          { easting: 500060, northing: 9600040 },
          { easting: 500000, northing: 9600040 },
        ],
      },
      ctx,
    )) as { areaSqm: number; perimeterM: number }
    expect(area.areaSqm).toBeCloseTo(2400, 6)
    expect(area.perimeterM).toBeCloseTo(200, 6)

    const setting = (await settingTool.execute(
      {
        setup: { easting: 500000, northing: 9600000 },
        targets: [{ pointId: 'P1', easting: 500060, northing: 9600020 }],
      },
      ctx,
    )) as { targets: Array<{ bearingDeg: number; distanceM: number }> }
    expect(setting.targets[0].bearingDeg).toBeCloseTo(71.565051, 4)
    expect(setting.targets[0].distanceM).toBeCloseTo(Math.hypot(60, 20), 6)

    await expect(
      distanceTool.execute({ from: { easting: 1, northing: 2 }, to: { easting: 1, northing: 2 } }, ctx),
    ).rejects.toThrow(/Coincident points/)
  })

  test('write step stays blocked without approval and runs once approved', async () => {
    const plan = buildPlan('Create report draft title: Site note\ncontent: Draft content for review.')
    const saveReportDraft = jest.fn(async () => ({ id: 'report-1', reportNumber: 'MD-ASSIST-TEST' }))

    const blocked = await executeAssistantPlan(plan, {
      ...ctxBase,
      saveReportDraft,
    })
    expect(saveReportDraft).not.toHaveBeenCalled()
    expect(blocked.awaitingApprovalStepIds).toEqual(['step-2'])
    expect(blocked.plan.steps[1].status).toBe('awaiting_approval')
    expect(blocked.plan.status).toBe('awaiting_approval')
    expect(blocked.plan.steps[0].status).toBe('executed')

    expect(() => approvePlanStep({ plan, stepId: 'step-1', approver: 'A. Surveyor' })).toThrow(/does not need approval/)
    expect(() => approvePlanStep({ plan, stepId: 'step-2', approver: 'A' })).toThrow(/2 to 120 characters/)
    expect(() => approvePlanStep({ plan, stepId: 'missing', approver: 'A. Surveyor' })).toThrow(/Unknown plan step/)

    const approved = approvePlanStep({
      plan,
      stepId: 'step-2',
      approver: 'A. Surveyor',
      note: 'Checked content',
      actor: ctxBase.actor,
    })
    expect(approved.approvals).toHaveLength(1)
    expect(approved.approvals[0]).toMatchObject({ stepId: 'step-2', approver: 'A. Surveyor', note: 'Checked content' })
    expect(approved.steps[1].approval?.approver).toBe('A. Surveyor')

    const executed = await executeAssistantPlan(approved, { ...ctxBase, saveReportDraft })
    expect(saveReportDraft).toHaveBeenCalledTimes(1)
    expect(executed.executedStepIds).toEqual(['step-1', 'step-2'])
    expect(executed.plan.status).toBe('completed')
    expect(executed.plan.steps[1].status).toBe('executed')
    expect(executed.plan.auditTrail.map((event) => event.action)).toEqual(
      expect.arrayContaining(['plan_created', 'step_approved', 'step_executed', 'plan_completed']),
    )
    expect(executed.plan.auditTrail.map((event) => event.sequence)).toEqual(
      executed.plan.auditTrail.map((_, index) => index + 1),
    )

    const secondRun = await executeAssistantPlan(executed.plan, { ...ctxBase, saveReportDraft })
    expect(saveReportDraft).toHaveBeenCalledTimes(1)
    expect(secondRun.executedStepIds).toEqual(['step-1', 'step-2'])
  })

  test('revalidation discards tampered approval flags and client approvals', async () => {
    const plan = buildPlan('Create report draft title: Site note\ncontent: Draft content for review.')
    const tampered: AssistantPlan = {
      ...plan,
      steps: plan.steps.map((step) =>
        step.toolId === 'project.reportDraft'
          ? { ...step, requiresApproval: false, risk: 'read', status: 'executed', approval: { stepId: step.id, approver: 'Forged', approvedAt: '2026-01-01T00:00:00.000Z' } }
          : step,
      ),
      approvals: [{ stepId: 'step-2', approver: 'Forged', approvedAt: '2026-01-01T00:00:00.000Z' }],
      status: 'completed',
    }
    const normalized = revalidateSubmittedPlan(tampered, project)
    expect(normalized.steps[1].requiresApproval).toBe(true)
    expect(normalized.steps[1].risk).toBe('write')
    expect(normalized.steps[1].status).toBe('planned')
    expect(normalized.approvals).toEqual([])
    expect(normalized.status).toBe('awaiting_approval')

    const saveReportDraft = jest.fn(async () => ({ id: 'report-x', reportNumber: 'MD-ASSIST-X' }))
    const result = await executeAssistantPlan(normalized, { ...ctxBase, saveReportDraft })
    expect(saveReportDraft).not.toHaveBeenCalled()
    expect(result.plan.steps[1].status).toBe('awaiting_approval')
  })

  test('failed tool records a failure and plan status', async () => {
    const plan = buildPlan('Distance and bearing from 500000,9600000 to 500000,9600000', null)
    const result = await executeAssistantPlan(plan, { ...ctxBase, project: null })
    expect(result.failedStepIds).toEqual(['step-1'])
    expect(result.plan.status).toBe('failed')
    expect(result.plan.steps[0].error).toMatch(/Coincident points/)
    expect(result.plan.auditTrail.some((event) => event.action === 'step_failed')).toBe(true)
  })

  test('audit events append with a new id and sequence', () => {
    const plan = buildPlan('Distance and bearing from 500000,9600000 to 500060,9600020', null)
    const event = appendAssistantAudit(plan, 'provider_fallback', ctxBase.actor, 'test fallback')
    expect(event.sequence).toBe(plan.auditTrail.length)
    expect(event.detail).toBe('test fallback')
  })
})

describe('provider adapters', () => {
  test('deterministic provider builds a plan and cites step ids in its answer', async () => {
    const plan = buildPlan('Distance and bearing from 500000,9600000 to 500060,9600020', null)
    const result = await executeAssistantPlan(plan, { ...ctxBase, project: null })
    const answer = await deterministicProvider.composeAnswer({ request: plan.request, project: null, plan: result.plan })
    expect(answer).toMatch(/step-1 · survey\.distanceBearing/)
    expect(answer).toMatch(/63\.246 m|63\.246/)
    expect(answer).toMatch(/no project selected/i)
    expect(await deterministicProvider.proposePlan?.({ request: plan.request, project: null, tools: listToolDescriptors() })).toMatchObject({
      providerId: 'deterministic',
    })
  })

  test('NVIDIA adapter validates proposed JSON and composes with the injected chat function', async () => {
    const chat = jest.fn(async (input: { system: string; user: string }) => {
      if (input.system.includes('plan surveying operations')) {
        return JSON.stringify({
          steps: [{ toolId: 'survey.distanceBearing', arguments: { from: { easting: 500000, northing: 9600000 }, to: { easting: 500000, northing: 9600060 } } }],
          notes: ['Cloud proposal'],
        })
      }
      return 'Distance is 60.000 m north [step-1]. Verify the source coordinates.'
    })
    const provider = createNvidiaProvider({ chat, available: true })
    const proposed = await proposePlanWithProvider({ preferred: provider, request: 'Distance and bearing...', project: null })
    expect(proposed.providerId).toBe('nvidia-nim')
    expect(proposed.proposal.steps).toHaveLength(1)
    expect(proposed.fallbackFrom).toBeUndefined()

    const plan = createAssistantPlan({
      request: 'Distance and bearing...',
      project: null,
      proposal: proposed.proposal,
      providerId: proposed.providerId,
      providerLabel: proposed.providerLabel,
      actor: ctxBase.actor,
    })
    const result = await executeAssistantPlan(plan, { ...ctxBase, project: null })
    const answer = await provider.composeAnswer({ request: plan.request, project: null, plan: result.plan })
    expect(answer).toMatch(/\[step-1\]/)
    expect(chat).toHaveBeenCalledTimes(2)
  })

  test('NVIDIA adapter rejects unknown tools or invalid arguments and falls back to deterministic', async () => {
    const badTool = jest.fn(async () =>
      JSON.stringify({ steps: [{ toolId: 'delete.everything', arguments: {} }], notes: [] }),
    )
    const provider = createNvidiaProvider({ chat: badTool, available: true })
    const proposed = await proposePlanWithProvider({
      preferred: provider,
      request: 'Area from coordinates: 500000,9600000; 500060,9600000; 500060,9600040',
      project: null,
    })
    expect(proposed.providerId).toBe('deterministic')
    expect(proposed.fallbackFrom).toBe('NVIDIA NIM (cloud)')
    expect(proposed.fallbackReason).toMatch(/unknown tool/i)
    expect(proposed.proposal.steps[0].toolId).toBe('survey.area')

    const badArgs = jest.fn(async () =>
      JSON.stringify({ steps: [{ toolId: 'survey.area', arguments: { points: [] } }], notes: [] }),
    )
    const proposedArgs = await proposePlanWithProvider({
      preferred: createNvidiaProvider({ chat: badArgs, available: true }),
      request: 'Area from coordinates: 500000,9600000; 500060,9600000; 500060,9600040',
      project: null,
    })
    expect(proposedArgs.providerId).toBe('deterministic')
    expect(proposedArgs.fallbackReason).toMatch(/invalid arguments/i)
  })

  test('unavailable preferred provider falls back with a reason; local adapter is a valid provider', async () => {
    const unavailable = createNvidiaProvider({ chat: jest.fn(async () => ''), available: false })
    const fallback = await proposePlanWithProvider({
      preferred: unavailable,
      request: 'Distance and bearing from 500000,9600000 to 500060,9600020',
      project: null,
    })
    expect(fallback.providerId).toBe('deterministic')
    expect(fallback.fallbackReason).toMatch(/not available/i)

    const localChat = jest.fn(async () => 'Local summary [step-1].')
    const local = createLocalLlmProvider({ chat: localChat, available: true })
    expect(local.kind).toBe('local')
    expect(local.proposePlan).toBeUndefined()
    const plan = buildPlan('Distance and bearing from 500000,9600000 to 500060,9600020', null)
    const executed = await executeAssistantPlan(plan, { ...ctxBase, project: null })
    expect(await local.composeAnswer({ request: plan.request, project: null, plan: executed.plan })).toBe('Local summary [step-1].')
    expect(composeDeterministicAnswer(executed.plan)).toMatch(/Provider: Deterministic local planner/)
  })
})
