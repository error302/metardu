'use client';
import { flushFieldBook } from '@/lib/survey/fieldBookSaveQueue';

import { useState, useCallback, useMemo, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ProjectParcelReview } from '@/components/documents/ParcelPlanExport'
import type { StageReference } from '@/lib/workspaces/stageReference';
import { useSession } from 'next-auth/react';
import { SurveyType } from '@/types/project';
import { SurveyWorkflow } from '@/types/workflow';
import { nextStepIndex } from '@/lib/workflows/workflowRegistry';
import {
  getWorkflowStatus,
  getWorkflowSteps,
  type ProjectWorkflowData,
} from '@/lib/workflows/projectWorkflowEngine';
import WorkflowStepper from '@/components/workspace/WorkflowStepper';
import WorkflowStepPanel, { type WorkflowAdvanceRequest, type WorkflowAdvanceResult } from '@/components/workspace/WorkflowStepPanel';
import type { QualityEvidence, WorkflowReviewOutcome } from '@/lib/workflows/projectWorkflowEvidence';
import EnhancedSplitLayout from '@/components/workspace/EnhancedSplitLayout';
import WorkspaceMap from '@/components/workspace/WorkspaceMap';
import ComputationLog from '@/components/workspace/ComputationLog';
import WorkflowQualityGate from '@/components/shared/WorkflowQualityGate';
import WorkflowOverviewPanel from '@/components/shared/WorkflowOverviewPanel';
import { CollaborationPanel } from '@/components/realtime/CollaborationPanel';
import { ProjectSharingPanel } from '@/components/realtime/ProjectSharingPanel';
import { useCollaboration } from '@/lib/realtime/useCollaboration';
import { QADashboard } from '@/components/dashboard/QADashboard';
import { BatchParcelImport } from '@/components/parcels/BatchParcelImport';
import { SkeletonRows } from '@/components/ui/motion-primitives';

interface ProjectProps {
  id: string;
  name: string;
  surveyType: SurveyType;
  workflowStep: number;
  maxUnlocked: number;
}

export interface ProjectBoundaryData {
    computation?: {source?:string;passes?:boolean};
    linear_misclosure?:number;
    perimeter_m?:number;
    adjustedStations?: Array<{
      pointName?: string;
      adjustedEasting?: number;
      adjustedNorthing?: number;
      originalEasting?: number;
      originalNorthing?: number;
      easting?: number;
      northing?: number;
    }> | null;
    stations?: Array<{
      pointName?: string;
      adjustedEasting?: number;
      adjustedNorthing?: number;
      easting?: number;
      northing?: number;
    }>;
}

interface Props {
  project: ProjectProps;
  workflow: SurveyWorkflow;
  boundaryData?: ProjectBoundaryData | null;
  reference: StageReference;
}

function isWorkflowData(value: unknown): value is ProjectWorkflowData {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;
  return typeof data.id === 'string'
    && typeof data.currentStep === 'number'
    && typeof data.maxUnlocked === 'number'
    && typeof data.pointCount === 'number'
    && typeof data.fieldbookEntryCount === 'number'
    && typeof data.hasComputationResults === 'boolean'
    && typeof data.toleranceAcknowledged === 'boolean'
    && typeof data.hasDeedPlan === 'boolean'
    && typeof data.hasSubmissionPackage === 'boolean';
}

function readWorkflowData(payload: unknown): ProjectWorkflowData | null {
  if (!payload || typeof payload !== 'object' || !('projectData' in payload)) return null;
  return isWorkflowData(payload.projectData) ? payload.projectData : null;
}

function readQualityEvidence(payload: unknown): QualityEvidence | null {
  if (!payload || typeof payload !== 'object' || !('quality' in payload)) return null;
  const quality = (payload as Record<string, unknown>).quality;
  if (!quality || typeof quality !== 'object') return null;
  const kind = (quality as Record<string, unknown>).kind;
  return kind === 'quality_check' || kind === 'cadastral_computation' || kind === 'unknown'
    ? quality as QualityEvidence
    : null;
}

function readReviewOutcome(payload: unknown): WorkflowReviewOutcome | null {
  if (!payload || typeof payload !== 'object' || !('reviewOutcome' in payload)) return null;
  const outcome = (payload as Record<string, unknown>).reviewOutcome;
  if (!outcome || typeof outcome !== 'object') return null;
  const value = outcome as Record<string, unknown>;
  return typeof value.id === 'string' && (value.outcome === 'passed' || value.outcome === 'failed_acknowledged')
    ? outcome as WorkflowReviewOutcome
    : null;
}

