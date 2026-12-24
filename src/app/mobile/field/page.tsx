'use client'

import { Suspense, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'

/**
 * /mobile/field was folded into the standard field collector so there is one
 * capture surface. Deep links keep working: `project` maps to the collector's
 * `projectId` and the saved `survey` choice maps to its `workflow`.
 *
 * The redirect is client-side so the Capacitor static export can prerender
 * this route without reading request search parameters on the server.
 */
function MobileFieldRedirect() {
  const router = useRouter()
  const searchParams = useSearchParams()

  useEffect(() => {
    const params = new URLSearchParams()
    const project = searchParams.get('project')
    const survey = searchParams.get('survey')
    if (project?.trim()) params.set('projectId', project.trim())
    if (survey?.trim()) params.set('workflow', survey.trim())
    const query = params.toString()
    router.replace(`/field/collect${query ? `?${query}` : ''}`)
  }, [router, searchParams])

  return <p role="status">Opening the field collector…</p>
}

export default function MobileFieldPage() {
  return (
    <Suspense fallback={<p role="status">Opening the field collector…</p>}>
      <MobileFieldRedirect />
    </Suspense>
  )
}
