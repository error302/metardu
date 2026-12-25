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
import Link from 'next/link'
import { Loader2, MapPin } from 'lucide-react'
import { FieldDataCollector } from '@/components/field/FieldDataCollector'
import { ProjectPicker } from '@/components/field/ProjectPicker'
import MobileObservationEntry from '@/components/fieldbook/MobileObservationEntry'
import { collectionSurveyType, type CollectionSurveyType } from '@/lib/field/projectContext'
import { useTr } from '@/lib/i18n/client'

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
  const tr = useTr()
  const [routeContext, setRouteContext] = useState<{
    ready: boolean
    projectId: string | null
    roadSurvey: boolean
    workflow: CollectWorkflow | null
  }>({ ready: false, projectId: null, roadSurvey: false, workflow: null })
  const [projectId, setProjectId] = useState<string | null>(null)
  const [surveyType, setSurveyType] = useState<CollectWorkflow | null>(null)
  const [resume,setResume] = useState<{projectId:string;workflow:CollectWorkflow|null}|null>(null)
  const [projectName, setProjectName] = useState('')

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search)
    const linkedProjectId = searchParams.get('projectId')
    const roadSurvey = searchParams.get('profile') === 'road'
    const workflow = workflowFromQuery(searchParams.get('workflow'))
    if (!linkedProjectId) {
      try {
        const previous = JSON.parse(window.localStorage.getItem('metardu-collect-last-session') || 'null') as {projectId?:unknown;workflow?:unknown} | null
        if (typeof previous?.projectId === 'string' && previous.projectId) setResume({projectId:previous.projectId,workflow:workflowFromQuery(typeof previous.workflow === 'string' ? previous.workflow : null)})
      } catch { /* The project picker also works without storage. */ }
    }
    setRouteContext({ ready: true, projectId: linkedProjectId, roadSurvey, workflow })
  }, [])

  const { ready, projectId: initialProjectId, roadSurvey, workflow: initialWorkflow } = routeContext

  const handlePick = useCallback((id: string, type?: string, name?: string) => {
    setProjectId(id)
    setProjectName(name ?? '')
    const workflow = roadSurvey ? 'engineering' as const : (id === initialProjectId || !initialProjectId ? initialWorkflow : null) ?? workflowFromQuery(type ?? null)
    setSurveyType(workflow)
    setResume(null)
  }, [roadSurvey, initialWorkflow, initialProjectId])

  useEffect(() => {
    if (projectId && !roadSurvey) {
      try { window.localStorage.setItem('metardu-collect-last-session',JSON.stringify({projectId,workflow:surveyType})) } catch { /* optional shortcut */ }
    }
  },[projectId,surveyType,roadSurvey])

  const changeProject = useCallback(() => {
    setResume(null)
    try { window.localStorage.removeItem('metardu-collect-last-session') } catch { /* optional shortcut */ }
    setRouteContext({ ready: true, projectId: null, workflow: null, roadSurvey: false })
    window.history.replaceState(window.history.state, '', '/field/collect')
    setProjectId(null)
    setSurveyType(null)
    setProjectName('')
  }, [])

  if (!ready) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--bg-primary)] px-6 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" aria-hidden="true" />
        <p className="text-sm font-medium text-[var(--text-primary)]">{tr('ui.metarduField')}</p>
        <p className="text-sm text-[var(--text-muted)]">Preparing your field session…</p>
      </div>
    )
  }

  const actions = <nav aria-label="Project actions" className="flex flex-wrap items-center gap-x-5 px-4 text-sm">
    {projectId && <Link className="py-3 underline" href={`/project/${encodeURIComponent(projectId)}`}>Open {projectName || 'project'}</Link>}
    <Link className="py-3 underline" href="/project/new">New project</Link>
    <Link className="py-3 underline" href="/projects">Manage projects</Link>
  </nav>

  if (!projectId) {
    return (
      <>
        <div className="mx-auto max-w-2xl px-4 pt-4">
          <Link href="/field/collect/points" className="btn btn-secondary min-h-11">Enter or import project points</Link>
        </div>
        {actions}
        {resume && <button className="btn btn-secondary mx-4" onClick={()=>{
          setRouteContext({ready:true,projectId:resume.projectId,workflow:resume.workflow,roadSurvey:false})
          setResume(null)
        }}>Resume last session</button>}
        {initialProjectId && <button className="btn btn-secondary mx-4" onClick={changeProject}>Choose another project</button>}
        <ProjectPicker
          requireSelection
          onPick={handlePick}
          title="Field Data Collector"
          subtitle={roadSurvey ? 'Opening the saved road field plan for point collection' : 'Select a project to begin collecting measurements'}
          initialProjectId={initialProjectId}
          initialSurveyType={roadSurvey ? 'engineering' : initialWorkflow ?? undefined}
          allowOfflineRoadPlans={roadSurvey}
        />
      </>
    )
  }

  if (!surveyType) return <div className="mx-auto max-w-2xl px-4 py-8">
    {actions}
    <button type="button" className="btn btn-secondary" onClick={changeProject}>Change project</button>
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
        {actions}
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
      {actions}
      <FieldDataCollector projectId={projectId} projectName={projectName} surveyType={surveyType} roadSurvey={roadSurvey} />
    </div>
  )
}
