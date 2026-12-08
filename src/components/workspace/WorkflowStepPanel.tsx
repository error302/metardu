'use client';

import Link from 'next/link';

import { logger } from '@/lib/logger';

import { z } from 'zod';



import { SurveyType } from '@/types/project';

import dynamic from 'next/dynamic';

import { useRouter } from 'next/navigation';

import { FileText, Map, Download, Loader2, Sparkles, CircleAlert, CircleCheck } from 'lucide-react';

import { useState } from 'react';

import type { QualityEvidence, WorkflowReviewOutcome } from '@/lib/workflows/projectWorkflowEvidence';

import { apiPost, ApiError } from '@/lib/api/client';



// ponytail: response schemas — Phase 4 wave 2 will move these to src/lib/api/schemas/



const surveyReportGenerateSchema = z.object({

  id: z.union([z.string(), z.number()]).optional(),

  sections: z.any().optional(),

  completeness: z.any().optional(),

  input: z.any().optional(),

}).passthrough();



const DynamicFieldBook = dynamic(() => import('./DynamicFieldBook'), { ssr: false });

const GenerateReportModal = dynamic(() => import('./GenerateReportModal'), { ssr: false });

const CadastralComputeIntegration = dynamic(() => import('./CadastralComputeIntegration'), { ssr: false });

export interface WorkflowAdvanceRequest {
  acknowledgeTolerance?: boolean;
  acknowledgementReason?: string;
}

export interface WorkflowAdvanceResult {
  ok: boolean;
  error?: string;
  blockers?: string[];
}

interface Props {

  projectId: string;

  surveyType: SurveyType;

  stepIndex: number;

  projectName: string;

  quality?: QualityEvidence | null;

  reviewOutcome?: WorkflowReviewOutcome | null;

  onAdvance?: (request: WorkflowAdvanceRequest) => Promise<WorkflowAdvanceResult>;

}



export default function WorkflowStepPanel({ projectId, surveyType, stepIndex, quality = null, reviewOutcome = null, onAdvance }: Props) {

  if (stepIndex === 5) return <section className="space-y-4 rounded border p-5">

    <h2 className="font-semibold">Step 5 — Plans</h2>

    <p>Inspect the computed boundary, then generate and review draft documents. Physical boundary evidence and statutory approvals must be checked separately.</p>

    <div className="flex gap-4"><Link href={`/project/${projectId}/map`}>Inspect boundary map</Link>

    <Link href={`/project/${projectId}/submission`}>Generate draft plans and documents</Link></div>

  </section>;

  if (stepIndex === 6) return <Link href={`/project/${projectId}/submission`}>Open submission documents</Link>;



  return (

    <div className="space-y-4">

      {stepIndex === 1 && <SetupPanel surveyType={surveyType} projectId={projectId} />}

      {stepIndex === 2 && <FieldBookStepPanel projectId={projectId} surveyType={surveyType} />}

        {stepIndex === 3 && <ComputeStepPanel surveyType={surveyType} projectId={projectId} />}

      {stepIndex === 4 && <ReviewStepPanel surveyType={surveyType} projectId={projectId} quality={quality} reviewOutcome={reviewOutcome} onAdvance={onAdvance} />}

    </div>

  );

}



function SetupPanel({ surveyType, projectId }: { surveyType: SurveyType; projectId:string }) {

  const hints: Record<SurveyType, string[]> = {

    cadastral: ['LR Number / Title Number', 'Client name and contact', 'UTM Zone', 'County'],

    engineering: ['Road / structure reference', 'Chainage start and end', 'Design authority', 'Contract number'],

    construction: ['Building grid and datum', 'Floor levels and benchmarks', 'Set-out control', 'Design revision'],

    topographic: ['Drawing scale', 'Contour interval', 'Datum', 'Area boundary'],

    geodetic: ['Network order', 'Datum', 'Control point references', 'GNSS equipment'],

    drone: ['Mission ID', 'Aircraft', 'Camera', 'Target GSD'],

    deformation: ['Structure name', 'Monitoring frequency', 'Reference epoch', 'Alert threshold'],

  };



  return (

    <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] p-5">

      <h2 className="font-semibold text-[var(--text-primary)] mb-1">Step 1 — Setup</h2>

      <p className="text-sm text-[var(--text-muted)] mb-4">Confirm project details before entering field observations.</p>

      <p className="mb-4"><Link href={`/project/${projectId}/settings`}>Edit project details</Link> · <Link href="/settings/profile">Edit surveyor profile</Link></p>

      <ul className="text-sm text-[var(--text-secondary)] space-y-1 list-disc list-inside">

        {(hints[surveyType] ?? []).map((hint) => <li key={hint}>{hint}</li>)}

      </ul>

    </div>

  );

}



