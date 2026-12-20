'use client'

import { ReconciliationDashboard } from '@/components/cadastral/ReconciliationDashboard'
import { PageHeader } from '@/components/shared/PageHeader'

export default function CadastralReconciliationPage() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-6 md:py-10">
      <PageHeader
        title="Cadastral reconciliation — QA/QC workspace"
        subtitle="Project-wide validation of parcels: duplicate detection, topology (overlaps, sliver gaps), missing identifiers, and access connectivity. Results are drafts for professional review; nothing is renumbered or merged automatically."
        reference="§5.3 §5.9 cadastral reconciliation · working-CRS metres · Web Mercator never used for authoritative area"
        badge="QA/QC"
      />
      <ReconciliationDashboard />
    </div>
  )
}
