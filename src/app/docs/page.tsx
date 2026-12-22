'use client'

import Link from 'next/link'
import { useTr } from '@/lib/i18n/client'

function buildSections(tr: (key: string) => string) {
  return [
  {
    title: 'Getting Started',
    items: [
      { href: '/docs/quick-start', label: 'Quick Start Guide' },
      { href: '/project/new', label: 'Creating Your First Project' },
      { href: '/docs/quick-start#step-3', label: 'Adding Survey Points' },
      { href: '/tools/traverse', label: 'Running a Traverse' },
    ]
  },
  {
    title: 'Quick Tools Reference',
    items: [
      { href: '/tools/distance', label: 'Distance & Bearing' },
      { href: '/tools/traverse', label: 'Traverse Adjustment' },
      { href: '/tools/leveling', label: 'Leveling' },
      { href: '/tools/cogo', label: 'COGO Tools' },
      { href: '/tools/curves', label: 'Horizontal Curves' },
      { href: '/tools/setting-out', label: 'Setting Out' },
    ]
  },
  {
    title: 'Field Guide',
    items: [
      { href: '/guide/closed-traverse', label: 'Closed Traverse' },
      { href: '/guide/leveling', label: 'Leveling Run' },
      { href: '/guide/radiation', label: 'Radiation Survey' },
      { href: '/guide/setting-out', label: 'Setting Out' },
      { href: '/guide/boundary', label: 'Boundary Survey' },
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
    title: 'FAQ',
    items: [
      { href: '/docs/faq', label: 'Common Questions' },
      { href: '/docs/faq#billing', label: 'Billing' },
      { href: '/docs/faq#technical', label: 'Technical Issues' },
    ]
  },
  {
    title: 'Legal',
    items: [
      { href: '/docs/terms', label: 'Terms of Service' },
      { href: '/docs/privacy', label: 'Privacy Policy' },
      { href: '/docs/data-protection', label: 'Data Protection Policy' },
      { href: '/docs/refund', label: 'Refund Policy' },
      { href: '/docs/cookies', label: 'Cookie Policy' },
      { href: '/docs/survey-act', label: 'Survey Act Cap 299' },
    ]
  },
  {
    title: 'Mobile',
    items: [
      { href: '/field/collect', label: 'Field Data Collector (incl. leveling & traverse)' },
      { href: '/offline', label: 'Offline Status' },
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
            Everything you need to know about METARDU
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
          <h2 className="text-2xl font-bold text-[var(--text-primary)] mb-4">Need More Help?</h2>
          <p className="text-[var(--text-secondary)] mb-6">
            Can't find what you're looking for? Join our WhatsApp community or contact support.
          </p>
          <div className="flex gap-4 justify-center">
            <Link
              href="/community"
              className="px-6 py-3 bg-[var(--accent)] text-black font-semibold rounded-lg hover:bg-[var(--accent-dim)]"
            >
              Join Community
            </Link>
            <a
              href="mailto:support@metardu.app"
              suppressHydrationWarning
              className="px-6 py-3 border border-[var(--accent)] text-[var(--accent)] font-semibold rounded-lg hover:bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]"
            >
              Contact Support
            </a>
          </div>
        </div>
      </div>
    </div>
  )
}
