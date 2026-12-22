import { z } from 'zod'
import { buildDeterministicProposal } from './deterministicPlanner'
import { getSurveyTool, listToolDescriptors } from './toolRegistry'
import type { AssistantPlan, AssistantProvider, ProjectContext, ProviderProposal } from './types'

export interface ProviderChatInput {
  system: string
  user: string
  maxTokens?: number
}

export type ProviderChatFn = (input: ProviderChatInput) => Promise<string>

const rawProposalSchema = z.object({
  steps: z
    .array(
      z.object({
        toolId: z.string().trim().min(1).max(80),
        arguments: z.record(z.string(), z.unknown()),
      }),
    )
    .max(6)
    .default([]),
  notes: z.array(z.string().trim().min(1).max(500)).max(10).default([]),
})

function promptTools(): string {
  return JSON.stringify(
    listToolDescriptors().map((tool) => ({
      toolId: tool.id,
      title: tool.title,
      description: tool.description,
      risk: tool.risk,
      requiresApproval: tool.requiresApproval,
      requiresProject: tool.requiresProject,
      argumentsExampleOrHint: tool.inputHint,
    })),
    null,
    2,
  )
}

function projectLine(project: ProjectContext | null): string {
  if (!project) return 'No project is selected.'
  return `Selected project: ${project.name} (id ${project.id}), type ${project.surveyType ?? 'not set'}, location ${project.location ?? 'not set'}, CRS ${project.crs ?? 'not set'}.`
}

function parseProposalResponse(content: string, providerId: string): ProviderProposal {
  let text = content.trim()
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) text = fenced[1].trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('The provider did not return a JSON object.')
  let raw: unknown
  try {
    raw = JSON.parse(text.slice(start, end + 1))
  } catch {
    throw new Error('The provider returned invalid JSON.')
  }
  const parsed = rawProposalSchema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new Error(`The provider proposal failed validation: ${issue?.message ?? 'unknown format'}.`)
  }
  if (parsed.data.steps.length === 0) {
    throw new Error('The provider proposed no operations.')
  }
  for (const step of parsed.data.steps) {
    const tool = getSurveyTool(step.toolId)
    if (!tool) throw new Error(`The provider proposed an unknown tool "${step.toolId}".`)
    const input = tool.inputSchema.safeParse(step.arguments)
    if (!input.success) {
      const issue = input.error.issues[0]
      throw new Error(
        `The provider proposed invalid arguments for ${step.toolId}: ${issue?.message ?? 'check the tool input'}.`,
      )
    }
  }
  return {
    providerId,
    steps: parsed.data.steps,
    notes: parsed.data.notes,
  }
}

export function composeDeterministicAnswer(plan: AssistantPlan): string {
  const lines: string[] = []
  if (plan.project) {
    lines.push(`Project context: ${plan.project.name} (${plan.project.id}).`)
  } else {
    lines.push('Project context: no project selected.')
  }
  lines.push(`Provider: ${plan.providerLabel}. All values come from the executed plan steps.`)

  if (plan.steps.length === 0) {
    lines.push('No operation was planned or executed. No data was changed.')
    if (plan.notes.length > 0) lines.push(`Notes: ${plan.notes.join(' ')}`)
    return lines.join('\n')
  }

  for (const step of plan.steps) {
    const label = `${step.id} · ${step.toolId}`
    if (step.status === 'executed') {
      lines.push(`- ${label}: ${step.summary ?? 'Completed.'}`)
      if (step.result && typeof step.result === 'object' && 'reviewNotice' in step.result) {
        const notice = (step.result as { reviewNotice?: unknown }).reviewNotice
        if (typeof notice === 'string') lines.push(`  Review: ${notice}`)
      }
      if (step.toolId === 'deed.interpret' && step.result && typeof step.result === 'object') {
        const result = step.result as {
          warnings?: string[]
          uncertainties?: string[]
          legalNotice?: string
          candidateReconstruction?: { miscloseDistanceM?: number; areaM2?: number; perimeterM?: number } | null
        }
        if (result.candidateReconstruction) {
          lines.push(
            `  Candidate local geometry: perimeter ${Number(result.candidateReconstruction.perimeterM ?? 0).toFixed(3)} m, ` +
              `misclose ${Number(result.candidateReconstruction.miscloseDistanceM ?? 0).toFixed(3)} m, ` +
              `area ${Number(result.candidateReconstruction.areaM2 ?? 0).toFixed(2)} m². Local coordinates only; not georeferenced.`,
          )
        }
        for (const warning of result.warnings ?? []) lines.push(`  Warning: ${warning}`)
        for (const uncertainty of result.uncertainties ?? []) lines.push(`  Check: ${uncertainty}`)
        if (result.legalNotice) lines.push(`  Legal notice: ${result.legalNotice}`)
      }
    } else if (step.status === 'awaiting_approval') {
      lines.push(
        `- ${label}: awaiting explicit human approval. This write step did not run and no record was written.` +
          (step.approval ? '' : ' Approve it first, then run the plan again.'),
      )
    } else if (step.status === 'failed') {
      lines.push(`- ${label}: failed. ${step.error ?? 'Check the input and run again.'}`)
    } else {
      lines.push(`- ${label}: planned, not executed.`)
    }
  }

  if (plan.notes.length > 0) {
    lines.push(`Plan notes: ${plan.notes.join(' ')}`)
  }
  lines.push(
    'Review every value against the original field records and source documents. This assistant does not approve, certify or legally determine any boundary.',
  )
  return lines.join('\n')
}

