'use client'

import { useSession } from 'next-auth/react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { PageHeader } from '@/components/shared/PageHeader'
import { FullPageLoading } from '@/components/shared/LoadingState'
import { useTr } from '@/lib/i18n/client'

const SurveyMarkupWorkspace = dynamic(() => import('@/components/map/SurveyMarkupWorkspace'), { ssr: false, loading: () => <FullPageLoading /> })

export default function SurveyMarkupPage() {
  const tr = useTr()
  const session = useSession()
  const userId = session.data?.user.id
  return <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-10">
    <PageHeader title={tr('surveyMarkup.pageTitle')} subtitle={tr('surveyMarkup.pageSubtitle')} badge="BETA" />
    {session.status === 'loading' ? <FullPageLoading /> : userId && session.status === 'authenticated'
      ? <SurveyMarkupWorkspace key={userId} authorId={userId} />
      : <p><Link className="underline" href="/login?next=%2Ftools%2Fsurvey-markup">{tr('surveyMarkup.signInLink')}</Link> {tr('surveyMarkup.signInSuffix')}</p>}
  </div>
}
