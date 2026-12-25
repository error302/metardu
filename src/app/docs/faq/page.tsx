import Link from 'next/link'
import { getServerTranslator } from '@/lib/i18n/server'

// Questions and answers live in `ui.docsFaq.qN`/`aN`; section labels in
// `ui.docsFaq.cat<Id>`. Sections reference question ranges, in order.
const faqSections = [
  { id: 'GettingStarted', from: 1, to: 4 },
  { id: 'Calculations', from: 5, to: 8 },
  { id: 'Billing', from: 9, to: 12 },
  { id: 'Technical', from: 13, to: 16 },
] as const

export default async function FAQPage() {
  const t = await getServerTranslator()
  return (
    <div className="min-h-screen py-16">
      <div className="max-w-4xl mx-auto px-6">
        <Link href="/docs" className="text-[var(--accent)] hover:underline mb-8 inline-block">
          ← {t('ui.backToDocumentation')}
        </Link>

        <h1 className="text-4xl font-bold text-[var(--text-primary)] mb-4">{t('ui.faq')}</h1>
        <p className="text-[var(--text-secondary)] text-lg mb-12">
          {t('ui.docsFaq.pageSubtitle')}
        </p>

        <div className="space-y-12">
          {faqSections.map((section) => (
            <div key={section.id}>
              <h2 className="text-2xl font-bold text-[var(--text-primary)] mb-6">{t(`ui.docsFaq.cat${section.id}`)}</h2>
              <div className="space-y-4">
                {Array.from({ length: section.to - section.from + 1 }, (_, offset) => {
                  const n = section.from + offset
                  return (
                    <details
                      key={n}
                      className="bg-[var(--bg-secondary)] rounded-xl border border-[var(--border-color)] overflow-hidden"
                    >
                      <summary className="px-6 py-4 cursor-pointer text-[var(--text-primary)] font-medium hover:bg-[var(--bg-tertiary)]">
                        {t(`ui.docsFaq.q${n}`)}
                      </summary>
                      <div className="px-6 pb-4 text-[var(--text-secondary)]">
                        {t(`ui.docsFaq.a${n}`)}
                      </div>
                    </details>
                  )
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-16 bg-gradient-to-r from-[#D17B47]/20 to-transparent border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] rounded-xl p-8 text-center">
          <h2 className="text-2xl font-bold text-[var(--text-primary)] mb-4">{t('ui.docsFaq.stillQuestions')}</h2>
          <p className="text-[var(--text-secondary)] mb-6">
            {t('ui.docsFaq.stillQuestionsBody')}
          </p>
          <div className="flex gap-4 justify-center">
            <a
              href="mailto:support@metardu.app"
              suppressHydrationWarning
              className="px-6 py-3 bg-[var(--accent)] text-black font-semibold rounded-lg hover:bg-[var(--accent-dim)]"
            >
              {t('ui.docsIndex.contactSupport')}
            </a>
            <Link
              href="/community"
              className="px-6 py-3 border border-[var(--accent)] text-[var(--accent)] font-semibold rounded-lg hover:bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]"
            >
              {t('ui.docsIndex.joinCommunity')}
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
