import type { z } from 'zod'

export type ToolRisk = 'read' | 'compute' | 'write'
export type ToolCategory = 'project' | 'survey' | 'deed' | 'report'

export interface ProjectContext {
  id: string
  name: string
  surveyType: string | null
  location: string | null
  crs: string | null
  clientName: string | null
  surveyorName: string | null
}

export interface PlanStepDraft {
  toolId: string
  arguments: Record<string, unknown>
}

export interface ProviderProposal {
  providerId: string
  steps: PlanStepDraft[]
  notes: string[]
}

export type StepStatus = 'planned' | 'awaiting_approval' | 'executed' | 'failed' | 'skipped'

export interface ApprovalRecord {
  stepId: string
  approver: string
  approvedAt: string
  note?: string
}

export interface PlanStep {
  id: string
  toolId: string
  title: string
  description: string
  risk: ToolRisk
  requiresApproval: boolean
  arguments: Record<string, unknown>
  status: StepStatus
  result?: unknown
  summary?: string
  error?: string
  approval?: ApprovalRecord
  executedAt?: string
}

export type PlanStatus = 'planned' | 'awaiting_approval' | 'completed' | 'failed'

export type AssistantAuditAction =
  | 'plan_created'
  | 'step_approved'
  | 'step_executed'
  | 'step_failed'
  | 'plan_completed'
  | 'provider_fallback'

export interface AssistantAuditEvent {
  id: string
  sequence: number
  planId: string
  projectId?: string
  action: AssistantAuditAction
  actor: string
  toolId?: string
  detail: string
  timestamp: string
}

export interface AssistantPlan {
  id: string
  request: string
  projectId?: string
  project: ProjectContext | null
  providerId: string
  providerLabel: string
  steps: PlanStep[]
  approvals: ApprovalRecord[]
  auditTrail: AssistantAuditEvent[]
  status: PlanStatus
  answer?: string
  notes: string[]
  createdAt: string
  updatedAt: string
}

export interface ProviderDescriptor {
  id: string
  label: string
  kind: 'deterministic' | 'cloud' | 'local'
  available: boolean
  note: string
}

export interface AssistantProvider {
  id: string
  label: string
  kind: ProviderDescriptor['kind']
  isAvailable(): boolean | Promise<boolean>
  proposePlan?: (input: {
    request: string
    project: ProjectContext | null
    tools: Array<{
      id: string
      title: string
      description: string
      risk: ToolRisk
      requiresApproval: boolean
      inputHint: string
    }>
  }) => Promise<ProviderProposal | null>
  composeAnswer: (input: {
    request: string
    project: ProjectContext | null
    plan: AssistantPlan
  }) => Promise<string>
}

export type ToolInputSchema = z.ZodType<Record<string, unknown>, unknown>
