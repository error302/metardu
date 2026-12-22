import { getSurveyTool, type ReportDraftSaveInput, type ReportDraftSaveResult } from './toolRegistry'
import type {
  ApprovalRecord,
  AssistantAuditAction,
  AssistantAuditEvent,
  AssistantPlan,
  PlanStatus,
  PlanStep,
  ProjectContext,
  ProviderProposal,
} from './types'

export class PlanValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PlanValidationError'
  }
}

function randomUuid(): string {
  const cryptoObj = globalThis.crypto
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const value = Math.floor(Math.random() * 16)
    const nibble = char === 'x' ? value : (value & 0x3) | 0x8
    return nibble.toString(16)
  })
}

function clonePlan(plan: AssistantPlan): AssistantPlan {
  return JSON.parse(JSON.stringify(plan)) as AssistantPlan
}

function deriveStatus(steps: PlanStep[], previous: PlanStatus): PlanStatus {
  if (steps.length === 0) return 'planned'
  if (steps.some((step) => step.status === 'failed')) return 'failed'
  if (steps.some((step) => step.requiresApproval && !step.approval)) return 'awaiting_approval'
  if (steps.some((step) => step.status === 'awaiting_approval')) return 'awaiting_approval'
  if (steps.every((step) => step.status === 'executed')) return 'completed'
  if (steps.some((step) => step.status === 'executed')) return previous === 'failed' ? 'failed' : 'planned'
  return previous
}

export function appendAssistantAudit(
  plan: AssistantPlan,
  action: AssistantAuditAction,
  actor: string,
  detail: string,
  options: { toolId?: string; now?: Date } = {},
): AssistantAuditEvent {
  const timestamp = (options.now ?? new Date()).toISOString()
  const event: AssistantAuditEvent = {
    id: randomUuid(),
    sequence: plan.auditTrail.length + 1,
    planId: plan.id,
    ...(plan.projectId ? { projectId: plan.projectId } : {}),
    action,
    actor,
    ...(options.toolId ? { toolId: options.toolId } : {}),
    detail,
    timestamp,
  }
  plan.auditTrail.push(event)
  plan.updatedAt = timestamp
  return event
}

export function createAssistantPlan(input: {
  request: string
  project: ProjectContext | null
  proposal: ProviderProposal
  providerId: string
  providerLabel: string
  actor: string
  notes?: string[]
  now?: Date
}): AssistantPlan {
  const request = input.request.trim()
  if (!request) throw new PlanValidationError('Enter a request before building a plan.')
  if (request.length > 8000) throw new PlanValidationError('The request is too long. Keep it under 8000 characters.')

  const steps: PlanStep[] = input.proposal.steps.map((draft, index) => {
    const tool = getSurveyTool(draft.toolId)
    if (!tool) {
      throw new PlanValidationError(`Step ${index + 1} uses an unknown tool "${draft.toolId}".`)
    }
    if (tool.requiresProject && !input.project) {
      throw new PlanValidationError(`Step ${index + 1} (${tool.id}) needs a selected owned project.`)
    }
    const parsed = tool.inputSchema.safeParse(draft.arguments)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      const path = issue?.path.length ? ` at ${issue.path.join('.')}` : ''
      throw new PlanValidationError(
        `Step ${index + 1} (${tool.id}) has invalid arguments${path}: ${issue?.message ?? 'check the input format'}.`,
      )
    }
    const requiresApproval = tool.requiresApproval || tool.risk === 'write'
    return {
      id: `step-${index + 1}`,
      toolId: tool.id,
      title: tool.title,
      description: tool.description,
      risk: tool.risk,
      requiresApproval,
      arguments: parsed.data,
      status: 'planned',
      ...(requiresApproval
        ? { summary: 'Needs explicit human approval before this write step can run.' }
        : {}),
    }
  })

  const timestamp = (input.now ?? new Date()).toISOString()
  const plan: AssistantPlan = {
    id: randomUuid(),
    request,
    ...(input.project ? { projectId: input.project.id } : {}),
    project: input.project,
    providerId: input.providerId,
    providerLabel: input.providerLabel,
    steps,
    approvals: [],
    auditTrail: [],
    status: steps.some((step) => step.requiresApproval) ? 'awaiting_approval' : 'planned',
    notes: [...(input.notes ?? []), ...input.proposal.notes],
    createdAt: timestamp,
    updatedAt: timestamp,
  }

  appendAssistantAudit(
    plan,
    'plan_created',
    input.actor,
    `${steps.length} step${steps.length === 1 ? '' : 's'} proposed by ${input.providerLabel}. No write step runs without approval.`,
    { now: input.now },
  )
  return plan
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/**
 * Rebuild a submitted plan from the trusted tool registry.
 * Client-supplied risk flags, approval records, results and project objects are discarded.
 * The caller must supply the project loaded from the database for this user.
 */