function readAdvanceResponse(payload: unknown): { newStep: number; maxUnlocked: number } | null {
  if (!payload || typeof payload !== 'object' || !('data' in payload)) return null;
  const data = (payload as Record<string, unknown>).data;
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  const status = record.status as Record<string, unknown> | null;
  return typeof record.newStep === 'number' && status && typeof status.maxUnlocked === 'number'
    ? { newStep: record.newStep, maxUnlocked: status.maxUnlocked }
    : null;
}

function readAdvanceError(payload: unknown): { error?: string; blockers?: string[] } {
  if (!payload || typeof payload !== 'object') return {};
  const record = payload as Record<string, unknown>;
  return {
    error: typeof record.error === 'string' ? record.error : undefined,
    blockers: Array.isArray(record.blockers) ? record.blockers.filter((item): item is string => typeof item === 'string') : undefined,
  };
}

export default function ProjectWorkspaceClient({ project, workflow, boundaryData, reference }: Props) {
  const router = useRouter();
  const { data: session } = useSession();

  const [currentStep, setCurrentStep] = useState(project.workflowStep);
  const [maxUnlocked, setMaxUnlocked] = useState(project.maxUnlocked);
  const [saving, setSaving] = useState(false);
  useEffect(() => {setCurrentStep(project.workflowStep);setMaxUnlocked(project.maxUnlocked);},[project.workflowStep,project.maxUnlocked]);

  // Workflow state machine data (fetched from API)
  const [workflowData, setWorkflowData] = useState<ProjectWorkflowData | null>(null);
  const [workflowQuality, setWorkflowQuality] = useState<QualityEvidence | null>(null);
  const [workflowReviewOutcome, setWorkflowReviewOutcome] = useState<WorkflowReviewOutcome | null>(null);
  const [workflowLoading, setWorkflowLoading] = useState(true);
  const [workflowError, setWorkflowError] = useState<string | null>(null);

  // Quality gate state
  const [qualityGateTarget, setQualityGateTarget] = useState<string | null>(null);

  // Overview panel state
  const [overviewOpen, setOverviewOpen] = useState(false);

  // Collaboration state

  const userId = (session?.user as { id?: string })?.id || '';
  const [remoteRevision, setRemoteRevision] = useState(0);
  const handleRecordsChanged = useCallback(() => { setRemoteRevision(value => value + 1); router.refresh(); }, [router]);

  const {
    collaborators,
    isConnected,
    sendChat,
    conflictWarnings,
    chatMessages,
    status: collaborationStatus,
    canChat,
  } = useCollaboration({
    projectId: project.id,
    userId,
    onRecordsChanged: handleRecordsChanged,
  });

  // Only server-acknowledged room messages enter the visible chat history.

  // Fetch workflow status from API on mount
  useEffect(() => {
    let cancelled = false;
    async function fetchStatus() {
      setWorkflowLoading(true);
      try {
        const res = await fetch(`/api/project/${project.id}/workflow`,{cache:'no-store'});
        if (!res.ok) {
          // Unknown evidence is shown as unknown (SW-002): no fabricated
          // zero counts or invented quality verdicts stand in for a load
          // failure. Any previously loaded evidence stays visible.
          if (!cancelled) {
            setWorkflowError(`Workflow evidence could not be loaded (server responded ${res.status}). Progress below is unavailable until it loads.`);
          }
          return;
        }
        const json: unknown = await res.json();
        const projectData = readWorkflowData(json);
        if (!cancelled && projectData) {
          setWorkflowData({...projectData,currentStep,maxUnlocked});
          setWorkflowQuality(readQualityEvidence(json));
          setWorkflowReviewOutcome(readReviewOutcome(json));
          setWorkflowError(null);
        } else if (!cancelled) {
          setWorkflowError('Workflow evidence could not be loaded (unexpected response). Progress below is unavailable until it loads.');
        }
      } catch {
        if (!cancelled) {
          setWorkflowQuality(null);
          setWorkflowReviewOutcome(null);
          setWorkflowError('Workflow evidence could not be loaded. Progress below is unavailable until it loads.');
        }
      } finally {
        if (!cancelled) setWorkflowLoading(false);
      }
    }
    fetchStatus();
    return () => { cancelled = true; };
  }, [project.id, project.name, project.surveyType, currentStep, maxUnlocked, boundaryData, remoteRevision]);

  const workflowStatus = useMemo(() => {
    if (!workflowData) return null;
    return getWorkflowStatus(workflowData);
  }, [workflowData]);

  // Forward movement always goes through the gated workflow POST. The route
  // rechecks evidence and records any review outcome transactionally; the
  // workspace never writes workflow_step directly.
  const advanceWorkflowViaRoute = useCallback(async (request: WorkflowAdvanceRequest = {}): Promise<WorkflowAdvanceResult> => {
    if (!await flushFieldBook(project.id)) {
      return { ok: false, error: 'Save the field book before advancing the workflow.' };
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/project/${project.id}/workflow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        cache: 'no-store',
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const failure = readAdvanceError(payload);
        return { ok: false, error: failure.error || 'Cannot advance workflow', blockers: failure.blockers };
      }
      const advanced = readAdvanceResponse(payload);
      if (!advanced) return { ok: false, error: 'Workflow service returned an unexpected response.' };
      setCurrentStep(advanced.newStep);
      setMaxUnlocked(advanced.maxUnlocked);
      setQualityGateTarget(null);
      router.push(`/project/${project.id}/workspace?step=${advanced.newStep}`);
      router.refresh();
      return { ok: true };
    } catch {
      return { ok: false, error: 'Could not reach the workflow service. Your entered text has been kept.' };
    } finally {
      setSaving(false);
    }
  }, [project.id, router]);

  const handleStepChange = useCallback(async (newStep: number) => {
    const steps = getWorkflowSteps(project.surveyType);
    const targetStepDef = steps.find((s) => s.index === newStep);
    if (!targetStepDef) return;

    // Backward or same-step navigation is view-only: it writes nothing and
    // cannot manufacture completion or a review outcome.
    if (newStep <= currentStep) {
      setCurrentStep(newStep);
      router.push(`/project/${project.id}/workspace?step=${newStep}`);
      return;
    }

    // Forward movement advances exactly one registered step through the
    // gated route. Larger jumps are refused here rather than written around
    // the evidence gate.
    const next = nextStepIndex(project.surveyType, currentStep);
    if (next === null || newStep !== next) {
      setQualityGateTarget(targetStepDef.id);
      return;
    }
    const result = await advanceWorkflowViaRoute({});
    if (!result.ok) setQualityGateTarget(targetStepDef.id);
  }, [advanceWorkflowViaRoute, currentStep, project.id, project.surveyType, router]);

  const handleContinue = async () => {
    const next = nextStepIndex(project.surveyType, currentStep);
    if (next === null) return;

    const targetStepDef = getWorkflowSteps(project.surveyType).find((s) => s.index === next);
    const result = await advanceWorkflowViaRoute({});
    if (!result.ok && targetStepDef) setQualityGateTarget(targetStepDef.id);
  };

  const handleQualityGateProceed = useCallback(() => {
    setQualityGateTarget(null);
    // User acknowledged warnings — allow the step change
    // This is handled by the quality gate component
  }, []);

  const handleQualityGateNavigate = useCallback((stepId: string) => {
    const steps = getWorkflowSteps(project.surveyType);
    const stepDef = steps.find((s) => s.id === stepId);
    if (stepDef) {
      setQualityGateTarget(null);
      setCurrentStep(stepDef.index);
      router.push(`/project/${project.id}/workspace?step=${stepDef.index}`);
    }
  }, [project.id, project.surveyType, router]);

  const handleOverviewStepClick = useCallback((stepId: string) => {
    const steps = getWorkflowSteps(project.surveyType);
    const stepDef = steps.find((s) => s.id === stepId);
    if (stepDef && stepDef.index <= maxUnlocked) {
      setCurrentStep(stepDef.index);
      if (stepDef.routeSuffix) {
        router.push(`/project/${project.id}/${stepDef.routeSuffix}`);
      }
    }
  }, [project.id, maxUnlocked, project.surveyType, router]);

  const qaParcels=useMemo(()=>{
    const stations=boundaryData?.adjustedStations ?? [];
    if(stations.length<3) return [];
    const vertices=stations.map((station,index)=>({name:station.pointName || `P${index+1}`,easting:Number(station.adjustedEasting),northing:Number(station.adjustedNorthing)}));
    return vertices.every(point=>Number.isFinite(point.easting)&&Number.isFinite(point.northing)) ? [{id:project.id,name:project.name,vertices}] : [];
  },[boundaryData,project.id,project.name]);
  const qaTraverse=useMemo(()=>boundaryData?.computation?.source==='field-observations' ? {
    linearErrorM:Number(boundaryData.linear_misclosure),totalDistanceM:Number(boundaryData.perimeter_m),
    angularMisclosureSec:NaN,stationCount:boundaryData.adjustedStations?.length ?? 0,
  } : undefined,[boundaryData]);

  const currentStepDef = workflow.steps.find((s) => s.index === currentStep);
  const isLastStep = currentStep === workflow.steps[workflow.steps.length - 1].index;
  const nextStep = nextStepIndex(project.surveyType, currentStep);
  const nextStepDef = nextStep !== null ? workflow.steps.find((s) => s.index === nextStep) : null;

  return (
    <div className="min-h-screen bg-[var(--bg-primary)]">
      <div className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] px-4 py-4">
        <div className="max-w-5xl mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-3">
              <div>
                <h1 className="text-lg font-bold text-[var(--text-primary)]">{project.name}</h1>
                <p className="text-xs text-[var(--text-muted)]">{workflow.label}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              {/* CAD Canvas Editor button */}
              <button
                type="button"
                onClick={() => router.push(`/project/${project.id}/cad-editor`)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 transition-colors"
                title="Open in-browser CAD Canvas & Map Tracing Editor"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" />
                </svg>
                CAD Canvas
              </button>

              <Link
                href={`/tools/geofence?projectId=${encodeURIComponent(project.id)}`}
                className="flex min-h-9 items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-color)] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
              >
                Site geofence
              </Link>

              {/* Workflow overview toggle button */}
              <button
                type="button"
                onClick={() => setOverviewOpen(!overviewOpen)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-color)] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] transition-colors"
                title="Workflow overview"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
                </svg>
                Workflow
                {workflowStatus && workflowStatus.overallPct > 0 && (
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">{workflowStatus.overallPct}%</span>
                )}
              </button>
              {saving && <span className="text-xs text-[var(--text-muted)]">Saving…</span>}
            </div>
          </div>
          <nav aria-label="Project shortcuts" className="flex flex-wrap gap-x-5 text-sm">
            <Link className="py-3 underline" href="/projects">Manage projects</Link>
            <Link className="py-3 underline" href="/project/new">New project</Link>
            <Link className="py-3 underline" href={`/field/collect?projectId=${encodeURIComponent(project.id)}`}>Collect for this project</Link>
          </nav>
          {project.surveyType === 'cadastral' && <ProjectParcelReview stations={boundaryData?.adjustedStations} job={project.name} reference={reference} />}
          <div className="mt-4">
            <WorkflowStepper
              projectId={project.id}
              steps={workflow.steps}
              currentStep={currentStep}
              maxUnlocked={maxUnlocked}
              onStepChange={handleStepChange}
            />
          </div>
        </div>
      </div>

      {/* UI-4 (2026-07-24): Wire EnhancedSplitLayout — brings 1,255 LOC of
          dead workspace UI (EnhancedSplitLayout + WorkspaceMap + ComputationLog)
          to life. Desktop: resizable left (workflow 55%) / right (map 45%)
          split with a collapsible computation log at the bottom + a compact
          status bar showing misclosure/precision/area/selection. Mobile:
          stacked layout. The header (WorkflowStepper) stays above; the
          collaboration/QA/batch panels stay below. */}
      <EnhancedSplitLayout
        leftPanel={
          <div className="px-4 py-6 max-w-5xl mx-auto">
            {currentStepDef && (
              <p className="text-sm text-[var(--text-muted)] mb-4">{currentStepDef.description}</p>
            )}

            {/* Evidence availability (SW-002): unknown stays unknown — no
                fabricated counts or quality verdicts stand in for failures. */}
            {workflowLoading && !workflowData && (
              <div className="mb-4">
                <p role="status" className="mb-2 text-sm text-[var(--text-muted)]">Loading workflow evidence…</p>
                <SkeletonRows rows={3} label="Loading workflow evidence" />
              </div>
            )}
            {workflowError && (
              <div role="alert" className="mb-4 flex items-start justify-between gap-3 p-3 rounded-lg bg-red-500/5 border border-red-500/20 text-sm">
                <p className="text-red-400">{workflowError}</p>
                <button
                  type="button"
                  onClick={() => setRemoteRevision(value => value + 1)}
                  className="shrink-0 min-h-9 px-3 py-1.5 text-xs font-medium rounded border border-red-400/40 text-red-300 hover:bg-red-500/10"
                >
                  Retry
                </button>
              </div>
            )}
            {workflowData?.countsUnavailable && workflowData.countsUnavailable.length > 0 && (
              <p role="status" className="mb-4 p-3 rounded-lg bg-amber-500/5 border border-amber-500/20 text-xs text-amber-400">
                Some evidence is unavailable ({workflowData.countsUnavailable.join(', ')}) and reads as zero below; progress may be understated until the read succeeds.
              </p>
            )}

            {/* Blocker warnings from workflow engine */}
            {workflowStatus && workflowStatus.blockers.length > 0 && (
              <div className="mb-4 p-3 rounded-lg bg-amber-500/5 border border-amber-500/20 text-sm">
                <div className="flex items-start gap-2">
                  <svg className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                  </svg>
                  <div>
                    <p className="text-amber-400 font-medium mb-1">Workflow Blockers</p>
                    {workflowStatus.blockers.map((b, i) => (
                      <p key={`${b}-${i}`} className="text-amber-400/80 text-xs">{b}</p>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {currentStep < 5 && (
              <WorkflowStepPanel
                projectId={project.id}
                surveyType={project.surveyType}
                stepIndex={currentStep}
                projectName={project.name}
                quality={workflowQuality}
                reviewOutcome={workflowReviewOutcome}
                onAdvance={advanceWorkflowViaRoute}
              />
            )}

            {!isLastStep && nextStepDef && currentStep !== 4 && (
              <div className="mt-6 flex justify-end">
                <button
                  onClick={handleContinue}
                  disabled={saving}
                  className="px-5 py-2 bg-[var(--accent)] text-black text-sm font-medium rounded hover:bg-[var(--accent-dim)] disabled:opacity-50 transition-colors"
                >
                  Continue to {nextStepDef.label} →
                </button>
              </div>
            )}

            {currentStep === 4 && (
              <div className="mt-6 flex justify-end gap-3">
                <button
                  onClick={() => router.push(`/field/collect?projectId=${project.id}`)}
                  className="px-5 py-2 bg-[var(--bg-tertiary)] border border-[var(--border-color)] text-[var(--text-primary)] text-sm font-medium rounded hover:border-[color-mix(in_srgb,var(--accent)_40%,transparent)] transition-colors flex items-center gap-2"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z" />
                  </svg>
                  Field Collection
                </button>

              </div>
            )}
          </div>
        }
        rightPanel={
          reference.code ? (
            <WorkspaceMap
              projectId={project.id}
              projectName={project.name}
              boundaryData={boundaryData}
              epsg={reference.code}
            />
          ) : (
            <div className="flex h-full items-center justify-center bg-[var(--bg-tertiary)] px-6 text-center">
              <div className="max-w-xs">
                <p className="text-sm font-medium text-[var(--text-primary)]">Map awaiting project CRS</p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">Declare a reference system before plotting survey coordinates.</p>
                <Link href={'/project/' + project.id + '/settings'} className="mt-3 inline-block text-xs font-semibold text-[var(--accent)] hover:underline">Open reference settings</Link>
              </div>
            </div>
          )
        }
        logPanel={<ComputationLog />}
      />

      {/* Quality Gate Modal */}
      {qualityGateTarget && workflowData && (
        <WorkflowQualityGate
          project={workflowData}
          targetStepId={qualityGateTarget}
          onDismiss={() => setQualityGateTarget(null)}
          onProceedAnyway={handleQualityGateProceed}
          onNavigateToStep={handleQualityGateNavigate}
        />
      )}

      {/* Workflow Overview Panel */}
      {workflowData && (
        <WorkflowOverviewPanel
          project={workflowData}
          isOpen={overviewOpen}
          onToggle={() => setOverviewOpen(!overviewOpen)}
          onStepClick={handleOverviewStepClick}
        />
      )}

      {/* Real-time Collaboration Panel */}
      <div className="max-w-5xl mx-auto px-4 py-4">
        <CollaborationPanel
          collaborators={collaborators}
          isConnected={isConnected}
          messages={chatMessages}
          onSend={sendChat}
          canChat={canChat}
          connectionStatus={collaborationStatus}
          conflictWarnings={conflictWarnings}
        />
      </div>

      {/* Project Sharing */}
      <div className="max-w-5xl mx-auto px-4 py-4">
        <ProjectSharingPanel projectId={project.id} />
      </div>

      {/* QA Validation Dashboard */}
      <div className="max-w-5xl mx-auto px-4 py-4">
        <QADashboard projectId={project.id} reference={reference} parcels={qaParcels} traverseData={qaTraverse} />
      </div>

      {/* Batch Parcel Import */}
      <div className="max-w-5xl mx-auto px-4 py-4">
        <BatchParcelImport projectId={project.id} />
      </div>
    </div>
  );
}
