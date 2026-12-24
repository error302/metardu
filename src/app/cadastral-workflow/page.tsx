'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { SubdivisionReviewDemo } from '@/components/cadastral/SubdivisionReviewDemo'
import { useTr } from '@/lib/i18n/client'

/**
 * Cadastral Workflow Hub
 *
 * Connects the existing cadastral tools into a visible 6-step workflow.
 * A surveyor lands here, sees the full process, and can track progress.
 *
 * Progress is a browser-local checklist. It is not a registry status or
 * evidence that any authority has reviewed or accepted the survey.
 */

interface WorkflowState {
  parcelSearched: boolean
  fieldObsRecorded: boolean
  boundaryValidated: boolean
  beaconsRecorded: boolean
  deedPlanGenerated: boolean
  submissionReady: boolean
  parcelNumber?: string
  updatedAt: string
}

const STORAGE_KEY = 'metardu:cadastral-workflow'

const EMPTY_STATE: WorkflowState = {
  parcelSearched: false,
  fieldObsRecorded: false,
  boundaryValidated: false,
  beaconsRecorded: false,
  deedPlanGenerated: false,
  submissionReady: false,
  updatedAt: new Date().toISOString(),
}

const STEP_IDS = [
  'parcelSearched',
  'fieldObsRecorded',
  'boundaryValidated',
  'beaconsRecorded',
  'deedPlanGenerated',
  'submissionReady',
] as const

type StepId = (typeof STEP_IDS)[number]

const STEP_HREFS: Record<StepId, string> = {
  parcelSearched: '/parcel',
  fieldObsRecorded: '/fieldbook',
  boundaryValidated: '/tools/topology-check',
  beaconsRecorded: '/tools/beacon-certificate',
  deedPlanGenerated: '/deed-plan',
  submissionReady: '/tools/mutation-plan',
}

const RELATED_LINKS = [
  { href: '/tools/cad-editor', key: 'cadastralWorkflow.linkCad' },
  { href: '/tools/cadastral-reconciliation', key: 'cadastralWorkflow.linkReconciliation' },
  { href: '/tools/field-to-finish', key: 'cadastralWorkflow.linkFieldFinish' },
  { href: '/tools/survey-markup', key: 'cadastralWorkflow.linkMarkup' },
  { href: '/assistant', key: 'cadastralWorkflow.linkAssistant' },
] as const