function FieldBookStepPanel({ projectId, surveyType }: { projectId: string; surveyType: SurveyType }) {

  return (

    <div className="space-y-4">

      <DynamicFieldBook projectId={projectId} surveyType={surveyType} />

    </div>

  );

}



function ComputeStepPanel({ surveyType, projectId }: { surveyType: SurveyType; projectId: string }) {

  const computeItems: Record<SurveyType, string[]> = {

    engineering: ['Rise & fall reduction', '10√K mm closure (RDM 1.1)', 'Cross-section volumes'],

    construction: ['Grid and offset calculations', 'Level reduction', 'As-built deviation checks'],

    topographic: ['Coordinate reduction', 'DTM generation', 'Contour extraction'],

    geodetic: ['Network adjustment', 'Baseline processing', 'Accuracy classification'],

    drone: ['GCP residuals', 'Point cloud volumes', 'Orthophoto check'],

    deformation: ['Epoch comparison', 'Displacement vectors', 'Statistical test'],

    cadastral: []

  };

  const computeRoutes: Partial<Record<SurveyType, { href: string; label: string; note: string }>> = {
    construction: {
      href: `/project/${projectId}/compute`,
      label: 'Open project computation',
      note: 'Review construction calculations and source evidence before setting out.',
    },
    engineering: {
      href: `/project/${projectId}/engineering`,
      label: 'Open engineering computation',
      note: 'Reduce levels, design sections, and calculate quantities in the engineering workspace.',
    },
    topographic: {
      href: `/project/${projectId}/topo`,
      label: 'Open topographic computation',
      note: 'Build the terrain surface, contours, and topographic exports in the topographic workspace.',
    },
    geodetic: {
      href: '/tools/geodetic-reduction',
      label: 'Open geodetic reduction',
      note: 'Process observed GNSS baselines and review the adjustment evidence before using the result.',
    },
    drone: {
      href: '/tools/drone',
      label: 'Open drone processing',
      note: 'Validate GCPs and continue photogrammetry processing in the drone workspace.',
    },
    deformation: {
      href: '/tools/deformation-monitoring',
      label: 'Open deformation monitoring',
      note: 'Compare monitoring epochs and inspect displacement evidence in the monitoring tool.',
    },
  };

  const computeRoute = computeRoutes[surveyType];



  return (

    <div className="space-y-4">

      {surveyType === 'cadastral' ? (

        <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] p-5">

          <div className="flex items-center justify-between mb-4">

            <div>

              <h2 className="font-semibold text-[var(--text-primary)] mb-1">Step 3 — Traverse Compute</h2>

              <p className="text-sm text-[var(--text-muted)]">Compute and review saved field book observations.</p>

            </div>

            <Link

              href="/tools/traverse"

              className="px-3 py-1.5 border border-[var(--border-color)] hover:bg-[var(--bg-secondary)] text-[var(--text-secondary)] text-xs font-medium rounded transition-colors"

            >

              Open Advanced Engine

            </Link>

          </div>

          <CadastralComputeIntegration projectId={projectId} />



        </div>

      ) : (

        <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] p-5">

          <h2 className="font-semibold text-[var(--text-primary)] mb-1">Step 3 — Compute</h2>

          <p className="text-sm text-[var(--text-muted)] mb-4">Complete the field book first, then open the computation workspace for this survey type.</p>

          <ul className="text-sm text-[var(--text-secondary)] space-y-1.5 list-disc list-inside">

            {(computeItems[surveyType] ?? []).map((item) => <li key={item}>{item}</li>)}

          </ul>

          {computeRoute && (
            <div className="mt-5 rounded-md bg-[var(--accent-subtle)] border border-[color-mix(in_srgb,var(--accent)_20%,transparent)] p-3 text-sm text-[var(--accent)]">
              <p>{computeRoute.note}</p>
              <Link href={computeRoute.href} className="mt-2 inline-flex rounded border border-current px-3 py-1.5 font-medium hover:bg-white/10">
                {computeRoute.label}
              </Link>
            </div>
          )}

        </div>

      )}

    </div>

  );

}



