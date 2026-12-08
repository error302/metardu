import { redirect } from 'next/navigation'
import { getWorkflow } from '@/lib/workflows/workflowRegistry'
import { resolveSurveyType } from '@/lib/workflows/surveyTypeResolution'
import { SurveyTypeResolutionGate } from '@/components/projects/SurveyTypeResolution'
import { resolveStageReference } from '@/lib/workspaces/stageReference'
import ProjectWorkspaceClient, { type ProjectBoundaryData } from '../ProjectWorkspaceClient'
import { getAuthUser } from '@/lib/auth/session'
import { createClient } from '@/lib/api-client/server'

interface Props {
  params: Promise<{ id: string }>
  searchParams: Promise<{ step?: string }>
}

export default async function ProjectWorkspacePage({ params: paramsPromise, searchParams: searchParamsPromise }: Props) {
  const params = await paramsPromise;
  const searchParams = await searchParamsPromise;
  const user = await getAuthUser()
  if (!user) redirect('/login')

  const dbClient = await createClient()
  if (!await dbClient.projectRole(params.id)) redirect('/dashboard')

  const query = dbClient
    .from('projects')
    .select('id, user_id, name, survey_type, project_type, location, datum, utm_zone, hemisphere, workflow_step, workflow_max_unlocked, boundary_data')
    .eq('id', params.id)

  const { data: project, error } = await query.single()

  if (error || !project || !project.user_id) redirect('/dashboard')

  // Phase 25: Redirect scheme projects to scheme workspace
  if (project.project_type === 'scheme') {
    redirect(`/project/${params.id}/scheme`)
  }

  const resolution = resolveSurveyType(project.survey_type as string | null | undefined)
  if (resolution.status === 'unresolved') {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-6">
        <SurveyTypeResolutionGate projectId={params.id} raw={resolution.raw} reason={resolution.reason} />
      </main>
    )
  }
  const surveyType = resolution.surveyType

  const { data: referenceRows } = await dbClient
    .from('project_reference_systems')
    .select('*')
    .eq('project_id', params.id)
    .limit(1)
  const reference = resolveStageReference(
    (referenceRows?.[0] as Record<string, unknown> | undefined) ?? null,
    {
      datum: (project.datum as string | null) ?? null,
      utm_zone: (project.utm_zone as number | null) ?? null,
      hemisphere: (project.hemisphere as string | null) ?? null,
    },
  )

  const workflow = getWorkflow(surveyType)
  const urlStep = parseInt(searchParams.step ?? '', 10)
  const dbStep = (project.workflow_step as number) ?? 1
  const stepIndex = Number.isFinite(urlStep) ? urlStep : dbStep
  const dbMaxUnlocked = (project.workflow_max_unlocked as number) ?? 1

  return (
    <ProjectWorkspaceClient
      project={{
        id: project.id as string,
        name: project.name as string,
        surveyType,
        workflowStep: stepIndex,
        maxUnlocked: dbMaxUnlocked,
      }}
      workflow={workflow}
      boundaryData={project.boundary_data as ProjectBoundaryData | null}
      reference={reference}
    />
  )
}
