import { redirect } from 'next/navigation'

interface Props {
  searchParams: Promise<{ project?: string; survey?: string }>
}

/**
 * /mobile/field was folded into the standard field collector so there is one
 * capture surface. Deep links keep working: `project` maps to the collector's
 * `projectId` and the saved `survey` choice maps to its `workflow`.
 */
export default async function MobileFieldRedirect({ searchParams }: Props) {
  const { project, survey } = await searchParams
  const params = new URLSearchParams()
  if (project?.trim()) params.set('projectId', project.trim())
  if (survey?.trim()) params.set('workflow', survey.trim())
  const query = params.toString()
  redirect(`/field/collect${query ? `?${query}` : ''}`)
}
