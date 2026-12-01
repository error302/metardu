'use client';

/**
 * /field/collect — Field Data Collector
 *
 * The purpose-built field data collection experience.
 * Replaces the old GPS-only beacon capture with a full-featured collector
 * that supports both total stations and GNSS rovers.
 *
 * Features:
 *   - Instrument connection (Bluetooth/Serial/Web)
 *   - Station setup (IH, TH, backsight, atmospheric)
 *   - One-tap measurement capture
 *   - Live QC (tolerance checking per RDM 1.1)
 *   - Stakeout mode
 *   - Offline-first (IndexedDB + auto-sync)
 */

import { useCallback, useEffect, useState } from 'react'
import { Loader2, MapPin } from 'lucide-react'
import { FieldDataCollector } from '@/components/field/FieldDataCollector'
import { ProjectPicker } from '@/components/field/ProjectPicker'
import MobileObservationEntry from '@/components/fieldbook/MobileObservationEntry'
import { collectionSurveyType, type CollectionSurveyType } from '@/lib/field/projectContext'

/**
 * Leveling and traverse reading entry (formerly the separate /mobile/field
 * page) runs inside this collector, so there is one capture surface.
 */
type CollectWorkflow = CollectionSurveyType | 'leveling' | 'traverse'
const workflowFromQuery = (value: string | null): CollectWorkflow | null => {
  const normalized = value?.trim().toLowerCase()
  if (normalized === 'leveling' || normalized === 'traverse') return normalized
  return collectionSurveyType(normalized)
}

const LAST_SESSION_KEY = 'metardu-collect-last-session'

interface LastCollectSession {
  projectId: string
  workflow: CollectWorkflow | null
}

function readLastSession(): LastCollectSession | null {
  try {
    const raw = window.localStorage.getItem(LAST_SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<LastCollectSession>
    if (typeof parsed.projectId !== 'string' || !parsed.projectId) return null
    return { projectId: parsed.projectId, workflow: workflowFromQuery(parsed.workflow ?? null) }
  } catch {
    return null
  }
}

export default function FieldCollectPage() {
  const [routeContext, setRouteContext] = useState<{
    ready: boolean
    projectId: string | null
    roadSurvey: boolean
    workflow: CollectWorkflow | null
    /** The device's last session, offered back only after the picker validates it. */
    lastSession: LastCollectSession | null
  }>({ ready: false, projectId: null, roadSurvey: false, workflow: null, lastSession: null })
  const [projectId, setProjectId] = useState<string | null>(null)
  const [surveyType, setSurveyType] = useState<CollectWorkflow | null>(null)
  const [projectName, setProjectName] = useState('')

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search)
    const linkedProjectId = searchParams.get('projectId')
    const roadSurvey = searchParams.get('profile') === 'road'
    const workflow = workflowFromQuery(searchParams.get('workflow'))
    const lastSession = linkedProjectId ? null : readLastSession()
    // A linked project (schedule, overview, or a folded /mobile/field link)
    // opens directly; a returning device gets its last session offered back.
    // The picker still validates both against the live project list.
    if (linkedProjectId) {
      setProjectId(linkedProjectId)
      if (!roadSurvey) setSurveyType(workflow)
    }
    setRouteContext({ ready: true, projectId: linkedProjectId, roadSurvey, workflow, lastSession })
  }, [])

  const { ready, projectId: initialProjectId, roadSurvey, workflow: initialWorkflow, lastSession } = routeContext

  const handlePick = useCallback((id: string, type?: string, name?: string) => {
    setProjectId(id)
    setProjectName(name ?? '')
    // The type may carry the remembered workflow (the picker passes
    // initialSurveyType back when it auto-picks the last session's project),
    // so parse it with the same rule the URL uses.
    const workflow = roadSurvey ? 'engineering' as const : initialWorkflow ?? workflowFromQuery(type ?? null)
    setSurveyType(workflow)
    try { window.localStorage.setItem(LAST_SESSION_KEY, JSON.stringify({ projectId: id, workflow })) } catch { /* storage may be unavailable; the session still works */ }
  }, [roadSurvey, initialWorkflow])

  const changeProject = useCallback(() => {
    try { window.localStorage.removeItem(LAST_SESSION_KEY) } catch { /* ignore */ }
    setProjectId(null)
    setSurveyType(null)
    setProjectName('')
  }, [])

  if (!ready) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--bg-primary)] px-6 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" aria-hidden="true" />
        <p className="text-sm font-medium text-[var(--text-primary)]">METARDU Field</p>
        <p className="text-sm text-[var(--text-muted)]">Preparing your field session…</p>
      </div>
    )
  }

  if (!projectId) {
    return (
      <ProjectPicker
        onPick={handlePick}
        title="Field Data Collector"
        subtitle={roadSurvey ? 'Opening the saved road field plan for point collection' : 'Select a project to begin collecting measurements'}
        initialProjectId={initialProjectId ?? lastSession?.projectId ?? null}
        initialSurveyType={roadSurvey ? 'engineering' : initialWorkflow ?? lastSession?.workflow ?? undefined}
        allowOfflineRoadPlans={roadSurvey}
      />
    )
  }

  if (!surveyType) return <div className="mx-auto max-w-2xl px-4 py-8">
    <h1 className="text-2xl font-semibold">Choose the field workflow</h1>
    <p className="mt-3 text-sm text-[var(--text-secondary)]">{projectName || 'This project'} needs an explicit measurement workflow. This choice does not change its reference system or project type.</p>
    <div className="mt-6 grid gap-3 sm:grid-cols-2">{(['cadastral','engineering','topographic','control','leveling','traverse'] as const).map(type=><button key={type} type="button" onClick={()=>setSurveyType(type)} className="btn btn-secondary min-h-11 capitalize">{type}</button>)}</div>
  </div>
  if (surveyType === 'leveling' || surveyType === 'traverse') {
    return (
      <main className="mx-auto max-w-2xl px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold capitalize">{surveyType} reading entry</h1>
          <button type="button" onClick={changeProject} className="min-h-11 rounded-lg border border-[var(--border-color)] px-3 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)]">
            Change project
          </button>
        </div>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">Readings save on this device and deliver automatically; photos attach to the reading.</p>
        <div className="mt-5">
          <MobileObservationEntry projectId={projectId} />
        </div>
      </main>
    )
  }
  return (
    <div className="min-h-screen">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-color)] bg-[var(--bg-secondary)] px-4 py-2">
        <p className="flex min-w-0 items-center gap-2 text-sm text-[var(--text-secondary)]">
          <MapPin className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <span className="truncate">{projectName || 'Field session'}</span>
        </p>
        <button type="button" onClick={changeProject} className="shrink-0 min-h-11 rounded-lg border border-[var(--border-color)] px-3 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)]">
          Change project
        </button>
      </div>
      <FieldDataCollector projectId={projectId} projectName={projectName} surveyType={surveyType} roadSurvey={roadSurvey} />
    </div>
  )
}
