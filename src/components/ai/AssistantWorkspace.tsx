'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Play,
  ShieldCheck,
} from 'lucide-react'
import type { DeedInterpretation } from '@/lib/assistant/deedInterpretation'
import type { AssistantPlan, ProjectContext, ProviderDescriptor } from '@/lib/assistant/types'

interface ToolDescriptorView {
  id: string
  title: string
  description: string
  category: string
  risk: 'read' | 'compute' | 'write'
  requiresApproval: boolean
  requiresProject: boolean
  inputHint: string
}

const EXAMPLES: Array<{ label: string; text: string; needsProject?: boolean }> = [
  {
    label: 'Project summary',
    text: 'Summarise the selected project record.',
    needsProject: true,
  },
  {
    label: 'Interpret a deed',
    text:
      'Interpret deed: ALL THAT piece of land known as LR No. 209/1234, Section 1, Mainland North, containing 0.25 hectares. ' +
      'Thence from beacon AB1 on bearing N 45°12\'30" E a distance of 30.0 m to beacon AB2; ' +
      'thence S 44°47\'30" E 40.0 m to beacon AB3; ' +
      'thence S 45°12\'30" W 30.0 m to beacon AB4; ' +
      'thence N 44°47\'30" W 40.0 m back to beacon AB1.',
  },
  {
    label: 'Area from coordinates',
    text: 'Area from coordinates: 500000,9600000; 500060,9600000; 500060,9600040; 500000,9600040',
  },
  {
    label: 'Distance and bearing',
    text: 'Distance and bearing from 500000,9600000 to 500060,9600020',
  },
  {
    label: 'Setting out',
    text: 'Setting out from 500000,9600000 to 500060,9600020; 500060,9600040',
  },
  {
    label: 'Report draft (needs approval)',
    text:
      'Create report draft title: Site visit note\ncontent: Draft note from the selected project. Verify every field value before review.',
    needsProject: true,
  },
]

function riskBadge(risk: string): string {
  if (risk === 'write') return 'bg-amber-500/10 text-amber-600 border-amber-500/30'
  if (risk === 'compute') return 'bg-blue-500/10 text-blue-600 border-blue-500/30'
  return 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30'
}

function statusBadge(status: string): string {
  if (status === 'completed' || status === 'executed') return 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30'
  if (status === 'failed') return 'bg-red-500/10 text-red-600 border-red-500/30'
  if (status === 'awaiting_approval') return 'bg-amber-500/10 text-amber-600 border-amber-500/30'
  return 'bg-[var(--bg-secondary)] text-[var(--text-muted)] border-[var(--border-color)]'
}

function asDeedResult(value: unknown): DeedInterpretation | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<DeedInterpretation>
  if (!Array.isArray(candidate.calls) || typeof candidate.legalNotice !== 'string') return null
  return candidate as DeedInterpretation
}

