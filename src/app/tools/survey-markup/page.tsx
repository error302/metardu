'use client'

import { useSession } from 'next-auth/react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { PageHeader } from '@/components/shared/PageHeader'
import { FullPageLoading } from '@/components/shared/LoadingState'

const SurveyMarkupWorkspace = dynamic(() => import('@/components/map/SurveyMarkupWorkspace'), { ssr: false, loading: () => <FullPageLoading /> })

export default function SurveyMarkupPage() {
  const session = useSession()
  const userId = session.data?.user.id
  return <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-10">
    <PageHeader title="Survey markup" subtitle="Record issues and proposals over a read-only reference drawing. Markups are saved on this device and can be reviewed and exported separately." badge="BETA" />
    {session.status === 'loading' ? <FullPageLoading /> : userId && session.status === 'authenticated'
      ? <SurveyMarkupWorkspace key={userId} authorId={userId} />
      : <p><Link className="underline" href="/login?next=%2Ftools%2Fsurvey-markup">Sign in</Link> to access your device markups.</p>}
  </div>
}
