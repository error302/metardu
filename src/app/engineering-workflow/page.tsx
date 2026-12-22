'use client';

/**
 * Project-scoped road design review and tool navigation (SW-004).
 *
 * The checklist on this page is a set of device review notes, scoped to the
 * signed-in account, the chosen project and its saved reference system.
 * Notes never establish that a computation was run or checked — that
 * evidence lives in each tool's own project outputs. The previous generic
 * `metardu_road_pipeline` progress is deliberately not migrated: it was
 * unscoped and attributed one person's manual ticks to no project at all.
 * The URL is preserved; choosing a project is the entry step.
 */

import { useCallback, useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import {
  Route, TrendingUp, Scissors, Box, Crosshair, Download,
  CheckCircle2, Circle, ArrowRight, type LucideIcon,
} from 'lucide-react'
import { z } from 'zod'
import { PageHeader } from '@/components/shared/PageHeader'
import { ProjectPicker } from '@/components/field/ProjectPicker'
import { RollingNumber } from '@/components/ui/motion-primitives'
import { resolveDeclaredStageReference, type StageReference } from '@/lib/workspaces/stageReference'
import { useTr } from '@/lib/i18n/client'

interface PipelineStep {
  id: string
  number: number
  title: string
  description: string
  href: string
  icon: LucideIcon
}

const PIPELINE_STEPS: PipelineStep[] = [
  {
    id: 'horizontal',
    number: 1,
    title: 'Horizontal Alignment',
    description: 'Design horizontal curves — simple, compound, reverse, and clothoid spiral transitions (TS→SC→CS→ST). Computes tangent lengths, curve lengths, deflection angles, and chainage.',
    href: '/tools/curves',
    icon: Route,
  },
  {
    id: 'vertical',
    number: 2,
    title: 'Vertical Alignment',
    description: 'Design vertical curves with AASHTO Green Book K-factor compliance. Multi-VIP alignment, crest/sag curves, stopping sight distance checks, profile generation.',
    href: '/tools/vertical-curve-designer',
    icon: TrendingUp,
  },
  {
    id: 'sections',
    number: 3,
    title: 'Cross-Sections',
    description: 'Generate cross-sections by sampling the TIN along the centerline at chainage intervals. Existing ground vs design formation levels.',
    href: '/tools/cross-sections',
    icon: Scissors,
  },
  {
    id: 'earthworks',
    number: 4,
    title: 'Earthworks & Mass-Haul',
    description: 'Compute cut/fill volumes using end-area or prismoidal methods. Generate mass-haul diagram. Corrected cross-section areas with zero-crossing split.',
    href: '/tools/earthworks',
    icon: Box,
  },
  {
    id: 'setting-out',
    number: 5,
    title: 'Setting-Out',
    description: 'Compute stakeout coordinates for construction. Design points, offset points, and chainage stations with RDM 1.1 tolerance checks (±25mm H, ±15mm V).',
    href: '/tools/setting-out',
    icon: Crosshair,
  },
  {
    id: 'export',
    number: 6,
    title: 'Export',
    description: 'LandXML (Civil 3D / 12d), IFC 4.3 (IfcAlignment for Bentley/Autodesk), DXF (AutoCAD), machine control (3D TIN + alignment for Leica/Trimble), stakeout CSV.',
    href: '/tools/civil-export',
    icon: Download,
  },
]

const contextSchema = z.object({ data: z.object({ referenceSystem: z.unknown().optional(), referenceHash: z.string().regex(/^[a-f0-9]{64}$/) }) })
const notesSchema = z.object({ version: z.literal(1), reviewed: z.array(z.string()).max(20) }).strict()
const buttonClass = 'inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--border-color)] px-3 py-2 text-sm hover:bg-[var(--bg-secondary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]'

export default function RoadDesignWorkflowPage() {
  const tr = useTr()
  const { data: session, status } = useSession()
  if (status === 'loading') return <p role="status" className="p-6">{tr('ui.checkingAccount')}</p>
  const userId = session?.user?.id
  if (status !== 'authenticated' || !userId) return <div className="mx-auto max-w-5xl px-4 py-8">
    <PageHeader title="Road design workflow" subtitle="Review this project's design steps and handover." />
    <p><Link href="/login?next=%2Fengineering-workflow" className="underline">Sign in</Link> to choose a project. Review notes are kept separately for each account on this device.</p>
  </div>
  return <ProjectSelection key={userId} userId={userId} />
}

function ProjectSelection({ userId }: { userId: string }) {
  const [projectId, setProjectId] = useState<string | null>(null)
  const onPick = useCallback((id: string) => setProjectId(id), [])
  if (!projectId) return <ProjectPicker onPick={onPick} title="Road design workflow" subtitle="Choose the project whose design steps you want to review." />
  return <div className="mx-auto max-w-5xl px-4 py-8 md:px-6">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <Link href={`/project/${encodeURIComponent(projectId)}`} className="text-sm underline">Project workspace</Link>
      <button type="button" className={buttonClass} onClick={() => setProjectId(null)}>Change project</button>
    </div>
    <PageHeader title="Road design workflow" subtitle="Review this project's horizontal and vertical design, sections, earthworks, setting-out and handover." />
    <ProjectReference key={projectId} userId={userId} projectId={projectId} />
  </div>
}

function ProjectReference({ userId, projectId }: { userId: string; projectId: string }) {
  const [attempt, setAttempt] = useState(0)
  const [context, setContext] = useState<{ reference: StageReference; hash: string } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    setContext(null); setError('')
    void (async () => {
      try {
        const response = await fetch(`/api/project/${encodeURIComponent(projectId)}/point-imports`, { cache: 'no-store', signal: controller.signal })
        const raw: unknown = await response.json()
        const parsed = contextSchema.safeParse(raw)
        if (!response.ok || !parsed.success) throw new Error('Could not load the project reference. Check your connection and project access, then retry.')
        if (!controller.signal.aborted) setContext({ reference: resolveDeclaredStageReference(parsed.data.data.referenceSystem), hash: parsed.data.data.referenceHash })
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load the project reference.')
      }
    })()
    return () => controller.abort()
  }, [projectId, attempt])
  if (error) return <div className="space-y-3"><p role="alert">{error}</p><button type="button" className={buttonClass} onClick={() => setAttempt(value => value + 1)}>Retry project reference</button></div>
  if (!context) return <p role="status">Loading project reference…</p>
  return <ReviewChecklist key={context.hash} userId={userId} projectId={projectId} reference={context.reference} referenceHash={context.hash} />
}

