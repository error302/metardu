'use client';

/**
 * FieldDataCollector — unified field data collection experience
 *
 * THE COMPONENT THAT MAKES METARDU BETTER THAN HI-TARGET/CHCNAV
 *
 * This is the purpose-built field data collector that orchestrates:
 *   1. Instrument connection (total station or GNSS rover)
 *   2. Station setup (IH, TH, backsight, atmospheric corrections)
 *   3. One-tap measurement capture (with haptic + audio feedback)
 *   4. Live QC (precision ratio, tolerance status per RDM 1.1)
 *   5. Stakeout mode (with audio guidance to target)
 *   6. Offline-first persistence (IndexedDB, auto-sync when online)
 *   7. Push-to-traverse (seamless handoff to adjustment)
 *
 * Why this beats Hi-Target/CHCNAV:
 *   - Works on ANY device (phone, tablet, laptop) — no Windows-only lock-in
 *   - Cloud sync — measurements appear on the office computer instantly
 *   - Rigorous QC — live tolerance checking per Survey Regulations 1994
 *   - Deed plan integration — push directly to deed plan generator
 *   - Multi-user — field crew + office crew see the same data
 *   - PWA — installable, offline-first, sunlight-readable field mode
 */

import { useState, useEffect, useCallback, useMemo } from 'react'
import Link from 'next/link'
import { useSession } from 'next-auth/react'
import { Settings, Target, List, Cloud, ChevronRight, X, Volume2, VolumeX, Check, Crosshair, Satellite, Keyboard } from 'lucide-react'
import { FieldConnectionBar } from './FieldConnectionBar'
import { FieldMeasureButton } from './FieldMeasureButton'
import { ManualPointEntry } from './ManualPointEntry'
import { FieldObservationList } from './FieldObservationList'
import { FieldStationSetup } from './FieldStationSetup'
import { RoadFieldCodeSelector } from './RoadFieldCodeSelector'
import { FeatureCodePicker } from './FeatureCodePicker'
import { useFieldSessionState, useFieldSession } from '@/hooks/useFieldSessionState'
import { ToleranceBadge } from '@/components/survey/ToleranceBadge'
import { InstrumentConnectionPanel } from '@/components/InstrumentConnectionPanel'
import { GNSSQualityReport } from '@/components/survey/GNSSQualityReport'
import type { FieldInstrumentReading, FieldSessionState, SurveyType } from '@/lib/field/fieldSession'
import { startFieldAutoDelivery } from '@/lib/field/autoDelivery'
import type { RoadFieldFeatureCode, RoadFieldPlan } from '@/types/engineering'
import { buildRoadFieldStations, formatRoadChainage, parseRoadFieldPlan, resolveRoadFieldPlanCrsCode, roadFieldPlanCrsIsBoundToProject, summarizeRoadStationCaptures } from '@/lib/engineering/roadFieldPlan'
import { appendFieldCorrectionAge, appendFieldCorrectionToken, appendFieldPointCode, appendFieldPointId, appendFieldQualityToken, nextFieldPointNumber } from '@/lib/field/pointIds'
import { assessFieldFix, verdictToken } from '@/lib/field/fixVerdict'
import { getCorrectionSnapshot } from '@/lib/gnss/correctionSession'
import { useInstrumentStore } from '@/stores/instrumentStore'
import { FixVerdictBadge } from './FixVerdictBadge'
import { apiGet } from '@/lib/api/client'
import { fieldProjectsSchema } from '@/lib/field/projectContext'
import { resolveStageReference } from '@/lib/workspaces/stageReference'
import { markOnboardingStepComplete } from '@/components/shared/OnboardingChecklist'

function isOfflinePlanFetchFailure(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  return error instanceof TypeError && /fetch|network|load failed/i.test(error.message)
}

interface FieldDataCollectorProps {
  projectId: string
  projectName?: string
  surveyType?: SurveyType
  roadSurvey?: boolean
}

type Panel = 'measure' | 'stakeout' | 'list' | 'sync' | null