export default function CadastralWorkflowPage() {
  const tr = useTr()
  const searchParams = useSearchParams()
  const [state, setState] = useState<WorkflowState>(EMPTY_STATE)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        setState(JSON.parse(saved) as WorkflowState)
      }
    } catch {
      // ignore parse errors
    }
  }, [])

  useEffect(() => {
    if (!mounted) return
    const completed = searchParams.get('completed')
    const parcel = searchParams.get('parcel')
    if (completed && completed in state) {
      const newState = {
        ...state,
        [completed]: true,
        ...(parcel ? { parcelNumber: parcel } : {}),
        updatedAt: new Date().toISOString(),
      }
      setState(newState)
      localStorage.setItem(STORAGE_KEY, JSON.stringify(newState))
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, searchParams])

  const toggleStep = (stepId: keyof WorkflowState) => {
    const newState = {
      ...state,
      [stepId]: !state[stepId],
      updatedAt: new Date().toISOString(),
    }
    setState(newState)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(newState))
  }

  const resetWorkflow = () => {
    setState(EMPTY_STATE)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(EMPTY_STATE))
  }

  const completedCount = STEP_IDS.filter(id => state[id]).length
  const progress = Math.round((completedCount / STEP_IDS.length) * 100)

  if (!mounted) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 py-6 md:py-10" role="status" aria-busy="true">
        <p className="text-sm text-[var(--text-secondary)] mb-6">{tr('ui.loadingYourCadastralWorkflow')}</p>
        <div className="border border-[var(--border-color)] bg-[var(--bg-card)]" aria-hidden="true">
          {STEP_IDS.map(step => (
            <div key={step} className="p-5 md:p-6 border-b border-[var(--border-color)] last:border-b-0 motion-safe:animate-pulse">
              <div className="h-5 w-2/3 bg-[var(--bg-tertiary)] mb-3" />
              <div className="h-3 w-full bg-[var(--bg-tertiary)] mb-2" />
              <div className="h-3 w-4/5 bg-[var(--bg-tertiary)]" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 py-6 md:py-10">
      <div className="mb-8 pb-5 border-b border-[var(--border-color)]">
        <div className="font-mono text-[11px] text-[var(--accent)] tracking-[0.12em] uppercase mb-2">
          {tr('cadastralWorkflow.kicker')}
        </div>
        <h1 className="font-display text-4xl md:text-5xl text-[var(--text-primary)] tracking-[-0.025em] leading-[1.05]">
          {tr('cadastralWorkflow.title')} <span className="text-[var(--accent)] italic">{tr('cadastralWorkflow.titleAccent')}</span>
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-3 max-w-[60ch] leading-relaxed">
          {tr('cadastralWorkflow.intro')}
        </p>
        <p className="text-sm text-[var(--text-secondary)] mt-2 max-w-[60ch] leading-relaxed">
          {tr('cadastralWorkflow.demoIntro')}
        </p>
      </div>

      <div className="mb-10 flex flex-wrap items-center gap-4">
        <div className="flex-1 min-w-[12rem] h-2 bg-[var(--bg-tertiary)] rounded-sm overflow-hidden">
          <div
            className="h-full bg-[var(--accent)] transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
        <span className="font-mono text-xs text-[var(--text-muted)] tracking-[0.04em]">
          {tr('cadastralWorkflow.markedComplete', { done: completedCount, total: STEP_IDS.length })}
        </span>
        {completedCount > 0 && (
          <button
            onClick={resetWorkflow}
            className="font-mono text-[10px] text-[var(--text-muted)] hover:text-[var(--error)] tracking-[0.06em] uppercase transition-colors"
          >
            {tr('cadastralWorkflow.reset')}
          </button>
        )}
        <a
          href="#subdivision-demo-heading"
          className="font-mono text-[11px] text-[var(--accent)] hover:opacity-80 tracking-[0.04em] uppercase no-underline"
        >
          {tr('cadastralWorkflow.openDemo')}
        </a>
      </div>

      <div className="space-y-0 border border-[var(--border-color)] bg-[var(--bg-card)]">
        {STEP_IDS.map((stepId, idx) => {
          const isComplete = Boolean(state[stepId])
          const isLocked = idx > 0 && !state[STEP_IDS[idx - 1]]
          const num = String(idx + 1).padStart(2, '0')

          return (
            <div
              key={stepId}
              className={`border-b border-[var(--border-color)] last:border-b-0 ${isLocked ? 'opacity-50' : ''}`}
            >
              <div className="p-5 md:p-6">
                <div className="flex items-start gap-4">
                  <button
                    onClick={() => !isLocked && toggleStep(stepId)}
                    disabled={isLocked}
                    className={`shrink-0 w-10 h-10 border flex items-center justify-center transition-all ${
                      isComplete
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--bg-primary)]'
                        : 'border-[var(--border-color)] text-[var(--text-muted)] hover:border-[var(--accent)]'
                    } ${isLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                    aria-label={isComplete
                      ? tr('cadastralWorkflow.markIncomplete', { num })
                      : tr('cadastralWorkflow.markComplete', { num })}
                  >
                    {isComplete ? (
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                      </svg>
                    ) : (
                      <span className="font-mono text-xs tracking-[0.04em]">{num}</span>
                    )}
                  </button>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-4 mb-2">
                      <div>
                        <h2 className={`font-display text-xl text-[var(--text-primary)] tracking-[-0.015em] leading-tight ${isComplete ? 'line-through opacity-60' : ''}`}>
                          {tr(`cadastralWorkflow.steps.${stepId}.title`)}
                        </h2>
                        <p className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.04em] mt-1">
                          {tr(`cadastralWorkflow.steps.${stepId}.reference`)}
                        </p>
                      </div>
                      {!isLocked && (
                        <Link
                          href={STEP_HREFS[stepId]}
                          className="shrink-0 font-mono text-[11px] text-[var(--accent)] hover:opacity-80 tracking-[0.04em] uppercase border-b border-[var(--accent)] pb-0.5 no-underline"
                        >
                          {tr(`cadastralWorkflow.steps.${stepId}.cta`)} →
                        </Link>
                      )}
                    </div>

                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed mb-4">
                      {tr(`cadastralWorkflow.steps.${stepId}.desc`)}
                    </p>

                    <ul className="space-y-1.5">
                      {[1, 2, 3].map(hint => (
                        <li key={hint} className="flex items-start gap-2 text-xs text-[var(--text-muted)]">
                          <span className="text-[var(--accent)] mt-0.5">·</span>
                          <span className="font-mono leading-relaxed">{tr(`cadastralWorkflow.steps.${stepId}.hint${hint}`)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      <div className="mt-8 grid md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="border border-[var(--border-color)] bg-[var(--bg-card)] p-5">
          <div className="font-mono text-[10px] text-[var(--accent)] tracking-[0.08em] uppercase mb-3">
            {tr('cadastralWorkflow.officialSources')}
          </div>
          <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
            {[1, 2, 3, 4, 5].map(item => (
              <li key={item} className="font-mono">{tr(`cadastralWorkflow.sources.item${item}`)}</li>
            ))}
          </ul>
        </div>
        <div className="border border-[var(--border-color)] bg-[var(--bg-card)] p-5">
          <div className="font-mono text-[10px] text-[var(--accent)] tracking-[0.08em] uppercase mb-3">
            {tr('cadastralWorkflow.supportingDocs')}
          </div>
          <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
            {[1, 2, 3, 4, 5].map(item => (
              <li key={item} className="font-mono">{tr(`cadastralWorkflow.docs.item${item}`)}</li>
            ))}
          </ul>
        </div>
        <div className="border border-[var(--border-color)] bg-[var(--bg-card)] p-5">
          <div className="font-mono text-[10px] text-[var(--accent)] tracking-[0.08em] uppercase mb-3">
            {tr('cadastralWorkflow.relatedWorkspaces')}
          </div>
          <ul className="space-y-2 text-xs">
            {RELATED_LINKS.map(link => (
              <li key={link.href}>
                <Link href={link.href} className="text-[var(--text-secondary)] hover:text-[var(--accent)] font-mono no-underline">
                  {tr(link.key)}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="border border-[var(--border-color)] bg-[var(--bg-card)] p-5">
          <div className="font-mono text-[10px] text-[var(--accent)] tracking-[0.08em] uppercase mb-3">
            {tr('cadastralWorkflow.geodesyTools')}
          </div>
          <ul className="space-y-2 text-xs">
            <li><Link href="/tools/scale-factor" className="text-[var(--text-secondary)] hover:text-[var(--accent)] font-mono no-underline">{tr('cadastralWorkflow.tools.scaleFactor')}</Link></li>
            <li><Link href="/tools/site-calibration" className="text-[var(--text-secondary)] hover:text-[var(--accent)] font-mono no-underline">{tr('cadastralWorkflow.tools.siteCalibration')}</Link></li>
            <li><Link href="/tools/cassini-utm" className="text-[var(--text-secondary)] hover:text-[var(--accent)] font-mono no-underline">{tr('cadastralWorkflow.tools.cassiniUtm')}</Link></li>
            <li><Link href="/tools/topology-check" className="text-[var(--text-secondary)] hover:text-[var(--accent)] font-mono no-underline">{tr('cadastralWorkflow.tools.topologyCheck')}</Link></li>
            <li><Link href="/tools/cogo-reconstruct" className="text-[var(--text-secondary)] hover:text-[var(--accent)] font-mono no-underline">{tr('cadastralWorkflow.tools.cogoReconstruct')}</Link></li>
          </ul>
        </div>
      </div>

      <SubdivisionReviewDemo />

      {state.updatedAt && (
        <div className="mt-6 text-center font-mono text-[10px] text-[var(--text-muted)] tracking-[0.04em]">
          {tr('cadastralWorkflow.lastUpdated', { when: new Date(state.updatedAt).toLocaleString() })}
        </div>
      )}
    </div>
  )
}