function ReviewChecklist({ userId, projectId, reference, referenceHash }: { userId: string; projectId: string; reference: StageReference; referenceHash: string }) {
  const storageKey = `metardu:road-review:v1:${encodeURIComponent(userId)}:${encodeURIComponent(projectId)}:${referenceHash}`
  const [reviewed, setReviewed] = useState<string[]>([])
  const [storageError, setStorageError] = useState('')
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      if (!saved) return
      const parsed = notesSchema.safeParse(JSON.parse(saved) as unknown)
      if (!parsed.success) throw new Error('Invalid review notes')
      setReviewed([...new Set(parsed.data.reviewed.filter(id => PIPELINE_STEPS.some(step => step.id === id)))])
    } catch { setStorageError('Saved review notes could not be read. Existing device data was kept.') }
  }, [storageKey])

  function saveNotes(next: string[]) {
    setReviewed(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify({ version: 1, reviewed: next }))
      setStorageError('')
    } catch { setStorageError('Could not save review notes on this device. They are available in this view only.') }
  }

  const progressPct = Math.round((reviewed.length / PIPELINE_STEPS.length) * 100)

  return <>
    <section aria-label="Saved project reference" className="mb-6 border-l-2 border-[var(--accent)] pl-4 text-sm">
      <p className="mb-1 text-[var(--text-muted)]">Saved project declaration</p>
      {reference.code ? <><p><code>{reference.code}</code> · {reference.name}</p><p className="mt-1">Height reference: {reference.verticalDatum || 'Not declared'}</p></> : <p>Reference system not set</p>}
      {!reference.code && <p className="mt-2">Declare the project's reference before using coordinates for design or setting-out.</p>}
    </section>

    <section aria-label="Device review notes" className="mb-6 text-sm leading-relaxed">
      <div className="flex items-center justify-between mb-2">
        <p className="font-medium tabular-nums">{reviewed.length} of {PIPELINE_STEPS.length} review notes checked on this device</p>
        <RollingNumber value={progressPct} suffix="%" className="text-sm font-bold text-[var(--accent)]" />
      </div>
      <div className="w-full bg-[var(--bg-tertiary)] rounded-full h-2.5 overflow-hidden" role="progressbar" aria-valuenow={reviewed.length} aria-valuemin={0} aria-valuemax={PIPELINE_STEPS.length} aria-label="Review notes checked">
        <div className="bg-[var(--accent)] h-2.5 rounded-full transition-all duration-500" style={{ width: `${progressPct}%` }} />
      </div>
      <p className="mt-2 text-[var(--text-secondary)]">Review notes do not establish computed results, field verification or approval. They apply to this project and its saved reference; each tool keeps its own project outputs.</p>
      {storageError && <p role="alert" className="mt-3">{storageError}</p>}
    </section>

    <ol className="space-y-3">
      {PIPELINE_STEPS.map((step) => {
        const Icon = step.icon, isReviewed = reviewed.includes(step.id)
        return <li key={step.id} className="flex items-start gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] p-4 md:gap-4">
          <button type="button" className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            aria-label={`Mark ${step.title} as reviewed`} aria-pressed={isReviewed}
            onClick={() => saveNotes(isReviewed ? reviewed.filter(id => id !== step.id) : [...reviewed, step.id])}>
            {isReviewed ? <CheckCircle2 aria-hidden="true" className="h-6 w-6 text-[var(--accent)]" /> : <Circle aria-hidden="true" className="h-6 w-6 text-[var(--text-muted)]" />}
          </button>
          <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${isReviewed ? 'bg-[color-mix(in_srgb,var(--accent)_15%,transparent)]' : 'bg-[var(--bg-tertiary)]'}`}>
            <Icon aria-hidden="true" className={`w-5 h-5 ${isReviewed ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold">{step.number}. {step.title}</h2>
            </div>
            <p className="mb-2 text-sm leading-relaxed text-[var(--text-secondary)]">{step.description}</p>
            <p className="mb-2 text-xs text-[var(--text-muted)]">Standalone tool: select and review its source data separately inside the tool.</p>
            <Link aria-label={`Open ${step.title}`} href={step.href} className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-[var(--accent)] underline underline-offset-4">Open tool <ArrowRight aria-hidden="true" className="h-3 w-3" /></Link>
          </div>
        </li>
      })}
    </ol>

    <div className="mt-6 flex justify-end">
      <button type="button" className={buttonClass} onClick={() => saveNotes([])}>Reset review notes</button>
    </div>

    <div className="mt-8 p-4 rounded-xl bg-blue-500/5 border border-blue-500/15">
      <h3 className="text-sm font-semibold text-blue-400 mb-2">How to use this pipeline</h3>
      <ol className="text-xs text-[var(--text-muted)] space-y-1 list-decimal list-inside">
        <li>Start at step 1 — design your horizontal alignment (curves, spirals)</li>
        <li>Proceed to vertical alignment — design crest/sag curves with K-factor checks</li>
        <li>Generate cross-sections from your TIN along the centerline</li>
        <li>Compute earthworks volumes (cut/fill, mass-haul diagram)</li>
        <li>Generate setting-out coordinates for construction</li>
        <li>Export to LandXML (Civil 3D), IFC 4.3, DXF, or machine control format</li>
      </ol>
      <p className="text-xs text-[var(--text-muted)] mt-3">
        METARDU is a field-to-design handoff toolkit — use it to compute field data and
        export to Civil 3D / 12d for detailed design. The math is verified against
        AASHTO Green Book 2018 and RDM 1.3. Ticking a review note above only records
        that you reviewed the step on this device; it is never evidence that the
        computation was run or passed.
      </p>
    </div>
  </>
}
