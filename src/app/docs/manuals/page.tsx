import { getServerTranslator } from '@/lib/i18n/server'
export default async function ManualsPage() {
  const t = await getServerTranslator()
  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      <h1 className="text-3xl font-bold text-[var(--text-primary)] mb-8">{t('ui.surveyingManuals')}</h1>
      
      <div className="space-y-6">
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Kenya · Survey and road references</h2>
          <a className="block py-2 underline" href="https://portal.lsb.go.ke/media/Resource/resource_2025-11-06%2008%3A36%3A29.278131%2B00%3A00/The_Survey_Regulations_1994.pdf#page=26">Land Surveyors Board · Survey Regulations, plans and grids (PDF)</a>
          <p>Review regulations 84 and 86–95 for areas, scale, grid spacing, adjoining boundaries and dimensions. Confirm the applicable edition and required forms before issue.</p>
          <a className="block py-2 underline" href="https://kenha.co.ke/wp-content/uploads/2026/01/KeNHA-2928-2026-TERMS-OF-REFERENCE_RREDP-.pdf">KeNHA · RREDP project terms of reference (PDF)</a>
          <p>Use the signed assignment to establish road survey tolerances and deliverables. This example is specific to one project.</p>
        </section>
        <section>
          <h2 className="text-xl font-semibold text-[var(--text-primary)] mb-4">Fundamentals</h2>
          <div className="grid gap-4">
            <article
              className="flex flex-wrap items-center gap-4 p-4 bg-[var(--bg-secondary)] rounded-lg border border-[var(--border-color)]"
            >
              <div className="w-10 h-10 bg-red-500/10 rounded-lg flex items-center justify-center">
                <svg className="w-5 h-5 text-red-500" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm-1 2l5 5h-5V4zm-3 10v5h6v-5h-2v3h-2v-3H9z"/>
                </svg>
              </div>
              <div>
                <h3 className="font-medium text-[var(--text-primary)]">Surveying and Levelling by N.N. Basak</h3>
                <p className="text-sm text-[var(--text-secondary)]">Comprehensive textbook covering fundamental surveying techniques, levelling methods, and field procedures</p>
              </div>
              <p className="w-full text-xs text-[var(--text-muted)]">Reference title only. A downloadable copy is not available in METARDU.</p>
            </article>
          </div>
        </section>
      </div>
    </div>
  )
}