export function FieldDataCollector({
  projectId,
  projectName,
  surveyType = 'cadastral',
  roadSurvey = false,
}: FieldDataCollectorProps) {
  const { data: authSession } = useSession()
  const actorId = authSession?.user?.id
  const sessionState = useFieldSessionState(projectId, surveyType, actorId)
  const session = useFieldSession(projectId, surveyType, actorId)

  const [showSetup, setShowSetup] = useState(!sessionState.setup)
  const [activePanel, setActivePanel] = useState<Panel>('measure')
  const [showInstrumentPanel, setShowInstrumentPanel] = useState(false)
  // The measurement source is chosen before any form is shown. Road surveys
  // keep their own plan-driven flow; everything else picks explicitly.
  const [measurementSource, setMeasurementSource] = useState<'total-station' | 'gnss' | 'manual' | null>(roadSurvey ? 'total-station' : null)
  const [gnssPoleHeight, setGnssPoleHeight] = useState('')
  const [activeFeatureCode, setActiveFeatureCode] = useState<string>('')
  const [roadFieldPlan, setRoadFieldPlan] = useState<RoadFieldPlan | null>(null)
  const [roadPlanLoading, setRoadPlanLoading] = useState(roadSurvey)
  const [roadPlanLoadError, setRoadPlanLoadError] = useState(false)
  const [roadPlanSource, setRoadPlanSource] = useState<'server_cached' | 'server_uncached' | 'offline_cache' | null>(null)
  const [roadPlanCachedAt, setRoadPlanCachedAt] = useState<string | null>(null)
  const [roadPlanCrsError, setRoadPlanCrsError] = useState<string | null>(null)
  const [roadProjectCrsCode, setRoadProjectCrsCode] = useState<string | null>(null)
  const [roadInstrumentCrsConfirmed, setRoadInstrumentCrsConfirmed] = useState(false)
  const [offlinePlanAcknowledged, setOfflinePlanAcknowledged] = useState(false)
  const [instrumentImportStatus, setInstrumentImportStatus] = useState<string | null>(null)
  const [activeRoadStationIndex, setActiveRoadStationIndex] = useState(0)
  const [stakeoutTarget, setStakeoutTarget] = useState<{ e: number; n: number; z: number } | null>(null)
  const [isSunlightMode, setIsSunlightMode] = useState(false)
  const [isLoadingMeasurements, setIsLoadingMeasurements] = useState(true)
  const [measurementsLoadFailed, setMeasurementsLoadFailed] = useState(false)
  const roadStations = useMemo(() => roadFieldPlan ? buildRoadFieldStations(roadFieldPlan) : [], [roadFieldPlan])
  const roadCaptureStatus = useMemo(
    () => roadFieldPlan ? summarizeRoadStationCaptures(roadStations, roadFieldPlan.featureCodes, sessionState.measurements) : [],
    [roadFieldPlan, roadStations, sessionState.measurements],
  )
  const capturedRoadStationCount = roadCaptureStatus.filter(station => station.pointCount > 0).length
  const activeRoadStation = roadStations[activeRoadStationIndex] ?? null
  const activeRoadStationStatus = roadCaptureStatus[activeRoadStationIndex]
  const nextUncapturedRoadStationIndex = useMemo(() => {
    if (roadCaptureStatus.length < 2) return null
    for (let offset = 1; offset < roadCaptureStatus.length; offset += 1) {
      const index = (activeRoadStationIndex + offset) % roadCaptureStatus.length
      if (roadCaptureStatus[index].pointCount === 0) return index
    }
    return null
  }, [activeRoadStationIndex, roadCaptureStatus])
  const pointIdPrefix = roadSurvey ? 'RD' : surveyType === 'cadastral' ? 'BP' : 'P'
  const nextPointNumber = useMemo(
    () => nextFieldPointNumber(pointIdPrefix, sessionState.measurements.map(measurement => measurement.pointId)),
    [pointIdPrefix, sessionState.measurements],
  )
  // Say whether this fix is good enough before the point is stored, not later
  // in the office: the crew cannot re-walk a boundary from memory.
  const latestReading = useInstrumentStore(state => state.latestPoint)
  // The badge reads the correction snapshot too, so a stale app-managed
  // correction stream shows the downgraded verdict before the crew shoots.
  const fixAssessment = useMemo(
    () => assessFieldFix(latestReading, getCorrectionSnapshot()),
    [latestReading],
  )

  // The checklist should reflect a real saved point, not an honour-system tick.
  useEffect(() => {
    if (sessionState.measurements.length > 0) markOnboardingStepComplete('add-survey-points')
  }, [sessionState.measurements.length])

  useEffect(() => {
    if (!roadSurvey) return
    let current = true
    const loadRoadPlan = async () => {
      setRoadPlanLoading(true)
      setRoadPlanLoadError(false)
      setRoadFieldPlan(null)
      setRoadPlanSource(null)
      setRoadPlanCachedAt(null)
      setRoadPlanCrsError(null)
      setRoadProjectCrsCode(null)
      setRoadInstrumentCrsConfirmed(false)
      setOfflinePlanAcknowledged(false)
      setInstrumentImportStatus(null)

      const loadOfflineCopy = async () => {
        const { getCachedRoadFieldPlan } = await import('@/lib/offline/fieldBookDB')
        const cached = await getCachedRoadFieldPlan(projectId)
        const cachedPlan = parseRoadFieldPlan(cached?.plan)
        if (!cached || !cachedPlan || !Number.isFinite(Date.parse(cached.cachedAt))) {
          if (current) {
            setRoadFieldPlan(null)
            setRoadPlanLoadError(true)
          }
          return
        }
        if (current) {
          setRoadFieldPlan(cachedPlan)
          setRoadPlanSource('offline_cache')
          setRoadPlanCachedAt(cached.cachedAt)
          const cachedCrsCode = resolveRoadFieldPlanCrsCode(cachedPlan.projectCrs)
          const isCrsBound = roadFieldPlanCrsIsBoundToProject(cachedPlan.projectCrs, cached.projectCrsCode)
          setRoadProjectCrsCode(isCrsBound ? cachedCrsCode : null)
          setRoadPlanCrsError(isCrsBound
            ? null
            : 'This offline plan has no verified project CRS binding. Reopen the collector online to validate and cache it before collecting GNSS points.')
          setActiveRoadStationIndex(0)
          setRoadPlanLoadError(false)
        }
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        try {
          await loadOfflineCopy()
        } catch {
          if (current) {
            setRoadFieldPlan(null)
            setRoadPlanLoadError(true)
          }
        } finally {
          if (current) setRoadPlanLoading(false)
        }
        return
      }

      try {
        const context = await apiGet('/api/field/projects?projectId='+encodeURIComponent(projectId)+'&includePlan=1',fieldProjectsSchema,{ttlMs:0})
        const result={ data:context.projects }
        const engineeringData = result.data?.[0]?.engineering_data
        const planValue = typeof engineeringData === 'object' && engineeringData !== null
          ? (engineeringData as { roadFieldPlan?: unknown }).roadFieldPlan
          : undefined
        const plan = parseRoadFieldPlan(planValue)
        if (!plan) {
          const { deleteCachedRoadFieldPlan } = await import('@/lib/offline/fieldBookDB')
          await deleteCachedRoadFieldPlan(projectId).catch(() => undefined)
          if (current) {
            setRoadFieldPlan(null)
            setRoadPlanSource(null)
            setRoadPlanCachedAt(null)
            setRoadPlanLoadError(false)
          }
          return
        }

        const declaredReference = context.projects[0]?.reference_system ?? null
        const projectRow = result.data?.[0]
        const projectReference = resolveStageReference(
          declaredReference,
          {
            datum: typeof projectRow?.datum === 'string' ? projectRow.datum : null,
            utm_zone: typeof projectRow?.utm_zone === 'number' ? projectRow.utm_zone : null,
            hemisphere: typeof projectRow?.hemisphere === 'string' ? projectRow.hemisphere : null,
          },
        )
        const planCrsCode = resolveRoadFieldPlanCrsCode(plan.projectCrs)
        let crsError: string | null = null
        if (!projectReference.code) {
          crsError = 'The project has no valid reference system. Set it in Project Settings before collecting road points.'
        } else if (!planCrsCode) {
          crsError = 'The saved road plan CRS is not a supported projected EPSG code. Reopen and save the field plan using the project CRS.'
        } else if (planCrsCode !== projectReference.code) {
          crsError = `The saved road plan uses ${planCrsCode}, but the project reference system is ${projectReference.code}. Update the field plan before collecting.`
        }
        const validatedProjectCrsCode = crsError ? null : projectReference.code

        let cachedAt: string | null = null
        let source: 'server_cached' | 'server_uncached' = 'server_uncached'
        if (validatedProjectCrsCode) {
          try {
            const { cacheRoadFieldPlan } = await import('@/lib/offline/fieldBookDB')
            const projectName = typeof projectRow?.name === 'string' ? projectRow.name : undefined
            const cached = await cacheRoadFieldPlan(projectId, plan, validatedProjectCrsCode, projectName)
            cachedAt = cached.cachedAt
            source = 'server_cached'
          } catch {
            // Keep the online plan usable, but tell the operator this device is not prepared for offline reopening.
          }
        }
        if (current) {
          setRoadFieldPlan(plan)
          setRoadPlanSource(source)
          setRoadPlanCachedAt(cachedAt)
          setRoadPlanCrsError(crsError)
          setRoadProjectCrsCode(validatedProjectCrsCode)
          setActiveRoadStationIndex(0)
        }
      } catch (error) {
        if (isOfflinePlanFetchFailure(error)) {
          try {
            await loadOfflineCopy()
          } catch {
            if (current) {
              setRoadFieldPlan(null)
              setRoadPlanLoadError(true)
            }
          }
          return
        }
        if (current) {
          setRoadFieldPlan(null)
          setRoadPlanSource(null)
          setRoadPlanCachedAt(null)
          setRoadPlanLoadError(true)
        }
      } finally {
        if (current) setRoadPlanLoading(false)
      }
    }
    void loadRoadPlan()
    return () => { current = false }
  }, [projectId, roadSurvey])

  useEffect(() => {
    if (roadSurvey && roadFieldPlan?.featureCodes.length) {
      setActiveFeatureCode(roadFieldPlan.featureCodes[0])
    }
  }, [roadSurvey, roadFieldPlan])

  // Load existing measurements before capture so resumed sessions do not reuse
  // point IDs and a failed local read cannot silently begin a duplicate sequence.
  const loadMeasurements = useCallback(async () => {
    setIsLoadingMeasurements(true)
    setMeasurementsLoadFailed(false)
    const loaded = await session.loadMeasurements()
    const hasKnownMeasurements = session.getSnapshot().measurements.length > 0
    const ready = loaded || hasKnownMeasurements
    setMeasurementsLoadFailed(!ready)
    setIsLoadingMeasurements(false)
  }, [session])

  useEffect(() => {
    void loadMeasurements()
  }, [loadMeasurements])

  // Use a stable cadence. Sync completion must not schedule a failing record
  // again every two seconds; permanent failures need an explicit operator retry.
  useEffect(() => {
    if(!sessionState.isOnline)return
    return startFieldAutoDelivery(session)
  }, [sessionState.isOnline, session])

  const handleCapture = useCallback(async (pointId: string, code?: string, manual?: { easting: number; northing: number; elevation?: number }, extraNotes?: string): Promise<boolean> => {
    if (sessionState.measurements.some(measurement => measurement.pointId === pointId)) return false
    const baseCaptureNotes = roadSurvey
      ? `ROAD_CODE=${code ?? 'UNCODED'}; CHAINAGE_M=${activeRoadStation ?? 'UNSET'}`
      // `CODE=` (not bare text) so the office can read the code back and send
      // the point to its CAD layer without guessing.
      : appendFieldPointCode(undefined, code)
    // Session-level capture context (e.g. the GNSS pole height) rides the same
    // machine-readable notes channel as the source and QC tokens.
    const captureNotes = [baseCaptureNotes || undefined, extraNotes?.trim() || undefined].filter(Boolean).join('; ')
    let notes: string
    let captureReading: FieldInstrumentReading | undefined
    if (manual) {
      // Keyed coordinates carry no GNSS fix to vouch for them, so no QC
      // verdict is invented; the manual source is recorded instead.
      captureReading = {
        id: crypto.randomUUID(),
        pointName: pointId,
        source: 'manual',
        easting: manual.easting,
        northing: manual.northing,
        ...(manual.elevation !== undefined ? { elevation: manual.elevation } : {}),
        timestamp: new Date(),
      }
      notes = appendFieldPointId([captureNotes || undefined, 'INSTRUMENT_SOURCE=manual'].filter(Boolean).join('; '), pointId)
    } else {
      // The verdict and the correction provenance are read at the moment of
      // capture, not from a rendered badge: the point must carry what was true
      // when it was stored.
      const corrections = getCorrectionSnapshot()
      const captureAssessment = assessFieldFix(latestReading, corrections)
      // QC= records the fix verdict at capture time, so a stored point remains
      // traceable to its GNSS quality instead of arriving uncoded in the office.
      const codedNotes = appendFieldQualityToken(captureNotes || undefined, verdictToken(captureAssessment.verdict))
      const correctionNotes = appendFieldCorrectionAge(
        appendFieldCorrectionToken(codedNotes, corrections.active ? corrections.mountpoint : null),
        corrections.active ? corrections.ageSeconds : null,
      )
      notes = appendFieldPointId(correctionNotes, pointId)
    }
    const measurement = await session.captureMeasurement({
      pointId,
      notes,
      ...(captureReading ? { reading: captureReading } : {}),
      projectCrs: roadSurvey ? roadProjectCrsCode ?? undefined : undefined,
      coordinateCrs: roadSurvey && roadInstrumentCrsConfirmed ? roadProjectCrsCode ?? undefined : undefined,
    })
    return measurement !== null
  }, [session, sessionState.measurements, roadSurvey, activeRoadStation, roadProjectCrsCode, roadInstrumentCrsConfirmed, latestReading])

  const handleImportPoints = useCallback(async (points: FieldInstrumentReading[]) => {
    if (isLoadingMeasurements || measurementsLoadFailed || !sessionState.setup) {
      setInstrumentImportStatus('Finish station setup and load saved points before importing instrument readings.')
      return
    }
    if (roadSurvey && (!roadFieldPlan || !roadProjectCrsCode || activeRoadStation === null || !activeFeatureCode)) {
      setInstrumentImportStatus('The road plan, project CRS, chainage and feature code must be ready before importing a point.')
      return
    }

    const existingMeasurements = session.getSnapshot().measurements
    const savedReadingIds = new Set(existingMeasurements.flatMap(measurement => {
      const match = /(?:^|;\s*)INSTRUMENT_READING_ID=([^;]*)/.exec(measurement.notes ?? '')
      return match?.[1]?.trim() ? [match[1].trim()] : []
    }))
    const usedPointIds = existingMeasurements.map(measurement => measurement.pointId)
    let saved = 0
    let skipped = 0

    for (const point of points) {
      if (!point.id || savedReadingIds.has(point.id)) {
        skipped += 1
        continue
      }
      if (roadSurvey && point.source !== 'nmea' && !roadInstrumentCrsConfirmed) {
        skipped += 1
        continue
      }

      const pointId = `${pointIdPrefix}${nextFieldPointNumber(pointIdPrefix, usedPointIds)}`
      const safeReadingId = point.id.replace(/[;\r\n]/g, ' ').slice(0, 100)
      const safePointName = point.pointName.replace(/[;\r\n]/g, ' ').slice(0, 100)
      const captureNotes = roadSurvey
        ? `ROAD_CODE=${activeFeatureCode}; CHAINAGE_M=${activeRoadStation}`
        : appendFieldPointCode(undefined, activeFeatureCode || undefined)
      // Imported readings keep their own per-point fix verdict rather than the
      // live instrument badge shown on the collector; the correction state is
      // the live session at import time.
      const corrections = getCorrectionSnapshot()
      const codedNotes = appendFieldQualityToken(captureNotes || undefined, verdictToken(assessFieldFix(point, corrections).verdict))
      const correctionNotes = appendFieldCorrectionAge(
        appendFieldCorrectionToken(codedNotes, corrections.active ? corrections.mountpoint : null),
        corrections.active ? corrections.ageSeconds : null,
      )
      const notes = appendFieldPointId(
        [correctionNotes, `INSTRUMENT_READING_ID=${safeReadingId}`, `INSTRUMENT_POINT_NAME=${safePointName}`, `INSTRUMENT_SOURCE=${point.source}`]
          .filter(Boolean)
          .join('; '),
        pointId,
      )
      const reading: FieldInstrumentReading = point
      const measurement = await session.captureMeasurement({
        pointId,
        reading,
        notes,
        projectCrs: roadSurvey ? roadProjectCrsCode ?? undefined : undefined,
        coordinateCrs: roadSurvey && point.source !== 'nmea' && roadInstrumentCrsConfirmed
          ? roadProjectCrsCode ?? undefined
          : undefined,
      })
      if (measurement) {
        saved += 1
        savedReadingIds.add(point.id)
        usedPointIds.push(pointId)
      } else {
        skipped += 1
      }
    }

    setInstrumentImportStatus(
      saved > 0
        ? `Saved ${saved} instrument point${saved === 1 ? '' : 's'}${skipped ? `; ${skipped} skipped` : ''}.`
        : `No instrument points saved${skipped ? `; ${skipped} skipped` : ''}. Check the point coordinates, CRS confirmation and station setup, then retry.`,
    )
  }, [
    isLoadingMeasurements,
    measurementsLoadFailed,
    sessionState.setup,
    session,
    roadSurvey,
    roadFieldPlan,
    roadProjectCrsCode,
    activeRoadStation,
    activeFeatureCode,
    roadInstrumentCrsConfirmed,
    pointIdPrefix,
  ])

  const handleSetupComplete = useCallback((setup: typeof sessionState.setup) => {
    if (setup) {
      session.setupStation(setup)
      setShowSetup(false)
      setActivePanel('measure')
    }
  }, [session, sessionState])

  const handleSync = useCallback(() => {
    session.syncNow()
  }, [session])

  const handleSupersedeMeasurement = useCallback(async (id: string, reason: string) => {
    if (!actorId) throw new Error('Sign in again before superseding this observation. The original record is unchanged.')
    await session.supersedeMeasurement(id, { by: actorId, reason })
  }, [actorId, session])

  // ─── Setup Screen ────────────────────────────────────────────────────────
  // ─── Measurement Source Chooser ──────────────────────────────────────────
  // The source is chosen before any form: a GNSS crew must not face a
  // total-station backsight form, and keyed entry needs no instrument at all.
  if (!roadSurvey && measurementSource === null) {
    return (
      <div className="min-h-screen bg-[var(--bg-primary)] flex flex-col">
        <FieldConnectionBar
          isOnline={sessionState.isOnline}
          isSyncing={sessionState.isSyncing}
          pendingSyncCount={sessionState.pendingSyncCount}
          onSyncClick={handleSync}
          onConnectClick={() => setShowInstrumentPanel(true)}
        />
        <div className="flex-1 overflow-y-auto p-4 max-w-2xl mx-auto w-full">
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">Choose the measurement source</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Pick how this session captures points. The active project and anything you enter stay in place during connection attempts.
          </p>
          <div className="mt-4 grid gap-3" role="group" aria-label="Measurement source">
            <button
              type="button"
              onClick={() => { setMeasurementSource('total-station'); setShowSetup(true) }}
              className="flex min-h-14 items-center gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-4 py-3 text-left transition-colors hover:border-[var(--accent)]"
            >
              <Crosshair className="h-5 w-5 shrink-0 text-[var(--accent)]" aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-[var(--text-primary)]">Total station</span>
                <span className="block text-xs text-[var(--text-secondary)]">Station setup with backsight, prism and instrument heights</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => { setMeasurementSource('gnss'); setShowSetup(!sessionState.setup) }}
              className="flex min-h-14 items-center gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-4 py-3 text-left transition-colors hover:border-[var(--accent)]"
            >
              <Satellite className="h-5 w-5 shrink-0 text-[var(--accent)]" aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-[var(--text-primary)]">GNSS rover</span>
                <span className="block text-xs text-[var(--text-secondary)]">Receiver fix, pole height, and reported accuracy — no backsight form</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => { setMeasurementSource('manual'); setShowSetup(!sessionState.setup) }}
              className="flex min-h-14 items-center gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-4 py-3 text-left transition-colors hover:border-[var(--accent)]"
            >
              <Keyboard className="h-5 w-5 shrink-0 text-[var(--accent)]" aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-[var(--text-primary)]">Manual entry</span>
                <span className="block text-xs text-[var(--text-secondary)]">Keyed coordinates — no instrument needed</span>
              </span>
            </button>
            <div
              role="note"
              className="flex items-start gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-tertiary)] px-4 py-3 opacity-75"
            >
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-[var(--text-secondary)]">Import controller file</span>
                <span className="block text-xs text-[var(--text-muted)]">Not available in this release — raw controller files are imported from the office project page.</span>
              </span>
            </div>
          </div>
        </div>
        {showInstrumentPanel && (
          <InstrumentConnectionModal
            onClose={() => setShowInstrumentPanel(false)}
            importMode={roadSurvey ? 'latest' : 'all'}
            onImportPoints={handleImportPoints}
          />
        )}
      </div>
    )
  }

  // ─── Setup Screen ────────────────────────────────────────────────────────
  if (showSetup) {
    return (
      <div className="min-h-screen bg-[var(--bg-primary)] flex flex-col">
        <FieldConnectionBar
          isOnline={sessionState.isOnline}
          isSyncing={sessionState.isSyncing}
          pendingSyncCount={sessionState.pendingSyncCount}
          onSyncClick={handleSync}
          onConnectClick={() => setShowInstrumentPanel(true)}
        />
        <div className="flex-1 overflow-y-auto p-4 max-w-2xl mx-auto w-full">
          <div className="mb-3 flex items-center justify-between gap-3">
            {projectName && <p className="break-words text-sm font-semibold">{projectName}</p>}
            <span className="flex shrink-0 items-center gap-3">
              {!roadSurvey && (
                <button
                  type="button"
                  onClick={() => { setMeasurementSource(null); setShowSetup(false) }}
                  className="min-h-11 text-sm font-semibold text-[var(--accent)]"
                >
                  Change source
                </button>
              )}
              {sessionState.setup && <button type="button" onClick={() => setShowSetup(false)} className="min-h-11 text-sm font-semibold text-[var(--accent)]">Back to collection</button>}
            </span>
          </div>
          {/* Connect first: an instrument can be joined before any station
              form is filled, reusing the existing connection panel. */}
          <button
            type="button"
            onClick={() => setShowInstrumentPanel(true)}
            className="mb-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-4 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]"
          >
            <Crosshair className="h-4 w-4 text-[var(--accent)]" aria-hidden />
            Connect instrument
          </button>
          <FieldStationSetup
            onComplete={handleSetupComplete}
            initialSetup={sessionState.setup}
          />
        </div>
        {showInstrumentPanel && (
          <InstrumentConnectionModal
            onClose={() => setShowInstrumentPanel(false)}
            importMode={roadSurvey ? 'latest' : 'all'}
            onImportPoints={handleImportPoints}
          />
        )}
      </div>
    )
  }

  // ─── Main Collector UI ───────────────────────────────────────────────────
  return (
    <div className={`min-h-screen flex flex-col ${isSunlightMode ? 'bg-white text-black font-bold border-b-4 border-black' : 'bg-[var(--bg-primary)]'}`}>
      {/* Connection Bar */}
      <FieldConnectionBar
        isOnline={sessionState.isOnline}
        isSyncing={sessionState.isSyncing}
        pendingSyncCount={sessionState.pendingSyncCount}
        onSyncClick={handleSync}
        onConnectClick={() => setShowInstrumentPanel(true)}
      />

      {/* Station Info Bar — total station; GNSS and manual have their own bars */}
      {(measurementSource === 'total-station' || roadSurvey) && (
      <div className={`flex items-center gap-2 px-4 py-2 border-b ${isSunlightMode ? 'bg-yellow-300 text-black border-black border-b-2 font-black' : 'bg-[var(--bg-secondary)] border-[var(--border-color)]'}`}>
        <div className="min-w-0 flex-1">
          {projectName && <p className="truncate text-sm font-semibold" title={projectName}>{projectName}</p>}
          <p className="truncate">
            <span className={`font-mono text-sm font-bold ${isSunlightMode ? 'text-black underline' : 'text-[var(--accent)]'}`}>
              {sessionState.setup?.stationName}
            </span>
            <span className="ml-2 hidden text-xs opacity-70 sm:inline">
              IH: {sessionState.setup?.instrumentHeight}m | TH: {sessionState.setup?.targetHeight}m
            </span>
          </p>
        </div>

        <button
          onClick={() => setIsSunlightMode(!isSunlightMode)}
          type="button"
          aria-pressed={isSunlightMode}
          className={`min-h-11 shrink-0 px-2 text-xs rounded font-bold border transition ${
            isSunlightMode ? 'bg-black text-white border-black shadow-lg' : 'bg-black/10 dark:bg-white/10 text-foreground border-white/20'
          }`}
          title="Toggle Sunlight High-Contrast Outdoor Mode"
        >
          Outdoor
        </button>
        <button
          onClick={() => setShowSetup(true)}
          type="button"
          className={`flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs transition-colors ${
            isSunlightMode ? 'text-black hover:text-gray-700' : 'text-[var(--text-secondary)] hover:text-[var(--accent)]'
          }`}
        >
          <Settings className="w-4 h-4" aria-hidden /> Setup
        </button>
      </div>
      )}

      {/* GNSS receiver bar — receiver, pole height, fix quality, accuracy */}
      {measurementSource === 'gnss' && (
        <GnssSessionBar
          poleHeight={gnssPoleHeight}
          onPoleHeightChange={setGnssPoleHeight}
          onConnect={() => setShowInstrumentPanel(true)}
          onSetup={() => setShowSetup(true)}
          onChangeSource={() => setMeasurementSource(null)}
        />
      )}

      {/* Manual entry bar — keyed coordinates with no instrument */}
      {measurementSource === 'manual' && (
        <div className="flex items-center gap-2 border-b border-[var(--border-color)] bg-[var(--bg-secondary)] px-4 py-2">
          <div className="min-w-0 flex-1">
            {projectName && <p className="truncate text-sm font-semibold" title={projectName}>{projectName}</p>}
            <span className="text-sm text-[var(--text-secondary)]">Manual entry — keyed coordinates, no instrument</span>
          </div>
          <button
            type="button"
            onClick={() => setShowSetup(true)}
            className="min-h-11 shrink-0 px-2 text-xs font-semibold text-[var(--text-secondary)]"
          >
            Setup
          </button>
          <button
            type="button"
            onClick={() => setMeasurementSource(null)}
            className="min-h-11 shrink-0 px-2 text-xs font-semibold text-[var(--accent)]"
          >
            Change source
          </button>
        </div>
      )}

      {roadSurvey && (
        <div className="border-b border-[var(--border-color)] bg-[var(--bg-secondary)] px-4 py-3">
          {roadPlanLoading ? (
            <p className="text-sm text-[var(--text-muted)]">Loading the saved road field plan…</p>
          ) : roadFieldPlan ? (
            <div className="space-y-3">
              {roadPlanCrsError && (
                <div role="alert" className="rounded-lg border border-red-500/50 bg-red-500/10 p-3 text-sm text-red-100">
                  <p>{roadPlanCrsError}</p>
                  <a href={`/project/${projectId}/engineering?step=field_plan`} className="mt-2 inline-block font-semibold underline underline-offset-2">Update the road field plan</a>
                </div>
              )}
              {roadPlanSource === 'offline_cache' && (
                <div role="alert" className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-100">
                  <p>
                    Offline copy saved <time dateTime={roadPlanCachedAt ?? undefined}>{roadPlanCachedAt ? new Date(roadPlanCachedAt).toLocaleString() : 'at an unknown time'}</time>.
                    It may not include later project edits. Check it against the issued field brief before collecting.
                  </p>
                  <label className="mt-2 flex min-h-11 items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={offlinePlanAcknowledged}
                      onChange={event => setOfflinePlanAcknowledged(event.target.checked)}
                      className="h-4 w-4 accent-amber-400"
                    />
                    I checked this copy against the field brief for this session.
                  </label>
                </div>
              )}
              {roadPlanSource === 'server_uncached' && (
                <p role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100">
                  The project plan loaded, but this device could not save an offline copy. Reopen the plan while online before leaving for the field.
                </p>
              )}
              {roadPlanSource === 'server_cached' && (
                <p role="status" className="text-xs text-[var(--text-muted)]">The current project plan is saved on this device for offline reopening.</p>
              )}
              <div role="group" aria-label="Road survey coordinate reference and control" className="grid gap-1 rounded-lg border border-[var(--border-color)] px-3 py-2 text-xs text-[var(--text-secondary)] sm:grid-cols-2">
                <p className="break-words"><span className="font-semibold">Project CRS:</span> {roadFieldPlan.projectCrs}</p>
                <p className="break-words"><span className="font-semibold">Control / benchmark:</span> {roadFieldPlan.controlReference}</p>
              </div>
              {roadProjectCrsCode && (
                <label className="flex min-h-11 items-center gap-2 rounded-lg border border-[var(--border-color)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={roadInstrumentCrsConfirmed}
                    onChange={event => setRoadInstrumentCrsConfirmed(event.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  Total-station coordinates are set in {roadProjectCrsCode}. GNSS readings are transformed from WGS 84.
                </label>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <label htmlFor="road-chainage-station" className="text-sm font-semibold text-[var(--text-primary)]">Chainage station</label>
                <select
                  id="road-chainage-station"
                  value={activeRoadStationIndex}
                  onChange={event => setActiveRoadStationIndex(Number(event.target.value))}
                  className="min-h-11 min-w-48 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-sm font-mono text-[var(--text-primary)]"
                >
                  {roadStations.map((chainage, index) => (
                    <option key={`${chainage}-${index}`} value={index}>
                      CH {formatRoadChainage(chainage)} · {index + 1}/{roadStations.length}
                    </option>
                  ))}
                </select>
                <span role="status" aria-live="polite" className="text-xs text-[var(--text-muted)]">
                  {capturedRoadStationCount} of {roadStations.length} planned stations have recorded points
                </span>
                <span className="text-xs text-[var(--text-muted)]">
                  {roadFieldPlan.leftExtentM == null && roadFieldPlan.rightExtentM == null
                    ? 'No cross-section extents entered'
                    : `Survey extents: L ${roadFieldPlan.leftExtentM ?? '—'} m · R ${roadFieldPlan.rightExtentM ?? '—'} m`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveRoadStationIndex(index => Math.max(0, index - 1))}
                  disabled={activeRoadStationIndex <= 0}
                  className="min-h-11 rounded-md border border-[var(--border-color)] px-3 text-sm font-medium text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Previous station
                </button>
                <button
                  type="button"
                  onClick={() => setActiveRoadStationIndex(index => Math.min(roadStations.length - 1, index + 1))}
                  disabled={activeRoadStationIndex >= roadStations.length - 1}
                  className="min-h-11 rounded-md border border-[var(--border-color)] px-3 text-sm font-medium text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next station
                </button>
                <button
                  type="button"
                  onClick={() => { if (nextUncapturedRoadStationIndex !== null) setActiveRoadStationIndex(nextUncapturedRoadStationIndex) }}
                  disabled={nextUncapturedRoadStationIndex === null}
                  className="min-h-11 rounded-md border border-[color-mix(in_srgb,var(--accent)_50%,transparent)] px-3 text-sm font-semibold text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next station with no recorded points
                </button>
                {activeRoadStation !== null && activeRoadStationStatus && (
                  <p className="text-xs text-[var(--text-muted)]" aria-live="polite">
                    CH {formatRoadChainage(activeRoadStation)}: {activeRoadStationStatus.pointCount} point{activeRoadStationStatus.pointCount === 1 ? '' : 's'} recorded
                    {activeRoadStationStatus.capturedFeatureCodes.length > 0
                      ? ` · ${activeRoadStationStatus.capturedFeatureCodes.join(', ')}`
                      : ''}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-sm text-amber-500">
              <span>{roadPlanLoadError ? 'Could not load a current road plan or a valid offline copy. Connect to the project or reopen this plan online before collecting.' : 'No valid road field plan is saved for this project.'}</span>
              <a href={`/project/${projectId}/engineering?step=field_plan`} className="font-semibold underline underline-offset-2">Open road field plan</a>
            </div>
          )}
        </div>
      )}

      {/* Live QC Badge (if tolerance status available) */}
      {sessionState.toleranceStatus && (
        <div className="px-4 py-2 bg-[var(--bg-secondary)] border-b border-[var(--border-color)]">
          <ToleranceBadge result={sessionState.toleranceStatus} compact />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
        {activePanel === 'measure' && (
          <div className="flex w-full flex-col items-center px-4 py-4 sm:py-8">
            {roadSurvey && roadFieldPlan && (
              <div className="mb-5 w-full flex justify-center">
                <RoadFieldCodeSelector
                  codes={roadFieldPlan.featureCodes}
                  value={activeFeatureCode as RoadFieldFeatureCode}
                  capturedCodes={activeRoadStationStatus?.capturedFeatureCodes ?? []}
                  sunlightMode={isSunlightMode}
                  onChange={setActiveFeatureCode}
                />
              </div>
            )}
            {/* Measure Button */}
            {isLoadingMeasurements && <p role="status" className="mb-4 text-sm text-[var(--text-muted)]">Loading saved points before capture…</p>}
            {measurementsLoadFailed && (
              <div role="alert" className="mb-4 max-w-md rounded-lg border border-[color-mix(in_srgb,var(--error)_40%,transparent)] bg-[color-mix(in_srgb,var(--error)_10%,transparent)] p-3 text-center text-sm text-[var(--error)]">
                Saved points could not be loaded, so capture is paused to prevent duplicate point IDs.
                <button type="button" onClick={() => void loadMeasurements()} className="ml-2 font-semibold underline underline-offset-2">Retry</button>
              </div>
            )}
            {instrumentImportStatus && (
              <div
                role="status"
                aria-live="polite"
                className="mb-3 flex w-full max-w-md items-start justify-center gap-1 text-center text-sm text-[var(--text-secondary)]"
              >
                <p className="min-w-0 flex-1 py-1">{instrumentImportStatus}</p>
                <button
                  type="button"
                  onClick={() => setInstrumentImportStatus(null)}
                  aria-label="Dismiss import status"
                  className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
            )}
            {!roadSurvey && (measurementSource === 'gnss' || (measurementSource === 'total-station' && latestReading)) && (
              <FixVerdictBadge assessment={fixAssessment} sunlightMode={isSunlightMode} />
            )}
            {measurementSource !== 'manual' && (
            <FieldMeasureButton
              onCapture={(pointId) => handleCapture(
                pointId,
                activeFeatureCode || undefined,
                undefined,
                // The pole height is part of the GNSS observation record.
                measurementSource === 'gnss' && gnssPoleHeight.trim() !== ''
                  ? `ANTENNA_HEIGHT=${gnssPoleHeight.trim()}m`
                  : undefined,
              )}
              disabled={isLoadingMeasurements || measurementsLoadFailed || (roadSurvey && (!roadFieldPlan || roadPlanLoading || !roadProjectCrsCode || activeRoadStation === null || !activeFeatureCode || (roadPlanSource === 'offline_cache' && !offlinePlanAcknowledged)))}
              // GNSS capture needs a receiver fix, not a station orientation.
              stationSetup={measurementSource === 'gnss' ? true : !!sessionState.setup}
              pointIdPrefix={pointIdPrefix}
              nextPointNumber={nextPointNumber}
              featureCode={activeFeatureCode}
            />
            )}

            {/* Feature coding for non-road survey profiles. The code decides the
                CAD layer, so it is picked from the same table field-to-finish
                uses — not from ad-hoc labels nothing downstream understands. */}
            {!roadSurvey && (
              <div className="mt-4 flex w-full justify-center sm:mt-8">
                <FeatureCodePicker
                  value={activeFeatureCode}
                  onChange={setActiveFeatureCode}
                  surveyType={surveyType}
                  sunlightMode={isSunlightMode}
                  disabled={isLoadingMeasurements || measurementsLoadFailed}
                />
              </div>
            )}

            {/* Instrument Connection CTA */}
            {measurementSource !== 'manual' && !showInstrumentPanel && (
              <InstrumentPanelToggle onShow={() => setShowInstrumentPanel(true)} />
            )}

            {/* A crew must never be stuck because the instrument did not
                connect: keyed coordinates ride the same retained pipeline. */}
            {!roadSurvey && !isLoadingMeasurements && !measurementsLoadFailed && (
              <ManualPointEntry
                nextPointId={`${pointIdPrefix}${nextPointNumber}`}
                disabled={!sessionState.setup}
                disabledReason={!sessionState.setup ? 'Finish station setup first — complete the station setup panel, then record manual points. Manual coordinates still need a station to record from.' : undefined}
                onCapture={(reading) => handleCapture(`${pointIdPrefix}${nextPointNumber}`, activeFeatureCode || undefined, reading)}
              />
            )}
          </div>
        )}

        {activePanel === 'list' && (
          <div>
            {sessionState.measurements.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] px-4 py-3">
                <p className="text-sm text-[var(--text-secondary)]">
                  These points stay with this project for office review.
                </p>
                <Link
                  href={`/project/${projectId}/deliver`}
                  className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-[var(--accent)] underline-offset-2 hover:underline"
                >
                  Review & create client package
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            )}
            <FieldObservationList
              measurements={sessionState.measurements}
              onSupersede={handleSupersedeMeasurement}
            />
          </div>
        )}

        {activePanel === 'stakeout' && stakeoutTarget && (
          <StakeoutPanel
            target={stakeoutTarget}
            sessionState={sessionState}
            onClose={() => {
              session.deactivateStakeout()
              setStakeoutTarget(null)
              setActivePanel('measure')
            }}
          />
        )}

        {activePanel === 'stakeout' && !stakeoutTarget && (
          <div className="mx-auto max-w-md space-y-3 px-4 py-5">
            <h2 className="text-lg font-semibold">Set out project points</h2>
            <p className="text-sm text-[var(--text-secondary)]">Open Set Out to choose a target and review the live offsets.</p>
            <Link href={`/field/setout?projectId=${encodeURIComponent(projectId)}`} className="btn btn-primary inline-flex min-h-11 items-center gap-2">
              Open Set Out <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        )}

        {activePanel === 'sync' && (
          <SyncPanel
            sessionState={sessionState}
            onSync={handleSync}
            projectId={projectId}
          />
        )}
      </div>

      {/* Bottom Navigation */}
      <nav aria-label="Collector actions" className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[var(--border-color)] bg-[var(--bg-secondary)] pb-[env(safe-area-inset-bottom)] md:static">
        <NavButton
          active={activePanel === 'measure'}
          onClick={() => setActivePanel('measure')}
          icon={<Target className="w-5 h-5" />}
          label="Measure"
        />
        <NavButton
          active={activePanel === 'stakeout'}
          onClick={() => setActivePanel('stakeout')}
          icon={<Crosshair className="w-5 h-5" />}
          label="Set out"
        />
        <NavButton
          active={activePanel === 'list'}
          onClick={() => setActivePanel('list')}
          icon={<List className="w-5 h-5" />}
          label={`Points (${sessionState.measurements.length})`}
        />
        <NavButton
          active={activePanel === 'sync'}
          onClick={() => setActivePanel('sync')}
          icon={<Cloud className="w-5 h-5" />}
          label={sessionState.isOnline ? 'Sync' : 'Offline'}
          badge={sessionState.pendingSyncCount > 0 ? sessionState.pendingSyncCount : undefined}
        />
      </nav>

      {/* Instrument Connection Modal */}
      {showInstrumentPanel && (
        <InstrumentConnectionModal
          onClose={() => setShowInstrumentPanel(false)}
          importMode={roadSurvey ? 'latest' : 'all'}
          onImportPoints={handleImportPoints}
        />
      )}
    </div>
  )
}

// ─── Sub-components ─────────────────────────────────────────────────────────

/** The existing connection panel, presented consistently from every screen. */
function InstrumentConnectionModal({
  onClose,
  importMode,
  onImportPoints,
}: {
  onClose: () => void
  importMode: 'latest' | 'all'
  onImportPoints: (points: FieldInstrumentReading[]) => void | Promise<void>
}) {
  if (typeof window === 'undefined') return null
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center">
      <div className="bg-[var(--bg-primary)] w-full sm:max-w-2xl sm:rounded-xl rounded-t-xl max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--border-color)] bg-[var(--bg-primary)] p-4">
          <h3 className="font-semibold text-[var(--text-primary)]">Connect Instrument</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close connection panel"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="w-5 h-5" aria-hidden />
          </button>
        </div>
        <div className="p-4">
          <InstrumentConnectionPanel importMode={importMode} onImportPoints={onImportPoints} />
        </div>
      </div>
    </div>
  )
}

/** GNSS session bar: receiver identity, pole height, and the fix the
    receiver itself reports. Keyed from the shared instrument store — the
    same source the connection panel and capture pipeline use. */
function GnssSessionBar({
  poleHeight,
  onPoleHeightChange,
  onConnect,
  onSetup,
  onChangeSource,
}: {
  poleHeight: string
  onPoleHeightChange: (value: string) => void
  onConnect: () => void
  onSetup: () => void
  onChangeSource: () => void
}) {
  const { status, device, instrumentInfo, latestPoint } = useInstrumentStore()
  const isConnected = status === 'connected' || status === 'streaming'
  const receiverName = device?.name || instrumentInfo?.model || null
  const fixLabel = ({ 1: 'Single', 2: 'DGPS', 4: 'RTK Fixed', 5: 'RTK Float' } as Record<number, string>)[latestPoint?.quality ?? -1]
  const poleHeightValue = Number.parseFloat(poleHeight)
  // NMEA GGA quality codes map onto the labels the quality report understands;
  // unavailable metrics stay absent rather than being invented.
  const externalPosition = useMemo(() => latestPoint?.source === 'nmea' && latestPoint.latitude != null && latestPoint.longitude != null
    ? {
        lat: latestPoint.latitude,
        lng: latestPoint.longitude,
        altitude: latestPoint.elevation ?? 0,
        hdop: latestPoint.hdop ?? 0,
        satellites: latestPoint.satellites ?? 0,
        fixType: ({ 4: 'rtk_fixed', 5: 'rtk_float', 2: 'dgps', 1: 'gps' } as Record<number, string>)[latestPoint.quality ?? -1] ?? 'none',
        quality: latestPoint.quality ?? 0,
      }
    : null, [latestPoint])

  return (
    <div className="border-b border-[var(--border-color)] bg-[var(--bg-secondary)] px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Satellite className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--text-primary)]">
          {isConnected ? receiverName || 'GNSS receiver connected' : 'No receiver connected'}
        </span>
        {!isConnected && (
          <button
            type="button"
            onClick={onConnect}
            className="min-h-11 shrink-0 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]"
          >
            Connect receiver
          </button>
        )}
        <button
          type="button"
          onClick={onSetup}
          className="min-h-11 shrink-0 px-2 text-xs font-semibold text-[var(--text-secondary)]"
        >
          Setup
        </button>
        <button
          type="button"
          onClick={onChangeSource}
          className="min-h-11 shrink-0 px-2 text-xs font-semibold text-[var(--accent)]"
        >
          Change source
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
        <span aria-live="polite">
          {isConnected
            ? latestPoint?.source === 'nmea'
              ? `Fix: ${fixLabel ?? (latestPoint?.quality != null ? `code ${latestPoint.quality}` : 'waiting for readings')}`
              : 'No receiver reading yet'
            : 'Connect a receiver to capture GNSS points'}
        </span>
        {isConnected && latestPoint?.hdop != null && <span className="font-mono">HDOP {latestPoint.hdop.toFixed(1)}</span>}
        {isConnected && latestPoint?.satellites != null && <span className="font-mono">SAT {latestPoint.satellites}</span>}
      </div>
      <label htmlFor="gnss-pole-height" className="mt-3 flex min-h-11 items-center gap-3 text-sm text-[var(--text-secondary)]">
        <span className="shrink-0 font-medium">Pole height (m)</span>
        <input
          id="gnss-pole-height"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          value={poleHeight}
          onChange={event => onPoleHeightChange(event.target.value)}
          placeholder="e.g. 2.00"
          className="min-h-11 w-28 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-sm font-mono text-[var(--text-primary)]"
        />
        <span className="min-w-0 text-xs text-[var(--text-muted)]">
          {poleHeight.trim() !== '' && Number.isFinite(poleHeightValue)
            ? 'Recorded with every captured point as ANTENNA_HEIGHT.'
            : 'Left blank until you enter it — blank is recorded as absent, never as zero.'}
        </span>
      </label>
      {externalPosition && (
        <details className="mt-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)]">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            GNSS quality report
          </summary>
          <div className="px-2 pb-2">
            <GNSSQualityReport externalPosition={externalPosition} />
          </div>
        </details>
      )}
    </div>
  )
}

function NavButton({
  active,
  onClick,
  icon,
  label,
  disabled,
  badge,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  label: string
  disabled?: boolean
  badge?: number
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-current={active ? 'page' : undefined}
      className={`flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-2 transition-colors disabled:opacity-30 ${
        active
          ? 'text-[var(--accent)]'
          : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
      }`}
    >
      <div className="relative">
        {icon}
        {badge != null && badge > 0 && (
          <span className="absolute -top-1.5 -right-2 bg-[var(--accent)] text-[var(--bg-primary)] text-[9px] font-bold rounded-full min-w-[14px] h-[14px] flex items-center justify-center px-1">
            {badge}
          </span>
        )}
      </div>
      <span className="max-w-full truncate text-[10px] font-medium">{label}</span>
    </button>
  )
}

function InstrumentPanelToggle({ onShow }: { onShow: () => void }) {
  return (
    <button
      onClick={onShow}
      className="mt-6 flex min-h-11 items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-4 py-2 text-sm text-[var(--text-secondary)] hover:border-[color-mix(in_srgb,var(--accent)_30%,transparent)] hover:text-[var(--accent)]"
    >
      <Settings className="w-4 h-4" /> Connect Instrument
      <ChevronRight className="w-4 h-4" />
    </button>
  )
}

function StakeoutPanel({
  target,
  onClose,
}: {
  target: { e: number; n: number; z: number }
  sessionState: FieldSessionState
  onClose: () => void
}) {
  const [currentE, setCurrentE] = useState<string>('')
  const [currentN, setCurrentN] = useState<string>('')
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(true)
  const [lastSpoken, setLastSpoken] = useState<string>('')

  // Compute live distance and bearing to target
  const curE = parseFloat(currentE) || 0
  const curN = parseFloat(currentN) || 0
  const hasCurrent = !isNaN(curE) && !isNaN(curN) && curE !== 0 && curN !== 0

  const deltaE = target.e - curE
  const deltaN = target.n - curN
  const distToTarget = Math.hypot(deltaE, deltaN)
  let bearingToTarget = (Math.atan2(deltaE, deltaN) * 180) / Math.PI
  if (bearingToTarget < 0) bearingToTarget += 360

  const speakGuidance = useCallback((msg: string) => {
    if (!voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return
    window.speechSynthesis.cancel() // Stop previous speech
    const utterance = new SpeechSynthesisUtterance(msg)
    utterance.rate = 1.05
    utterance.pitch = 1.0
    window.speechSynthesis.speak(utterance)
    setLastSpoken(msg)
  }, [voiceEnabled])

  const triggerVoiceGuidance = () => {
    if (!hasCurrent) {
      speakGuidance('Enter current rover coordinates or connect GNSS receiver.')
      return
    }
    if (distToTarget <= 0.02) {
      speakGuidance('On target. Within 2 centimeters. Plumb and mark beacon.')
    } else if (distToTarget < 1.0) {
      speakGuidance(`Fine stakeout. Move ${(distToTarget * 100).toFixed(0)} centimeters at bearing ${bearingToTarget.toFixed(0)} degrees.`)
    } else {
      speakGuidance(`Move ${distToTarget.toFixed(1)} meters, bearing ${bearingToTarget.toFixed(0)} degrees.`)
    }
  }

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
          <Target className="w-5 h-5 text-[var(--accent)]" /> Voice-Guided Stakeout
        </h3>
        <button onClick={onClose} className="flex min-h-11 min-w-11 items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--error)]" aria-label="Close stakeout">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg p-4 space-y-2">
        <div className="text-xs text-[var(--text-muted)] uppercase tracking-wider">Target Beacon Coordinates</div>
        <div className="grid grid-cols-3 gap-2 font-mono text-sm">
          <div className="min-w-0 break-all"><span className="text-[var(--text-muted)] text-xs">E:</span> {target.e.toFixed(3)}</div>
          <div className="min-w-0 break-all"><span className="text-[var(--text-muted)] text-xs">N:</span> {target.n.toFixed(3)}</div>
          <div className="min-w-0 break-all"><span className="text-[var(--text-muted)] text-xs">Z:</span> {target.z.toFixed(3)}</div>
        </div>
      </div>

      {/* Rover Position Simulation / Live Readout */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-xs text-[var(--text-muted)] uppercase tracking-wider">Current Rover Position</div>
          <button
            onClick={() => setVoiceEnabled(!voiceEnabled)}
            className={`min-h-11 rounded border px-2 py-1 text-xs font-medium ${
              voiceEnabled ? 'bg-[color-mix(in_srgb,var(--accent)_15%,transparent)] text-[var(--accent)] border-[var(--accent)]' : 'bg-transparent text-[var(--text-muted)] border-[var(--border-color)]'
            }`}
          >
            {voiceEnabled ? <Volume2 className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" /> : <VolumeX className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />}
            {voiceEnabled ? 'Voice On' : 'Voice Muted'}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            className="input font-mono text-xs px-2 py-1.5"
            placeholder="Rover Easting (m)"
            value={currentE}
            onChange={(e) => setCurrentE(e.target.value)}
          />
          <input
            type="number"
            className="input font-mono text-xs px-2 py-1.5"
            placeholder="Rover Northing (m)"
            value={currentN}
            onChange={(e) => setCurrentN(e.target.value)}
          />
        </div>

        {hasCurrent && (
          <div className="p-3 bg-[var(--bg-secondary)] rounded-md border border-[var(--border-color)] space-y-1">
            <div className="flex justify-between items-center text-sm font-semibold">
              <span>Distance to Target:</span>
              <span className={`font-mono text-base ${distToTarget <= 0.02 ? 'text-[var(--success)]' : 'text-[var(--accent)]'}`}>
                {distToTarget.toFixed(3)} m
              </span>
            </div>
            <div className="flex justify-between items-center text-xs text-[var(--text-secondary)]">
              <span>Direction (Azimuth):</span>
              <span className="font-mono">{bearingToTarget.toFixed(1)}°</span>
            </div>
            {distToTarget <= 0.02 && (
              <div className="mt-2 text-center text-xs font-bold text-[var(--success)] bg-[color-mix(in_srgb,var(--success)_15%,transparent)] py-1 rounded">
                <Check className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" /> ON TARGET (Within 2cm tolerance)
              </div>
            )}
          </div>
        )}

        <button
          onClick={triggerVoiceGuidance}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded bg-[var(--accent)] py-2 text-xs font-bold text-[var(--bg-primary)] transition-colors hover:bg-[var(--accent-dim)]"
        >
          <Volume2 className="h-4 w-4" aria-hidden="true" /><span>Speak Navigation Guidance</span>
        </button>

        {lastSpoken && (
          <p className="text-[11px] text-[var(--text-muted)] italic text-center">
            "{lastSpoken}"
          </p>
        )}
      </div>
    </div>
  )
}

function SyncPanel({
  sessionState,
  onSync,
  projectId,
}: {
  sessionState: FieldSessionState
  onSync: () => void
  projectId: string
}) {
  return (
    <div className="p-4 space-y-4">
      <h3 className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
        <Cloud className="w-5 h-5 text-[var(--accent)]" /> Sync Status
      </h3>

      <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg p-4 space-y-3">
        <div className="flex justify-between">
          <span className="text-sm text-[var(--text-secondary)]">Connection</span>
          <span className={`text-sm font-medium ${sessionState.isOnline ? 'text-[var(--success)]' : 'text-[var(--error)]'}`}>
            {sessionState.isOnline ? 'Online' : 'Offline'}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-sm text-[var(--text-secondary)]">Pending</span>
          <span className="break-words text-right font-mono text-sm text-[var(--text-primary)]">
            {sessionState.pendingSyncCount} measurement{sessionState.pendingSyncCount !== 1 ? 's' : ''}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-sm text-[var(--text-secondary)]">Total captured</span>
          <span className="text-sm font-mono text-[var(--text-primary)]">
            {sessionState.measurements.length}
          </span>
        </div>
        {sessionState.lastSyncAt && (
          <div className="flex justify-between">
            <span className="text-sm text-[var(--text-secondary)]">Last sync</span>
            <span className="text-sm text-[var(--text-muted)]">
              {new Date(sessionState.lastSyncAt).toLocaleTimeString('en-KE')}
            </span>
          </div>
        )}
      </div>

      <button
        onClick={onSync}
        disabled={!sessionState.isOnline || sessionState.isSyncing || sessionState.pendingSyncCount === 0}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-3 font-semibold text-[var(--bg-primary)] hover:bg-[var(--accent-dim)] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Cloud className="w-4 h-4" />
        {sessionState.isSyncing ? 'Syncing…' : `Sync ${sessionState.pendingSyncCount} Pending`}
      </button>

      {sessionState.syncMessage&&<p role="status" className="text-sm text-[var(--text-secondary)] break-words">{sessionState.syncMessage}</p>}
      {sessionState.measurements.length > 0 && (
        <Link
          href={`/project/${projectId}/deliver`}
          className="flex min-h-11 items-center justify-center gap-1 rounded-lg border border-[var(--border-color)] px-4 py-3 font-semibold text-[var(--accent)] hover:bg-[var(--bg-secondary)]"
        >
          Review & create client package
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
      <p className="text-xs text-[var(--text-muted)]">
        Keep this working tab open and save a device export before leaving it.
        Delivery needs a matching server receipt. Rejected readings stay on this
        device for review; use Sync to retry after resolving the reported issue.
      </p>
    </div>
  )
}

// Crosshair is imported with the other lucide icons at the top of the file.