export const deterministicProvider: AssistantProvider = {
  id: 'deterministic',
  label: 'Deterministic local planner',
  kind: 'deterministic',
  isAvailable: () => true,
  proposePlan: async ({ request, project }) => buildDeterministicProposal({ request, project }),
  composeAnswer: async ({ plan }) => composeDeterministicAnswer(plan),
}

function createChatProvider(config: {
  id: string
  label: string
  kind: 'cloud' | 'local'
  chat: ProviderChatFn
  available: boolean
  proposePlans: boolean
}): AssistantProvider {
  return {
    id: config.id,
    label: config.label,
    kind: config.kind,
    isAvailable: () => config.available,
    proposePlan: config.proposePlans
      ? async ({ request, project }) => {
          const system =
            'You plan surveying operations for METARDU. Return only a JSON object with "steps" and "notes". ' +
            'Use only the listed tools and their exact argument shapes. Never invent coordinates, deed text, report content or project data. ' +
            'Propose at most 4 steps. A write tool may be proposed, but it always needs human approval later. ' +
            'If the request has no supported operation or lacks data, return {"steps":[],"notes":["..."]}. ' +
            'Do not include markdown.'
          const user =
            `${projectLine(project)}\n\nAvailable tools:\n${promptTools()}\n\n` +
            `User request:\n${request}\n\nReturn JSON only.`
          const content = await config.chat({ system, user, maxTokens: 900 })
          return parseProposalResponse(content, config.id)
        }
      : undefined,
    composeAnswer: async ({ request, project, plan }) => {
      const executed = plan.steps.map((step) => ({
        id: step.id,
        toolId: step.toolId,
        status: step.status,
        summary: step.summary,
        error: step.error,
        result: step.result,
      }))
      const system =
        'You explain METARDU assistant results. Use only the supplied plan steps and results. ' +
        'Never add values, legal conclusions, ownership findings or boundary determinations. ' +
        'Cite step ids like [step-1]. State warnings, uncertainties and pending approvals clearly. ' +
        'Keep the answer under 250 words. Say that a qualified surveyor must verify source data.'
      const user =
        `${projectLine(project)}\nUser request: ${request}\nProvider: ${plan.providerLabel}\n` +
        `Plan steps and results:\n${JSON.stringify(executed).slice(0, 12000)}\n` +
        `Audit events: ${plan.auditTrail.map((event) => `${event.sequence}:${event.action}`).join(', ')}`
      const content = await config.chat({ system, user, maxTokens: 500 })
      if (!content.trim()) throw new Error('The provider returned an empty answer.')
      return content.trim()
    },
  }
}

export function createNvidiaProvider(config: { chat: ProviderChatFn; available: boolean }): AssistantProvider {
  return createChatProvider({
    id: 'nvidia-nim',
    label: 'NVIDIA NIM (cloud)',
    kind: 'cloud',
    chat: config.chat,
    available: config.available,
    proposePlans: true,
  })
}

export function createLocalLlmProvider(config: { chat: ProviderChatFn; available: boolean }): AssistantProvider {
  return createChatProvider({
    id: 'webllm-local',
    label: 'Offline WebGPU model',
    kind: 'local',
    chat: config.chat,
    available: config.available,
    proposePlans: false,
  })
}

export async function proposePlanWithProvider(input: {
  preferred: AssistantProvider | null
  request: string
  project: ProjectContext | null
}): Promise<{
  proposal: ProviderProposal
  providerId: string
  providerLabel: string
  fallbackFrom?: string
  fallbackReason?: string
}> {
  const preferred = input.preferred
  if (preferred && preferred.id !== deterministicProvider.id) {
    try {
      const available = await preferred.isAvailable()
      if (!available) {
        return {
          proposal: buildDeterministicProposal({ request: input.request, project: input.project }),
          providerId: deterministicProvider.id,
          providerLabel: deterministicProvider.label,
          fallbackFrom: preferred.label,
          fallbackReason: `${preferred.label} is not available in this deployment.`,
        }
      }
      if (!preferred.proposePlan) {
        return {
          proposal: buildDeterministicProposal({ request: input.request, project: input.project }),
          providerId: deterministicProvider.id,
          providerLabel: deterministicProvider.label,
          fallbackFrom: preferred.label,
          fallbackReason: `${preferred.label} does not propose structured operations.`,
        }
      }
      const proposal = await preferred.proposePlan({
        request: input.request,
        project: input.project,
        tools: listToolDescriptors(),
      })
      if (proposal && proposal.steps.length > 0) {
        return {
          proposal: { ...proposal, providerId: preferred.id },
          providerId: preferred.id,
          providerLabel: preferred.label,
        }
      }
      return {
        proposal: buildDeterministicProposal({ request: input.request, project: input.project }),
        providerId: deterministicProvider.id,
        providerLabel: deterministicProvider.label,
        fallbackFrom: preferred.label,
        fallbackReason: 'The provider returned no usable operations.',
      }
    } catch (error) {
      return {
        proposal: buildDeterministicProposal({ request: input.request, project: input.project }),
        providerId: deterministicProvider.id,
        providerLabel: deterministicProvider.label,
        fallbackFrom: preferred.label,
        fallbackReason: error instanceof Error ? error.message : 'The provider was not available.',
      }
    }
  }
  return {
    proposal: buildDeterministicProposal({ request: input.request, project: input.project }),
    providerId: deterministicProvider.id,
    providerLabel: deterministicProvider.label,
  }
}
