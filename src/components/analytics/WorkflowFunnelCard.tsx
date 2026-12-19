'use client'

// Task 9 (2026-12-18-tool-registry-measurement): isolated analytics card for
// the workflow-funnel readout. It renders raw ordered completion counts only —
// never conversion rates, percentages, or unique-project estimates — and keeps
// every failure mode as an explicit unavailable state instead of zero-filled
// numbers. Shape validation reuses the shared funnel contract in
// @/lib/analytics/workflowFunnel so the card and the endpoint cannot drift.

import { useEffect, useState } from 'react'
import { SkeletonHandoff } from '@/components/ui/interactions/SkeletonHandoff'
import {
  WORKFLOW_FUNNEL_PERIODS,
  WORKFLOW_FUNNEL_STEPS,
  type WorkflowFunnelPeriod,
  type WorkflowFunnelResponse,
} from '@/lib/analytics/workflowFunnel'

// UI period slugs (the analytics page <select>) mapped onto the shared readout
// periods. An unknown slug falls back to the endpoint's documented default
// (30 days) rather than guessing a value the API would reject.
const PERIOD_TO_DAYS: Record<string, WorkflowFunnelPeriod | undefined> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '1y': 365,
}
const DEFAULT_DAYS: WorkflowFunnelPeriod = 30

type FunnelState =
  | { phase: 'loading' }
  | { phase: 'unavailable' }
  | { phase: 'ready'; data: WorkflowFunnelResponse }

/**
 * Accepts only the exact shared six-step response shape: a supported `days`
 * value and the funnel steps in contract order, each with a string label and
 * a finite numeric count. Anything else is treated as an unavailable readout.
 */
function isFunnelResponse(value: unknown): value is WorkflowFunnelResponse {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as { days?: unknown; steps?: unknown }
  if (
    typeof candidate.days !== 'number' ||
    !WORKFLOW_FUNNEL_PERIODS.includes(candidate.days as WorkflowFunnelPeriod)
  ) return false
  const steps: unknown = candidate.steps
  if (!Array.isArray(steps) || steps.length !== WORKFLOW_FUNNEL_STEPS.length) return false
  return WORKFLOW_FUNNEL_STEPS.every((step, index) => {
    const entry = steps[index] as Record<string, unknown> | null | undefined
    return (
      typeof entry === 'object' && entry !== null &&
      entry.event === step.event &&
      typeof entry.label === 'string' && entry.label.length > 0 &&
      typeof entry.count === 'number' && Number.isFinite(entry.count)
    )
  })
}

export default function WorkflowFunnelCard({ period }: { period: string }) {
  const [state, setState] = useState<FunnelState>({ phase: 'loading' })
  const days = PERIOD_TO_DAYS[period] ?? DEFAULT_DAYS

  useEffect(() => {
    // Each period change supersedes the previous request: the cleanup aborts
    // the in-flight fetch, and the `active` flag guarantees an aborted request
    // can never write state.
    const controller = new AbortController()
    let active = true

    async function loadFunnel() {
      try {
        const res = await fetch(`/api/analytics/funnel?days=${days}`, { signal: controller.signal })
        if (!active) return
        if (!res.ok) {
          setState({ phase: 'unavailable' })
          return
        }
        const body: unknown = await res.json()
        if (!active) return
        // A malformed body is an unavailable readout, never zero-filled data.
        setState(isFunnelResponse(body) ? { phase: 'ready', data: body } : { phase: 'unavailable' })
      } catch (error) {
        if (!active) return
        if (typeof error === 'object' && error !== null && (error as { name?: string }).name === 'AbortError') return
        setState({ phase: 'unavailable' })
      }
    }

    setState({ phase: 'loading' })
    loadFunnel()
    return () => {
      active = false
      controller.abort()
    }
  }, [days])

  const allZero = state.phase === 'ready' && state.data.steps.every(step => step.count === 0)

  return (
    <section className="bg-[var(--bg-card)] rounded-xl border border-[var(--border-color)] p-6 mb-8">
      <h2 className="text-lg font-semibold mb-4 text-[var(--text-primary)]">Workflow Completions</h2>

      {/* Loading keeps role="status" semantics: SkeletonHandoff announces its
          label once and reserves the final readout height, so the counts,
          zero, and unavailable messages hand off without layout shift. */}
      <div role={state.phase === 'loading' ? 'status' : undefined}>
        <SkeletonHandoff
          loading={state.phase === 'loading'}
          label="Loading workflow completions"
          rows={3}
        >
          {state.phase === 'unavailable' && (
            <p role="alert" className="text-sm text-[var(--text-muted)]">
              Workflow completions are unavailable right now.
            </p>
          )}

          {state.phase === 'ready' && !allZero && (
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3">
              {state.data.steps.map(step => (
                <div
                  key={step.event}
                  className="flex items-baseline justify-between gap-3 border-b border-[var(--border-color)] pb-2"
                >
                  <dt className="text-sm text-[var(--text-secondary)]">{step.label}</dt>
                  <dd className="text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                    {step.count.toLocaleString()}
                  </dd>
                </div>
              ))}
            </dl>
          )}

          {state.phase === 'ready' && allZero && (
            <p className="text-sm text-[var(--text-muted)]">
              No completed workflow steps in this period.
            </p>
          )}
        </SkeletonHandoff>
      </div>

      <p className="text-xs text-[var(--text-muted)] mt-4">
        Completion events, not unique projects or conversion rates.
      </p>
    </section>
  )
}
