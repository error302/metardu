'use client'

import Link from 'next/link'
import { useTr } from '@/lib/i18n/client'

function buildSections(tr: (key: string) => string) {
  return [
  {
    title: tr('ui.docsIndex.secGettingStarted'),
    items: [
      { href: '/docs/quick-start', label: tr('ui.docsIndex.itemQuickStartGuide') },
      { href: '/project/new', label: tr('ui.docsIndex.itemCreatingFirstProject') },
      { href: '/docs/quick-start#step-3', label: tr('ui.docsIndex.itemAddingSurveyPoints') },
      { href: '/tools/traverse', label: tr('ui.docsIndex.itemRunningTraverse') },
    ]
  },
  {
    title: tr('ui.docsIndex.secToolsReference'),
    items: [
      { href: '/tools/distance', label: tr('ui.docsIndex.itemDistanceBearing') },
      { href: '/tools/traverse', label: tr('ui.docsIndex.itemTraverseAdjustment') },
      { href: '/tools/leveling', label: tr('ui.docsIndex.itemLeveling') },
      { href: '/tools/cogo', label: tr('ui.docsIndex.itemCogoTools') },
      { href: '/tools/curves', label: tr('ui.docsIndex.itemHorizontalCurves') },
      { href: '/tools/setting-out', label: tr('ui.docsIndex.itemSettingOut') },
    ]
  },
  {
    title: tr('ui.docsIndex.secFieldGuide'),
    items: [
      { href: '/guide/closed-traverse', label: tr('ui.docsIndex.itemClosedTraverse') },
      { href: '/guide/leveling', label: tr('ui.docsIndex.itemLevelingRun') },
      { href: '/guide/radiation', label: tr('ui.docsIndex.itemRadiationSurvey') },
      { href: '/guide/setting-out', label: tr('ui.docsIndex.itemSettingOut') },
      { href: '/guide/boundary', label: tr('ui.docsIndex.itemBoundarySurvey') },
    ]
  },
  {
    title: tr('ui.csvImportGuide'),
    items: [
      { href: '/docs/csv-import', label: tr('ui.supportedFormats') },
      { href: '/docs/csv-import#samples', label: tr('ui.sampleFiles') },
      { href: '/docs/csv-import#troubleshoot', label: tr('ui.troubleshooting') },
    ]
  },
  {
    title: tr('ui.docsIndex.secFaq'),
    items: [
      { href: '/docs/faq', label: tr('ui.docsIndex.itemCommonQuestions') },
      { href: '/docs/faq#billing', label: tr('ui.docsIndex.itemBilling') },
      { href: '/docs/faq#technical', label: tr('ui.docsIndex.itemTechnicalIssues') },
    ]
  },
  {
    title: tr('ui.docsIndex.secLegal'),
    items: [
      { href: '/docs/terms', label: tr('ui.docsIndex.itemTerms') },
      { href: '/docs/privacy', label: tr('ui.docsIndex.itemPrivacy') },
      { href: '/docs/data-protection', label: tr('ui.docsIndex.itemDataProtection') },
      { href: '/docs/refund', label: tr('ui.docsIndex.itemRefund') },
      { href: '/docs/cookies', label: tr('ui.docsIndex.itemCookies') },
      { href: '/docs/survey-act', label: tr('ui.docsIndex.itemSurveyAct') },
    ]
  },
  {
    title: tr('ui.docsIndex.secMobile'),
    items: [
      { href: '/field/collect', label: tr('ui.docsIndex.itemFieldDataCollector') },
      { href: '/offline', label: tr('ui.docsIndex.itemOfflineStatus') },
    ]
  },
  ]
}

export default function DocsPage() {
  const tr = useTr()
  const sections = buildSections(tr)
  return (
    <div className="min-h-screen py-16">
      <div className="max-w-7xl mx-auto px-6">
        <div className="text-center mb-16">
          <h1 className="text-4xl md:text-5xl font-bold text-[var(--text-primary)] mb-4">
{tr('ui.metarduDocumentation')}
          </h1>
          <p className="text-[var(--text-secondary)] text-lg">
            {tr('ui.docsIndex.subtitle')}
          </p>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
          {sections.map((section) => (
            <div key={section.title} className="bg-[var(--bg-secondary)] rounded-xl border border-[var(--border-color)] p-6">
              <h2 className="text-xl font-semibold text-[var(--text-primary)] mb-4">{section.title}</h2>
              <ul className="space-y-2">
                {section.items.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="text-[var(--text-secondary)] hover:text-[var(--accent)] text-sm transition-colors"
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-16 bg-gradient-to-r from-[#D17B47]/20 to-transparent border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] rounded-xl p-8 text-center">
          <h2 className="text-2xl font-bold text-[var(--text-primary)] mb-4">{tr('ui.docsIndex.needMoreHelp')}</h2>
          <p className="text-[var(--text-secondary)] mb-6">
            {tr('ui.docsIndex.needMoreHelpBody')}
          </p>
          <div className="flex gap-4 justify-center">
            <Link
              href="/community"
              className="px-6 py-3 bg-[var(--accent)] text-black font-semibold rounded-lg hover:bg-[var(--accent-dim)]"
            >
              {tr('ui.docsIndex.joinCommunity')}
            </Link>
            <a
              href="mailto:support@metardu.app"
              suppressHydrationWarning
              className="px-6 py-3 border border-[var(--accent)] text-[var(--accent)] font-semibold rounded-lg hover:bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]"
            >
              {tr('ui.docsIndex.contactSupport')}
            </a>
          </div>
        </div>
      </div>
    </div>
  )
}
