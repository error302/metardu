import Link from 'next/link';
import { CircleAlert } from 'lucide-react';
import { createClient } from '@/lib/api-client/server';
import { getAuthUser } from '@/lib/auth/session';
import { redirect } from 'next/navigation';
import SubmissionClient from './SubmissionClient';
import type { ProjectDocument } from '@/types/submission';
import { setCurrentUserId } from '@/lib/db';
import { resolveSurveyType } from '@/lib/workflows/surveyTypeResolution';
import { SurveyTypeResolutionGate } from '@/components/projects/SurveyTypeResolution';
import { loadProjectWorkflowEvidence } from '@/lib/workflows/projectWorkflowEvidence';
import { getStepEntryConditions } from '@/lib/workflows/projectWorkflowEngine';

interface Props {
  params: Promise<{ id: string }>;
}

export default async function SubmissionPage({ params: paramsPromise }: Props) {
  const params = await paramsPromise;
  const user = await getAuthUser();
  if (!user) redirect('/login');

  const dbClient = await createClient();

  const { data: project } = await dbClient
    .from('projects')
    .select('id, name, survey_type')
    .eq('id', params.id)
    .eq('user_id', user.id)
    .single();

  if (!project) redirect('/dashboard');

  const projectRow = project as Record<string, unknown>;
  const resolution = resolveSurveyType(projectRow.survey_type as string | null | undefined);
  if (resolution.status === 'unresolved') {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-6">
        <SurveyTypeResolutionGate projectId={params.id} raw={resolution.raw} reason={resolution.reason} />
      </main>
    );
  }
  const surveyType = resolution.surveyType;

  // Server-side admission: direct URLs obey the same evidence rule as the
  // workspace and workflow route. A stored step number alone never admits.
  setCurrentUserId(user.id);
  const loaded = await loadProjectWorkflowEvidence(params.id);
  if (!loaded) redirect('/dashboard');
  const admissionData = { ...loaded.data, surveyType };
  const submissionEntry = getStepEntryConditions(admissionData, 'submission');
  const admitted = submissionEntry.every((condition) => condition.passed);
  if (!admitted) {
    const blockers = submissionEntry
      .filter((condition) => !condition.passed && condition.severity === 'critical')
      .map((condition) => condition.message);
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-6">
        <div role="status" className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-5 text-[var(--text-secondary)]">
          <div className="flex items-start gap-3">
            <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-[var(--text-primary)]">Submission is not available yet</h1>
              <p className="mt-1 text-sm">The current project evidence does not reach the submission step.</p>
              {blockers.length > 0 && (
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
                  {blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
                </ul>
              )}
              <Link
                href={`/project/${params.id}/workspace?step=${loaded.data.currentStep}`}
                className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-4 text-sm font-semibold text-[var(--accent)] transition-colors hover:border-[var(--accent)]"
              >
                Return to workspace
              </Link>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const { data: existingDocs } = await dbClient
    .from('submission_documents')
    .select('*')
    .eq('project_id', params.id);

  const docsArray = (existingDocs as Record<string, unknown>[] | null) ?? [];
  // ponytail: cast via unknown — the mapped shape only carries the DB-side fields
  // (id/document_id/status/file_url/etc.) that SubmissionClient actually reads via
  // .find(d => d.document_id === ...).status. The full ProjectDocument interface
  // also requires `type/label/required`, but those are sourced from a separate
  // static manifest at the client — the legacy `any` cast on `doc` hid this gap.
  const mappedDocs = docsArray.map((doc) => ({
    id: doc.id as string,
    project_id: doc.project_id as string,
    document_id: (doc.document_id ?? doc.document_type ?? '') as string,
    status: (doc.status ?? 'pending') as string,
    file_url: (doc.file_url ?? doc.file_path ?? null) as string | null,
    error_message: (doc.error_message ?? null) as string | null,
    generated_at: (doc.generated_at ?? doc.created_at ?? null) as string | null,
    created_at: (doc.created_at ?? new Date().toISOString()) as string,
  })) as unknown as ProjectDocument[];

  return (
    <SubmissionClient
      project={{
        id: projectRow.id as string,
        name: projectRow.name as string,
        survey_type: surveyType,
      }}
      existingDocs={mappedDocs}
      projectId={params.id}
    />
  );
}
