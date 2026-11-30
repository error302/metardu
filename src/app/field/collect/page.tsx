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

export default function FieldCollectPage() {
  const [routeContext, setRouteContext] = useState<{ ready: boolean; projectId: string | null; roadSurvey: boolean; workflow: CollectWorkflow | null }>({
    ready: false,
    projectId: null,
    roadSurvey: false,
    workflow: null,
  })
  const [projectId, setProjectId] = useState<string | null>(null)
  const [surveyType, setSurveyType] = useState<CollectWorkflow | null>(null)
  const [projectName, setProjectName] = useState('')

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search)
    const linkedProjectId = searchParams.get('projectId')
    const roadSurvey = searchParams.get('profile') === 'road'
    const workflow = workflowFromQuery(searchParams.get('workflow'))
    // A linked project (schedule, overview, or a folded /mobile/field link)
    // opens directly; without a resolvable workflow the chooser still asks.
    if (linkedProjectId) {
      setProjectId(linkedProjectId)
      if (!roadSurvey) setSurveyType(workflow)
    }
    setRouteContext({ ready: true, projectId: linkedProjectId, roadSurvey, workflow })
  }, [])

  const { ready, projectId: initialProjectId, roadSurvey, workflow: initialWorkflow } = routeContext

  const handlePick = useCallback((id: string, type?: string, name?: string) => {
    setProjectId(id)
    setProjectName(name ?? '')
    setSurveyType(roadSurvey ? 'engineering' : initialWorkflow ?? collectionSurveyType(type))
  }, [roadSurvey, initialWorkflow])

  if (!ready) {
    return <div className="min-h-screen bg-[var(--bg-primary)] p-6 text-sm text-[var(--text-muted)]">Preparing field session…</div>
  }

  if (!projectId) {
    return (
      <ProjectPicker
        onPick={handlePick}
        title="Field Data Collector"
        subtitle={roadSurvey ? 'Opening the saved road field plan for point collection' : 'Select a project to begin collecting measurements'}
        initialProjectId={initialProjectId}
        initialSurveyType={roadSurvey ? 'engineering' : undefined}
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
        <h1 className="text-2xl font-semibold capitalize">{surveyType} reading entry</h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">Readings save on this device and deliver automatically; photos attach to the reading.</p>
        <div className="mt-5">
          <MobileObservationEntry projectId={projectId} />
        </div>
      </main>
    )
  }
  return <FieldDataCollector projectId={projectId} projectName={projectName} surveyType={surveyType} roadSurvey={roadSurvey} />
}
