'use client'

import { ReconciliationDashboard } from '@/components/cadastral/ReconciliationDashboard'
import { PageHeader } from '@/components/shared/PageHeader'
import { useTr } from '@/lib/i18n/client'

export default function CadastralReconciliationPage() {
  const tr = useTr()
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-6 md:py-10">
      <PageHeader
        title={tr('reconciliationPage.title')}
        subtitle={tr('reconciliationPage.subtitle')}
        reference={tr('reconciliationPage.reference')}
        badge="QA/QC"
      />
      <ReconciliationDashboard embedded />
    </div>
  )
}
