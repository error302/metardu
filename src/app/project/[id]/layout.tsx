import type { ReactNode } from 'react'
import ProjectTabs from '@/components/project/ProjectTabs'
import { getAuthUser, isPlatformAdmin as checkIsAdmin } from '@/lib/auth/session'
import { createClient } from '@/lib/api-client/server'
import { redirect } from 'next/navigation'
import { resolveSurveyType } from '@/lib/workflows/surveyTypeResolution'

interface Props {
  children: ReactNode
  params: Promise<{ id: string }>
}

export default async function ProjectLayout({ children, params: paramsPromise }: Props) {
  const params = await paramsPromise;
  const user = await getAuthUser()
  if (!user) redirect('/login')

  const userIsAdmin = await checkIsAdmin()
  const dbClient = await createClient()
  let query = dbClient
    .from('projects')
    .select('survey_type')
    .eq('id', params.id)

  if (!userIsAdmin) {
    query = query.eq('user_id', user.id)
  }

  const { data: project } = await query.single()

  const resolution = project ? resolveSurveyType(project.survey_type as string | null | undefined) : null
  const surveyType = resolution?.status === 'resolved' ? resolution.surveyType : undefined

  return (
    <div className="min-h-screen bg-[var(--bg-primary)]">
      <ProjectTabs id={params.id} surveyType={surveyType} />
      {children}
    </div>
  )
}