export function revalidateSubmittedPlan(input: AssistantPlan, project: ProjectContext | null): AssistantPlan {
  const request = typeof input.request === 'string' ? input.request.trim() : ''
  if (!request) throw new PlanValidationError('The plan has no request text.')
  if (!Array.isArray(input.steps)) throw new PlanValidationError('The plan has no step list.')
  if (input.steps.length > 12) throw new PlanValidationError('The plan has too many steps.')

  const steps: PlanStep[] = input.steps.map((submitted, index) => {
    const tool = getSurveyTool(submitted.toolId)
    if (!tool) throw new PlanValidationError(`Step ${index + 1} uses an unknown tool "${submitted.toolId}".`)
    if (tool.requiresProject && !project) {
      throw new PlanValidationError(`Step ${index + 1} (${tool.id}) needs a selected owned project.`)
    }
    const parsed = tool.inputSchema.safeParse(submitted.arguments)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new PlanValidationError(
        `Step ${index + 1} (${tool.id}) has invalid arguments: ${issue?.message ?? 'check the input format'}.`,
      )
    }
    return {
      id: `step-${index + 1}`,
      toolId: tool.id,
      title: tool.title,
      description: tool.description,
      risk: tool.risk,
      requiresApproval: tool.requiresApproval || tool.risk === 'write',
      arguments: parsed.data,
      status: 'planned',
    }
  })

  const timestamp = new Date().toISOString()
  return {
    id: UUID_RE.test(input.id) ? input.id : randomUuid(),
    request,
    ...(project ? { projectId: project.id } : {}),
    project,
    providerId: typeof input.providerId === 'string' ? input.providerId.slice(0, 80) : 'unknown',
    providerLabel: typeof input.providerLabel === 'string' ? input.providerLabel.slice(0, 120) : 'Unknown provider',
    steps,
    approvals: [],
    auditTrail: Array.isArray(input.auditTrail) ? input.auditTrail.slice(0, 500) : [],
    status: steps.some((step) => step.requiresApproval) ? 'awaiting_approval' : 'planned',
    notes: Array.isArray(input.notes) ? input.notes.filter((note): note is string => typeof note === 'string').slice(0, 20) : [],
    createdAt: typeof input.createdAt === 'string' ? input.createdAt : timestamp,
    updatedAt: timestamp,
  }
}

export function approvePlanStep(input: {
  plan: AssistantPlan
  stepId: string
  approver: string
  note?: string
  actor?: string
  now?: Date
}): AssistantPlan {
  const approver = input.approver.trim()
  if (approver.length < 2 || approver.length > 120) {
    throw new PlanValidationError('Enter the name of the person approving this step (2 to 120 characters).')
  }
  const plan = clonePlan(input.plan)
  const step = plan.steps.find((entry) => entry.id === input.stepId)
  if (!step) throw new PlanValidationError(`Unknown plan step "${input.stepId}".`)
  if (!step.requiresApproval) throw new PlanValidationError('This step does not need approval.')
  if (step.status === 'executed') throw new PlanValidationError('This step has already run and cannot be approved again.')
  if (step.approval) throw new PlanValidationError('This step already has an approval record.')

  const approvedAt = (input.now ?? new Date()).toISOString()
  const approval: ApprovalRecord = {
    stepId: step.id,
    approver,
    approvedAt,
    ...(input.note?.trim() ? { note: input.note.trim().slice(0, 300) } : {}),
  }
  plan.approvals.push(approval)
  step.approval = approval
  step.status = 'planned'
  step.summary = `Approved by ${approver}. Ready to run.`
  appendAssistantAudit(
    plan,
    'step_approved',
    input.actor ?? approver,
    `Approved ${step.id} (${step.toolId}) by ${approver}${input.note?.trim() ? `: ${input.note.trim().slice(0, 300)}` : ''}.`,
    { toolId: step.toolId, now: input.now },
  )
  plan.status = deriveStatus(plan.steps, plan.status)
  plan.updatedAt = (input.now ?? new Date()).toISOString()
  return plan
}