export default function AssistantWorkspace() {
  const [projects, setProjects] = useState<ProjectContext[]>([])
  const [tools, setTools] = useState<ToolDescriptorView[]>([])
  const [providers, setProviders] = useState<ProviderDescriptor[]>([])
  const [authRequired, setAuthRequired] = useState(false)
  const [metadataLoading, setMetadataLoading] = useState(true)
  const [projectId, setProjectId] = useState('')
  const [providerChoice, setProviderChoice] = useState<'auto' | 'deterministic' | 'nvidia'>('deterministic')
  const [request, setRequest] = useState('')
  const [plan, setPlan] = useState<AssistantPlan | null>(null)
  const [approver, setApprover] = useState('')
  const [checks, setChecks] = useState<Record<string, boolean>>({})
  const [planLoading, setPlanLoading] = useState(false)
  const [runLoading, setRunLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setMetadataLoading(true)
      try {
        const response = await fetch('/api/ai/assistant', { method: 'GET', cache: 'no-store' })
        if (cancelled) return
        if (response.status === 401) {
          setAuthRequired(true)
          return
        }
        const data = (await response.json()) as {
          projects?: ProjectContext[]
          tools?: ToolDescriptorView[]
          providers?: ProviderDescriptor[]
          error?: string
        }
        if (!response.ok) {
          setError(data.error ?? 'Could not load assistant metadata.')
          return
        }
        setProjects(data.projects ?? [])
        setTools(data.tools ?? [])
        setProviders(data.providers ?? [])
      } catch {
        if (!cancelled) setError('Could not reach the assistant service. Check the connection and try again.')
      } finally {
        if (!cancelled) setMetadataLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === projectId) ?? null,
    [projects, projectId],
  )

  const approvalSteps = useMemo(
    () => (plan ? plan.steps.filter((step) => step.requiresApproval && step.status !== 'executed') : []),
    [plan],
  )

  const checkedApprovalIds = useMemo(
    () => approvalSteps.filter((step) => checks[step.id]).map((step) => step.id),
    [approvalSteps, checks],
  )

  const applyExample = useCallback((text: string) => {
    setRequest(text)
    setError('')
  }, [])

  const buildPlan = useCallback(async () => {
    const trimmed = request.trim()
    if (!trimmed || planLoading) return
    setError('')
    setPlanLoading(true)
    try {
      const response = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'plan',
          request: trimmed,
          projectId: projectId || null,
          provider: providerChoice,
        }),
      })
      const data = (await response.json()) as { plan?: AssistantPlan; error?: string }
      if (response.status === 401) {
        setAuthRequired(true)
        setError('Sign in to build an audited assistant plan.')
        return
      }
      if (!response.ok || !data.plan) {
        setError(data.error ?? 'Could not build a plan for this request.')
        return
      }
      setPlan(data.plan)
      setChecks({})
    } catch {
      setError('The plan request failed. Check the connection and try again.')
    } finally {
      setPlanLoading(false)
    }
  }, [planLoading, projectId, providerChoice, request])

  const runPlan = useCallback(async () => {
    if (!plan || runLoading) return
    const approvedIds = plan.steps.filter((step) => step.requiresApproval).map((step) => step.id)
    const checkedForApproval = approvedIds.filter((id) => checks[id])
    if (checkedForApproval.length > 0 && approver.trim().length < 2) {
      setError('Enter the name of the person approving the write step before running this plan.')
      return
    }
    setError('')
    setRunLoading(true)
    try {
      const response = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'execute',
          plan,
          approvals: checkedForApproval.map((stepId) => ({ stepId, approver: approver.trim() })),
        }),
      })
      const data = (await response.json()) as {
        plan?: AssistantPlan
        error?: string
        awaitingApprovalStepIds?: string[]
        failedStepIds?: string[]
      }
      if (response.status === 401) {
        setAuthRequired(true)
        setError('Sign in to run an audited assistant plan.')
        return
      }
      if (!response.ok || !data.plan) {
        setError(data.error ?? 'The plan could not run. Review the steps and try again.')
        return
      }
      setPlan(data.plan)
      if (data.awaitingApprovalStepIds && data.awaitingApprovalStepIds.length > 0) {
        setError('A write step is still awaiting approval and did not run. Review the step card and approve it before running again.')
      }
    } catch {
      setError('The run request failed. Check the connection and try again.')
    } finally {
      setRunLoading(false)
    }
  }, [approver, checks, plan, runLoading])

  const exportAudit = useCallback(() => {
    if (!plan) return
    const payload = {
      exportedAt: new Date().toISOString(),
      planId: plan.id,
      request: plan.request,
      project: plan.project,
      providerId: plan.providerId,
      status: plan.status,
      auditTrail: plan.auditTrail,
      steps: plan.steps.map((step) => ({
        id: step.id,
        toolId: step.toolId,
        risk: step.risk,
        requiresApproval: step.requiresApproval,
        status: step.status,
        approval: step.approval ?? null,
        summary: step.summary ?? null,
        error: step.error ?? null,
        executedAt: step.executedAt ?? null,
      })),
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `assistant-audit-${plan.id}.json`
    anchor.click()
    URL.revokeObjectURL(url)
  }, [plan])

  const deedStep = plan?.steps.find((step) => step.toolId === 'deed.interpret' && step.status === 'executed')
  const deedResult = asDeedResult(deedStep?.result)

  if (metadataLoading) {
    return (
      <div className="card p-6 flex items-center gap-2 text-sm text-[var(--text-muted)]">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading assistant tools and your projects…
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {authRequired && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-700 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <p>
            Sign in to build audited plans and save approved report drafts. The assistant only loads projects owned by
            the signed-in account. The chat tab can still answer general questions.
          </p>
        </div>
      )}

      <div className="card">
        <div className="card-header flex items-center justify-between gap-2">
          <span className="label">1 · Project context and request</span>
          <span className="font-mono text-[10px] text-[var(--text-muted)]">
            {tools.length} typed tools · approval-gated writes
          </span>
        </div>
        <div className="card-body space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="assistant-project" className="font-mono text-[10px] text-[var(--text-muted)] uppercase tracking-[0.06em]">
                Project (optional)
              </label>
              <select
                id="assistant-project"
                className="input text-sm mt-1"
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
              >
                <option value="">No project selected</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name} {project.crs ? `· ${project.crs}` : '· CRS not set'}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {selectedProject
                  ? `${selectedProject.surveyType ?? 'Survey type not set'} · ${selectedProject.location ?? 'Location not set'}`
                  : projects.length === 0
                    ? authRequired
                      ? 'Projects load after sign-in.'
                      : 'No owned projects were found. Computations and deed interpretation still work without a project.'
                    : 'No project context will be attached to this plan.'}
              </p>
            </div>
            <div>
              <label htmlFor="assistant-provider" className="font-mono text-[10px] text-[var(--text-muted)] uppercase tracking-[0.06em]">
                Planner provider
              </label>
              <select
                id="assistant-provider"
                className="input text-sm mt-1"
                value={providerChoice}
                onChange={(event) => setProviderChoice(event.target.value as 'auto' | 'deterministic' | 'nvidia')}
              >
                <option value="deterministic">Deterministic local planner</option>
                <option value="nvidia">NVIDIA NIM (cloud)</option>
              </select>
              {providerChoice === 'nvidia' && <p className="mt-2 text-xs text-[var(--warning)]">Choosing the cloud planner sends your request and selected project name, location, identifier, survey type and CRS to NVIDIA. Continue only if you have permission to share that information.</p>}
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {providers.find((provider) => provider.kind === 'cloud')?.note ??
                  'Shared read and compute tools run on the server. Every write step needs human approval.'}
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="assistant-request" className="font-mono text-[10px] text-[var(--text-muted)] uppercase tracking-[0.06em]">
              Request
            </label>
            <textarea
              id="assistant-request"
              className="input text-sm mt-1 min-h-[110px]"
              value={request}
              onChange={(event) => setRequest(event.target.value)}
              placeholder="Describe the operation and include the values, coordinates or deed text. For example: Distance and bearing from 500000,9600000 to 500060,9600020"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {EXAMPLES.map((example) => (
                <button
                  key={example.label}
                  type="button"
                  onClick={() => applyExample(example.text)}
                  disabled={example.needsProject && !projectId}
                  className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:border-[var(--accent)] disabled:opacity-40 disabled:cursor-not-allowed"
                  title={example.needsProject && !projectId ? 'Select a project first' : undefined}
                >
                  {example.label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => void buildPlan()}
            disabled={planLoading || !request.trim() || authRequired}
            className="btn btn-primary text-sm inline-flex items-center gap-2 disabled:opacity-50"
          >
            {planLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
            {planLoading ? 'Building plan…' : 'Build plan for review'}
          </button>
          <p className="text-xs text-[var(--text-muted)]">
            Building a plan does not run any tool and does not change data. Review the steps before you run them.
          </p>
        </div>
      </div>

      {plan && (
        <div className="card">
          <div className="card-header flex flex-wrap items-center justify-between gap-2">
            <span className="label">2 · Structured plan</span>
            <div className="flex items-center gap-2">
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-mono uppercase ${statusBadge(plan.status)}`}>
                {plan.status.replace('_', ' ')}
              </span>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">Provider: {plan.providerLabel}</span>
            </div>
          </div>
          <div className="card-body space-y-4">
            {plan.notes.length > 0 && (
              <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-3 text-xs text-[var(--text-secondary)] space-y-1">
                {plan.notes.map((note, index) => (
                  <p key={index}>{note}</p>
                ))}
              </div>
            )}

            {plan.steps.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">
                No supported operation was planned. Add explicit wording and data, or use one of the examples above.
              </p>
            ) : (
              <ol className="space-y-3">
                {plan.steps.map((step) => (
                  <li key={step.id} className="rounded-xl border border-[var(--border-color)] p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                          {step.id} · {step.title}
                        </p>
                        <p className="font-mono text-[10px] text-[var(--text-muted)]">{step.toolId}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-mono uppercase ${riskBadge(step.risk)}`}>
                          {step.risk}
                        </span>
                        {step.requiresApproval && (
                          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-mono uppercase text-amber-600">
                            needs approval
                          </span>
                        )}
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-mono uppercase ${statusBadge(step.status)}`}>
                          {step.status.replace('_', ' ')}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs text-[var(--text-secondary)]">{step.description}</p>
                    <details className="mt-2">
                      <summary className="cursor-pointer text-xs text-[var(--text-muted)]">Show validated arguments</summary>
                      <pre className="mt-1 overflow-x-auto rounded-lg bg-[var(--bg-secondary)] p-2 font-mono text-[11px] text-[var(--text-secondary)]">
                        {JSON.stringify(step.arguments, null, 2)}
                      </pre>
                    </details>
                    {step.summary && (
                      <p className={`mt-2 text-xs ${step.status === 'failed' ? 'text-red-600' : 'text-[var(--text-secondary)]'}`}>
                        {step.error ?? step.summary}
                      </p>
                    )}
                    {step.approval && (
                      <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                        Approved by {step.approval.approver} at {step.approval.approvedAt}
                        {step.approval.note ? ` · ${step.approval.note}` : ''}
                      </p>
                    )}
                    {step.requiresApproval && step.status !== 'executed' && (
                      <label className="mt-2 flex items-start gap-2 text-xs text-[var(--text-primary)]" htmlFor={`approve-${step.id}`}>
                        <input
                          id={`approve-${step.id}`}
                          type="checkbox"
                          checked={Boolean(checks[step.id])}
                          onChange={(event) =>
                            setChecks((previous) => ({ ...previous, [step.id]: event.target.checked }))
                          }
                        />
                        <span>
                          I approve this write step. It will save a draft in the selected project and record my
                          approval in the audit trail.
                        </span>
                      </label>
                    )}
                    {step.status === 'executed' && step.result !== undefined && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs text-[var(--text-muted)]">Show structured result</summary>
                        <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-[var(--bg-secondary)] p-2 font-mono text-[11px] text-[var(--text-secondary)]">
                          {JSON.stringify(step.result, null, 2)}
                        </pre>
                      </details>
                    )}
                  </li>
                ))}
              </ol>
            )}

            {approvalSteps.length > 0 && (
              <div>
                <label htmlFor="assistant-approver" className="font-mono text-[10px] text-[var(--text-muted)] uppercase tracking-[0.06em]">
                  Approver name for checked write steps
                </label>
                <input
                  id="assistant-approver"
                  className="input text-sm mt-1 max-w-sm"
                  value={approver}
                  onChange={(event) => setApprover(event.target.value)}
                  placeholder="Name of the person approving"
                />
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Unchecked write steps stay blocked. The account that submits the run and the approver name are both
                  recorded in the audit log.
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void runPlan()}
                disabled={runLoading || plan.steps.length === 0 || authRequired || plan.status === 'completed'}
                className="btn btn-primary text-sm inline-flex items-center gap-2 disabled:opacity-50"
              >
                {runLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                {runLoading ? 'Running plan…' : 'Run plan'}
              </button>
              <button
                type="button"
                onClick={exportAudit}
                className="btn text-sm inline-flex items-center gap-2 border border-[var(--border-color)]"
              >
                <Download className="w-4 h-4" /> Export audit JSON
              </button>
              <span className="text-xs text-[var(--text-muted)]">
                {checkedApprovalIds.length > 0
                  ? `${checkedApprovalIds.length} write step${checkedApprovalIds.length === 1 ? '' : 's'} approved for this run`
                  : 'No write step approved for this run'}
              </span>
            </div>

            {plan.answer && (
              <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4">
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                  <ShieldCheck className="w-4 h-4 text-[var(--accent)]" /> Assistant answer
                </div>
                <div className="whitespace-pre-wrap text-sm text-[var(--text-secondary)]">{plan.answer}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {deedResult && (
        <div className="card">
          <div className="card-header flex items-center justify-between gap-2">
            <span className="label">Deed interpretation (deterministic extraction)</span>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">confidence: {deedResult.confidence}</span>
          </div>
          <div className="card-body space-y-3">
            <div className="grid gap-2 sm:grid-cols-3 text-xs">
              <div className="rounded-lg bg-[var(--bg-secondary)] p-2.5">
                <p className="text-[var(--text-muted)]">Parcel references</p>
                <p className="font-medium text-[var(--text-primary)]">
                  {deedResult.parcelReferences.length > 0 ? deedResult.parcelReferences.join(', ') : 'None found'}
                </p>
              </div>
              <div className="rounded-lg bg-[var(--bg-secondary)] p-2.5">
                <p className="text-[var(--text-muted)]">Area mentions</p>
                <p className="font-medium text-[var(--text-primary)]">
                  {deedResult.areaMentions.length > 0
                    ? deedResult.areaMentions.map((mention) => mention.raw).join(', ')
                    : 'None found'}
                </p>
              </div>
              <div className="rounded-lg bg-[var(--bg-secondary)] p-2.5">
                <p className="text-[var(--text-muted)]">Candidate local geometry</p>
                <p className="font-medium text-[var(--text-primary)]">
                  {deedResult.candidateReconstruction
                    ? `${deedResult.candidateReconstruction.perimeterM.toFixed(2)} m perimeter · ${deedResult.candidateReconstruction.miscloseDistanceM.toFixed(3)} m misclose · ${deedResult.candidateReconstruction.areaM2.toFixed(1)} m²`
                    : 'Not reconstructed'}
                </p>
              </div>
            </div>

            {deedResult.calls.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                    <tr>
                      <th className="py-1 pr-2">#</th>
                      <th className="py-1 pr-2">Bearing in text</th>
                      <th className="py-1 pr-2">Azimuth (WCB)</th>
                      <th className="py-1 pr-2">Distance</th>
                      <th className="py-1">Metres</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deedResult.calls.map((call) => (
                      <tr key={call.index} className="border-t border-[var(--border-color)]">
                        <td className="py-1 pr-2 font-mono">{call.index}</td>
                        <td className="py-1 pr-2 font-mono">{call.bearing.raw}</td>
                        <td className="py-1 pr-2 font-mono">{call.bearing.azimuthDeg.toFixed(4)}°</td>
                        <td className="py-1 pr-2 font-mono">
                          {call.distance != null ? `${call.distance} ${call.distanceUnit ?? ''}` : 'not stated'}
                        </td>
                        <td className="py-1 font-mono">{call.distanceM != null ? call.distanceM.toFixed(3) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {deedResult.candidateReconstruction && (
              <p className="text-xs text-[var(--text-muted)]">{deedResult.candidateReconstruction.notice}</p>
            )}

            <div className="grid gap-3 md:grid-cols-2">
              {deedResult.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                  <p className="mb-1 font-semibold">Warnings</p>
                  <ul className="list-disc space-y-1 pl-4">
                    {deedResult.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}
              {deedResult.uncertainties.length > 0 && (
                <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-3 text-xs text-[var(--text-secondary)]">
                  <p className="mb-1 font-semibold text-[var(--text-primary)]">Check these uncertainties</p>
                  <ul className="list-disc space-y-1 pl-4">
                    {deedResult.uncertainties.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <div className="flex items-start gap-2 rounded-lg border border-[var(--border-color)] p-3 text-xs text-[var(--text-secondary)]">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" />
              <p>{deedResult.legalNotice}</p>
            </div>
          </div>
        </div>
      )}

      {plan && plan.auditTrail.length > 0 && (
        <div className="card">
          <div className="card-header flex items-center justify-between gap-2">
            <span className="label">3 · Audit trail</span>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">{plan.auditTrail.length} events</span>
          </div>
          <div className="card-body space-y-2 max-h-80 overflow-auto">
            {plan.auditTrail.map((event) => (
              <div key={event.id} className="rounded-lg border border-[var(--border-color)] p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    #{event.sequence} · {event.action} {event.toolId ? `· ${event.toolId}` : ''}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">{event.timestamp}</span>
                </div>
                <p className="mt-1 text-[var(--text-secondary)]">{event.detail}</p>
                <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">Actor: {event.actor}</p>
              </div>
            ))}
          </div>
          <div className="px-4 pb-4 text-xs text-[var(--text-muted)]">
            Each event is also written to the server audit log with the signed-in account and plan id. Exported JSON is
            a copy of this plan trail.
          </div>
        </div>
      )}

      <details className="card">
        <summary className="card-header cursor-pointer label">Typed tool registry ({tools.length})</summary>
        <div className="card-body grid gap-2 sm:grid-cols-2">
          {tools.map((tool) => (
            <div key={tool.id} className="rounded-lg border border-[var(--border-color)] p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-primary)]">{tool.title}</span>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-mono uppercase ${riskBadge(tool.risk)}`}>
                  {tool.risk}
                </span>
              </div>
              <p className="mt-1 font-mono text-[10px] text-[var(--text-muted)]">{tool.id}</p>
              <p className="mt-1 text-[var(--text-secondary)]">{tool.description}</p>
              <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                {tool.requiresApproval ? 'Requires human approval.' : 'Runs without approval.'}{' '}
                {tool.requiresProject ? 'Needs an owned project.' : 'No project needed.'}
              </p>
            </div>
          ))}
        </div>
      </details>
    </div>
  )
}