function ReviewStepPanel({ surveyType, projectId, quality, reviewOutcome, onAdvance }: { surveyType: SurveyType; projectId: string; quality: QualityEvidence | null; reviewOutcome: WorkflowReviewOutcome | null; onAdvance?: Props['onAdvance'] }) {

  const router = useRouter();

  const [loading, setLoading] = useState<string | null>(null);

  const [isAiModalOpen, setIsAiModalOpen] = useState(false);

  const [acknowledgementReason, setAcknowledgementReason] = useState('');
  const [advancing, setAdvancing] = useState(false);
  const [advanceError, setAdvanceError] = useState<string | null>(null);

  const qualityDecision = quality?.kind === 'quality_check'
    ? quality.status === 'pass' ? 'passed' : quality.status === 'fail' ? 'failed' : 'unknown'
    : quality?.kind === 'cadastral_computation'
      ? quality.cadastralPasses === true ? 'passed' : quality.cadastralPasses === false ? 'failed' : 'unknown'
      : 'unknown';
  const alreadyAcknowledged = reviewOutcome?.outcome === 'failed_acknowledged';

  const continueFromReview = async (request: WorkflowAdvanceRequest) => {
    if (!onAdvance || advancing) return;
    setAdvancing(true);
    setAdvanceError(null);
    try {
      const result = await onAdvance(request);
      if (!result.ok) {
        // Keep the acknowledgement text in place so the surveyor can correct
        // it and retry without retyping.
        setAdvanceError(result.error || result.blockers?.join(' ') || 'The workflow could not be advanced. Try again.');
      }
    } catch {
      setAdvanceError('The workflow could not be advanced. Try again.');
    } finally {
      setAdvancing(false);
    }
  };



  const handleSurveyReport = async () => {

    setLoading('report');

    try {

      const data = await apiPost(

        '/api/survey-report/generate',

        surveyReportGenerateSchema,

        { projectId },

      );

      if (data.id) {

        // ponytail: binary download bypasses typed client (PDF response, not JSON)

        const downloadRes = await fetch('/api/survey-report/export', {

          method: 'POST',

          headers: { 'Content-Type': 'application/json' },

          body: JSON.stringify({ reportId: data.id, format: 'pdf' }),

        });

        if (downloadRes.ok) {

          const blob = await downloadRes.blob();

          const url = URL.createObjectURL(blob);

          const a = document.createElement('a');

          a.href = url;

          a.download = `survey_report_${projectId}.pdf`;

          a.click();

          URL.revokeObjectURL(url);

        }

      }

    } catch (err) {

      if (err instanceof ApiError) {

        logger.error('Survey report error:', { message: err.message });

      } else {

        logger.error('Survey report error:', { error: err });

      }

    } finally {

      setLoading(null);

    }

  };



  const handleDXFExport = async () => {

    setLoading('dxf');

    try {

      // ponytail: binary download bypasses typed client (DXF response, not JSON)

      const response = await fetch(`/api/submission/form-no-4?projectId=${projectId}&format=dxf`);

      if (response.ok) {

        const blob = await response.blob();

        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');

        a.href = url;

        a.download = `form_no_4_${projectId}.dxf`;

        a.click();

        URL.revokeObjectURL(url);

      }

    } catch (err) {

      logger.error('DXF export error:', { error: err });

    } finally {

      setLoading(null);

    }

  };



  const handleWorkingDiagram = () => {

    router.push(`/working-diagram?projectId=${projectId}`);

  };



  return (

    <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] p-5">

      <h2 className="font-semibold text-[var(--text-primary)] mb-1">Step 4 — Review</h2>

      <p className="text-sm text-[var(--text-muted)] mb-5">Review computation results before generating submission documents.</p>

      <div className="mb-5 rounded-md border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4">
        {qualityDecision === 'passed' && (
          <div className="flex flex-col gap-3">
            <p className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
              <CircleCheck className="h-5 w-5 shrink-0 text-[var(--success)]" aria-hidden="true" />
              Tolerance check passed.
            </p>
            <div>
              <button
                type="button"
                onClick={() => void continueFromReview({})}
                disabled={!onAdvance || advancing}
                className="btn btn-primary inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm font-medium disabled:opacity-50"
              >
                {advancing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                Continue
              </button>
            </div>
          </div>
        )}

        {qualityDecision === 'failed' && alreadyAcknowledged && (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium text-[var(--text-primary)]">Failed tolerance acknowledged for the current evidence.</p>
            <p className="text-sm text-[var(--text-secondary)]">The source check remains failed; the acknowledgement is recorded separately.</p>
            <div>
              <button
                type="button"
                onClick={() => void continueFromReview({})}
                disabled={!onAdvance || advancing}
                className="btn btn-primary inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm font-medium disabled:opacity-50"
              >
                {advancing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                Continue
              </button>
            </div>
          </div>
        )}

        {qualityDecision === 'failed' && !alreadyAcknowledged && (
          <div className="flex flex-col gap-3">
            <p className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
              <CircleAlert className="h-5 w-5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
              Tolerance check failed.
            </p>
            <p className="text-sm text-[var(--text-secondary)]">
              You can record why you are proceeding. Acknowledgement does not change the failed source result.
            </p>
            <label htmlFor={`review-acknowledgement-${projectId}`} className="text-sm font-medium text-[var(--text-primary)]">
              Acknowledgement reason
            </label>
            <textarea
              id={`review-acknowledgement-${projectId}`}
              value={acknowledgementReason}
              onChange={(event) => setAcknowledgementReason(event.target.value)}
              rows={3}
              className="w-full rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-primary)]"
              placeholder="Explain the failed tolerance and the basis for proceeding"
            />
            <div>
              <button
                type="button"
                onClick={() => void continueFromReview({ acknowledgeTolerance: true, acknowledgementReason: acknowledgementReason.trim() })}
                disabled={!onAdvance || advancing || acknowledgementReason.trim() === ''}
                className="btn btn-primary inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm font-medium disabled:opacity-50"
              >
                {advancing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                Acknowledge failed tolerance and continue
              </button>
            </div>
          </div>
        )}

        {qualityDecision === 'unknown' && (
          <p className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
            <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
            <span>
              Tolerance evidence is unavailable or unresolved. Run the computation and refresh the evidence before continuing; unresolved evidence cannot be acknowledged.
            </span>
          </p>
        )}

        {advanceError && (
          <p role="alert" className="mt-3 text-sm font-medium text-[var(--error)]">{advanceError}</p>
        )}
      </div>


      <div className="flex flex-wrap gap-3">

        <button

          onClick={() => setIsAiModalOpen(true)}

          className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-md hover:bg-indigo-700 transition-colors shadow-sm"

        >

          <Sparkles className="w-4 h-4" />

          Generate Report

        </button>



        <button

          onClick={handleSurveyReport}

          disabled={loading !== null}

          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors"

        >

          {loading === 'report' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}

          PDF Report

        </button>

        

        <button

          onClick={handleDXFExport}

          disabled={loading !== null}

          className="inline-flex items-center gap-2 px-4 py-2 bg-green-600 text-white text-sm font-medium rounded-md hover:bg-green-700 disabled:opacity-50 transition-colors"

        >

          {loading === 'dxf' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Map className="w-4 h-4" />}

          DXF Export

        </button>

        

        <button

          onClick={handleWorkingDiagram}

          className="inline-flex items-center gap-2 px-4 py-2 border border-gray-300 text-[var(--text-secondary)] text-sm font-medium rounded-md hover:bg-gray-50 transition-colors"

        >

          <Download className="w-4 h-4" />

          Working Diagram

        </button>

      </div>



      <div className="mt-5 p-4 bg-gray-50 rounded-md">

        <p className="text-sm text-[var(--text-secondary)]">

          After reviewing your computation results, generate the outputs above and proceed to the Submission tab to compile your survey package.

        </p>

      </div>



      <GenerateReportModal

        isOpen={isAiModalOpen}

        onClose={() => setIsAiModalOpen(false)}

        surveyType={surveyType}

        projectId={projectId}

      />

    </div>

  );

}