export interface ExecutePlanOptions {
  actor: string
  userId: string
  project: ProjectContext | null
  saveReportDraft?: (input: ReportDraftSaveInput) => Promise<ReportDraftSaveResult>
  now?: () => Date
}

export interface ExecutePlanResult {
  plan: AssistantPlan
  executedStepIds: string[]
  awaitingApprovalStepIds: string[]
  failedStepIds: string[]
}

export async function executeAssistantPlan(
  input: AssistantPlan,
  options: ExecutePlanOptions,
): Promise<ExecutePlanResult> {
  const plan = clonePlan(input)
  const executedStepIds: string[] = []
  const awaitingApprovalStepIds: string[] = []
  const failedStepIds: string[] = []

  if (plan.steps.length === 0) {
    plan.status = 'planned'
    return { plan, executedStepIds, awaitingApprovalStepIds, failedStepIds }
  }

  for (const step of plan.steps) {
    if (step.status === 'executed') {
      executedStepIds.push(step.id)
      continue
    }
    if (step.status === 'failed') {
      failedStepIds.push(step.id)
      continue
    }
    if (step.requiresApproval) {
      const approval = plan.approvals.find((entry) => entry.stepId === step.id)
      if (!approval) {
        step.status = 'awaiting_approval'
        step.summary = 'Awaiting explicit human approval. This step did not run.'
        awaitingApprovalStepIds.push(step.id)
        continue
      }
      step.approval = approval
    }

    const tool = getSurveyTool(step.toolId)
    if (!tool) {
      step.status = 'failed'
      step.error = `Tool "${step.toolId}" is not available.`
      failedStepIds.push(step.id)
      appendAssistantAudit(plan, 'step_failed', options.actor, `${step.id}: ${step.error}`, {
        toolId: step.toolId,
        now: options.now?.(),
      })
      continue
    }

    try {
      const result = await tool.execute(step.arguments, {
        userId: options.userId,
        planId: plan.id,
        project: options.project,
        saveReportDraft: options.saveReportDraft,
        now: options.now,
      })
      step.status = 'executed'
      step.result = result
      step.summary = tool.summarise(result)
      step.executedAt = (options.now?.() ?? new Date()).toISOString()
      executedStepIds.push(step.id)
      appendAssistantAudit(plan, 'step_executed', options.actor, `${step.id} (${step.toolId}): ${step.summary}`, {
        toolId: step.toolId,
        now: options.now?.(),
      })
    } catch (error) {
      step.status = 'failed'
      step.error = error instanceof Error ? error.message : 'The tool failed.'
      failedStepIds.push(step.id)
      appendAssistantAudit(plan, 'step_failed', options.actor, `${step.id} (${step.toolId}) failed: ${step.error}`, {
        toolId: step.toolId,
        now: options.now?.(),
      })
    }
  }

  plan.status = deriveStatus(plan.steps, plan.status)
  const completed = plan.status === 'completed'
  if (completed || failedStepIds.length > 0 || awaitingApprovalStepIds.length > 0) {
    appendAssistantAudit(
      plan,
      'plan_completed',
      options.actor,
      `Plan status: ${plan.status}. Executed: ${executedStepIds.length}. Awaiting approval: ${awaitingApprovalStepIds.length}. Failed: ${failedStepIds.length}.`,
      { now: options.now?.() },
    )
  }
  plan.updatedAt = (options.now?.() ?? new Date()).toISOString()
  return { plan, executedStepIds, awaitingApprovalStepIds, failedStepIds }
}
