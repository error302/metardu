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
import { useTr } from '@/lib/i18n/client'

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

const EXAMPLES: Array<{ key: string; text: string; needsProject?: boolean }> = [
  {
    key: 'projectSummary',
    text: 'Summarise the selected project record.',
    needsProject: true,
  },
  {
    key: 'interpretDeed',
    text:
      'Interpret deed: ALL THAT piece of land known as LR No. 209/1234, Section 1, Mainland North, containing 0.25 hectares. ' +
      'Thence from beacon AB1 on bearing N 45°12\'30" E a distance of 30.0 m to beacon AB2; ' +
      'thence S 44°47\'30" E 40.0 m to beacon AB3; ' +
      'thence S 45°12\'30" W 30.0 m to beacon AB4; ' +
      'thence N 44°47\'30" W 40.0 m back to beacon AB1.',
  },
  {
    key: 'areaFromCoordinates',
    text: 'Area from coordinates: 500000,9600000; 500060,9600000; 500060,9600040; 500000,9600040',
  },
  {
    key: 'distanceAndBearing',
    text: 'Distance and bearing from 500000,9600000 to 500060,9600020',
  },
  {
    key: 'settingOut',
    text: 'Setting out from 500000,9600000 to 500060,9600020; 500060,9600040',
  },
  {
    key: 'reportDraft',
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
  const tr = useTr()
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
          setError(data.error ?? tr('assistantDesk.errors.metadataLoadFailed'))
          return
        }
        setProjects(data.projects ?? [])
        setTools(data.tools ?? [])
        setProviders(data.providers ?? [])
      } catch {
        if (!cancelled) setError(tr('assistantDesk.errors.serviceUnreachable'))
      } finally {
        if (!cancelled) setMetadataLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [tr])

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
        setError(tr('assistantDesk.errors.signInToBuild'))
        return
      }
      if (!response.ok || !data.plan) {
        setError(data.error ?? tr('assistantDesk.errors.planFailed'))
        return
      }
      setPlan(data.plan)
      setChecks({})
    } catch {
      setError(tr('assistantDesk.errors.planRequestFailed'))
    } finally {
      setPlanLoading(false)
    }
  }, [planLoading, projectId, providerChoice, request, tr])

  const runPlan = useCallback(async () => {
    if (!plan || runLoading) return
    const approvedIds = plan.steps.filter((step) => step.requiresApproval).map((step) => step.id)
    const checkedForApproval = approvedIds.filter((id) => checks[id])
    if (checkedForApproval.length > 0 && approver.trim().length < 2) {
      setError(tr('assistantDesk.errors.enterApprover'))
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
        setError(tr('assistantDesk.errors.signInToRun'))
        return
      }
      if (!response.ok || !data.plan) {
        setError(data.error ?? tr('assistantDesk.errors.runFailed'))
        return
      }
      setPlan(data.plan)
      if (data.awaitingApprovalStepIds && data.awaitingApprovalStepIds.length > 0) {
        setError(tr('assistantDesk.errors.awaitingApproval'))
      }
    } catch {
      setError(tr('assistantDesk.errors.runRequestFailed'))
    } finally {
      setRunLoading(false)
    }
  }, [approver, checks, plan, runLoading, tr])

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
        <Loader2 className="w-4 h-4 animate-spin" /> {tr('assistantDesk.loading')}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {authRequired && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-700 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <p>{tr('assistantDesk.signedOutNotice')}</p>
        </div>
      )}

      <div className="card">
        <div className="card-header flex items-center justify-between gap-2">
          <span className="label">{tr('assistantDesk.step1')}</span>
          <span className="font-mono text-[10px] text-[var(--text-muted)]">
            {tr('assistantDesk.toolsCount', { count: tools.length })}
          </span>
        </div>
        <div className="card-body space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="assistant-project" className="font-mono text-[10px] text-[var(--text-muted)] uppercase tracking-[0.06em]">
                {tr('assistantDesk.projectOptional')}
              </label>
              <select
                id="assistant-project"
                className="input text-sm mt-1"
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
              >
                <option value="">{tr('assistantDesk.noProject')}</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name} {project.crs ? `· ${project.crs}` : `· ${tr('assistantDesk.crsNotSet')}`}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {selectedProject
                  ? `${selectedProject.surveyType ?? tr('assistantDesk.surveyTypeNotSet')} · ${selectedProject.location ?? tr('assistantDesk.locationNotSet')}`
                  : projects.length === 0
                    ? authRequired
                      ? tr('assistantDesk.projectsLoadAfterSignIn')
                      : tr('assistantDesk.noOwnedProjects')
                    : tr('assistantDesk.noProjectContext')}
              </p>
            </div>
            <div>
              <label htmlFor="assistant-provider" className="font-mono text-[10px] text-[var(--text-muted)] uppercase tracking-[0.06em]">
                {tr('assistantDesk.plannerProvider')}
              </label>
              <select
                id="assistant-provider"
                className="input text-sm mt-1"
                value={providerChoice}
                onChange={(event) => setProviderChoice(event.target.value as 'auto' | 'deterministic' | 'nvidia')}
              >
                <option value="deterministic">{tr('assistantDesk.deterministicPlanner')}</option>
                <option value="nvidia">{tr('assistantDesk.nimCloud')}</option>
              </select>
              {providerChoice === 'nvidia' && <p className="mt-2 text-xs text-[var(--warning)]">{tr('assistantDesk.nvidiaShareWarning')}</p>}
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {providers.find((provider) => provider.kind === 'cloud')?.note ??
                  tr('assistantDesk.sharedToolsNote')}
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="assistant-request" className="font-mono text-[10px] text-[var(--text-muted)] uppercase tracking-[0.06em]">
              {tr('assistantDesk.request')}
            </label>
            <textarea
              id="assistant-request"
              className="input text-sm mt-1 min-h-[110px]"
              value={request}
              onChange={(event) => setRequest(event.target.value)}
              placeholder={tr('assistantDesk.requestPlaceholder')}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {EXAMPLES.map((example) => (
                <button
                  key={example.key}
                  type="button"
                  onClick={() => applyExample(example.text)}
                  disabled={example.needsProject && !projectId}
                  className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:border-[var(--accent)] disabled:opacity-40 disabled:cursor-not-allowed"
                  title={example.needsProject && !projectId ? tr('assistantDesk.selectProjectFirst') : undefined}
                >
                  {tr(`assistantDesk.examples.${example.key}`)}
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
            {planLoading ? tr('assistantDesk.buildingPlan') : tr('assistantDesk.buildPlan')}
          </button>
          <p className="text-xs text-[var(--text-muted)]">
            {tr('assistantDesk.planNoRunNote')}
          </p>
        </div>
      </div>

      {plan && (
        <div className="card">
          <div className="card-header flex flex-wrap items-center justify-between gap-2">
            <span className="label">{tr('assistantDesk.step2')}</span>
            <div className="flex items-center gap-2">
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-mono uppercase ${statusBadge(plan.status)}`}>
                {plan.status.replace('_', ' ')}
              </span>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">{tr('assistantDesk.provider', { name: plan.providerLabel })}</span>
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
                {tr('assistantDesk.noPlan')}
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
                            {tr('assistantDesk.needsApproval')}
                          </span>
                        )}
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-mono uppercase ${statusBadge(step.status)}`}>
                          {step.status.replace('_', ' ')}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs text-[var(--text-secondary)]">{step.description}</p>
                    <details className="mt-2">
                      <summary className="cursor-pointer text-xs text-[var(--text-muted)]">{tr('assistantDesk.showArguments')}</summary>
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
                        {tr('assistantDesk.approvedBy', { approver: step.approval.approver, approvedAt: step.approval.approvedAt })}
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
                        <span>{tr('assistantDesk.approveCheckbox')}</span>
                      </label>
                    )}
                    {step.status === 'executed' && step.result !== undefined && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs text-[var(--text-muted)]">{tr('assistantDesk.showResult')}</summary>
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
                  {tr('assistantDesk.approverName')}
                </label>
                <input
                  id="assistant-approver"
                  className="input text-sm mt-1 max-w-sm"
                  value={approver}
                  onChange={(event) => setApprover(event.target.value)}
                  placeholder={tr('assistantDesk.approverPlaceholder')}
                />
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  {tr('assistantDesk.approverNote')}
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
                {runLoading ? tr('assistantDesk.runningPlan') : tr('assistantDesk.runPlan')}
              </button>
              <button
                type="button"
                onClick={exportAudit}
                className="btn text-sm inline-flex items-center gap-2 border border-[var(--border-color)]"
              >
                <Download className="w-4 h-4" /> {tr('assistantDesk.exportAudit')}
              </button>
              <span className="text-xs text-[var(--text-muted)]">
                {checkedApprovalIds.length > 0
                  ? checkedApprovalIds.length === 1
                    ? tr('assistantDesk.approvedForRunOne')
                    : tr('assistantDesk.approvedForRunMany', { count: checkedApprovalIds.length })
                  : tr('assistantDesk.noApprovedForRun')}
              </span>
            </div>

            {plan.answer && (
              <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4">
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                  <ShieldCheck className="w-4 h-4 text-[var(--accent)]" /> {tr('assistantDesk.assistantAnswer')}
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
            <span className="label">{tr('assistantDesk.deedInterpretation')}</span>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">{tr('assistantDesk.confidence', { value: deedResult.confidence })}</span>
          </div>
          <div className="card-body space-y-3">
            <div className="grid gap-2 sm:grid-cols-3 text-xs">
              <div className="rounded-lg bg-[var(--bg-secondary)] p-2.5">
                <p className="text-[var(--text-muted)]">{tr('assistantDesk.parcelReferences')}</p>
                <p className="font-medium text-[var(--text-primary)]">
                  {deedResult.parcelReferences.length > 0 ? deedResult.parcelReferences.join(', ') : tr('assistantDesk.noneFound')}
                </p>
              </div>
              <div className="rounded-lg bg-[var(--bg-secondary)] p-2.5">
                <p className="text-[var(--text-muted)]">{tr('assistantDesk.areaMentions')}</p>
                <p className="font-medium text-[var(--text-primary)]">
                  {deedResult.areaMentions.length > 0
                    ? deedResult.areaMentions.map((mention) => mention.raw).join(', ')
                    : tr('assistantDesk.noneFound')}
                </p>
              </div>
              <div className="rounded-lg bg-[var(--bg-secondary)] p-2.5">
                <p className="text-[var(--text-muted)]">{tr('assistantDesk.candidateGeometry')}</p>
                <p className="font-medium text-[var(--text-primary)]">
                  {deedResult.candidateReconstruction
                    ? tr('assistantDesk.geometrySummary', {
                        perimeter: deedResult.candidateReconstruction.perimeterM.toFixed(2),
                        misclose: deedResult.candidateReconstruction.miscloseDistanceM.toFixed(3),
                        area: deedResult.candidateReconstruction.areaM2.toFixed(1),
                      })
                    : tr('assistantDesk.notReconstructed')}
                </p>
              </div>
            </div>

            {deedResult.calls.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                    <tr>
                      <th className="py-1 pr-2">#</th>
                      <th className="py-1 pe-2">{tr('assistantDesk.bearingInText')}</th>
                      <th className="py-1 pe-2">{tr('assistantDesk.azimuthWcb')}</th>
                      <th className="py-1 pe-2">{tr('assistantDesk.distance')}</th>
                      <th className="py-1">{tr('assistantDesk.metres')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deedResult.calls.map((call) => (
                      <tr key={call.index} className="border-t border-[var(--border-color)]">
                        <td className="py-1 pr-2 font-mono">{call.index}</td>
                        <td className="py-1 pr-2 font-mono">{call.bearing.raw}</td>
                        <td className="py-1 pr-2 font-mono">{call.bearing.azimuthDeg.toFixed(4)}°</td>
                        <td className="py-1 pr-2 font-mono">
                          {call.distance != null ? `${call.distance} ${call.distanceUnit ?? ''}` : tr('assistantDesk.notStated')}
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
                  <p className="mb-1 font-semibold">{tr('assistantDesk.warnings')}</p>
                  <ul className="list-disc space-y-1 pl-4">
                    {deedResult.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}
              {deedResult.uncertainties.length > 0 && (
                <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-3 text-xs text-[var(--text-secondary)]">
                  <p className="mb-1 font-semibold text-[var(--text-primary)]">{tr('assistantDesk.checkUncertainties')}</p>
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
            <span className="label">{tr('assistantDesk.step3')}</span>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">{tr('assistantDesk.events', { count: plan.auditTrail.length })}</span>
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
                <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">{tr('assistantDesk.actor', { actor: event.actor })}</p>
              </div>
            ))}
          </div>
          <div className="px-4 pb-4 text-xs text-[var(--text-muted)]">
            {tr('assistantDesk.auditNote')}
          </div>
        </div>
      )}

      <details className="card">
        <summary className="card-header cursor-pointer label">{tr('assistantDesk.typedToolRegistry', { count: tools.length })}</summary>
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
                {tool.requiresApproval ? tr('assistantDesk.requiresApproval') : tr('assistantDesk.runsWithoutApproval')}{' '}
                {tool.requiresProject ? tr('assistantDesk.needsOwnedProject') : tr('assistantDesk.noProjectNeeded')}
              </p>
            </div>
          ))}
        </div>
      </details>
    </div>
  )
}
