import Link from 'next/link'
import MetarduLogo from '@/components/MetarduLogo'
import { getServerTranslator } from '@/lib/i18n/server'

export default async function NotFound() {
  const t = await getServerTranslator()
  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4">
      <div className="text-center max-w-md">
        <div className="mb-6 flex justify-center">
          <MetarduLogo size={48} showWordmark={true} color="var(--text-primary)" />
        </div>

        <div className="mb-6 inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-[var(--accent-subtle)] border border-[color-mix(in_srgb,var(--accent)_20%,transparent)]">
          <svg className="w-10 h-10 text-[var(--accent)]" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9 5.25h.008v.008H12v-.008z"/>
          </svg>
        </div>

        <h1 className="font-mono text-6xl font-bold text-[var(--accent)] mb-2">
          404
        </h1>
        <h2 className="text-xl font-semibold text-[var(--text-primary)] mb-3">{t('ui.pageNotFound')}</h2>
        <p className="text-[var(--text-secondary)] mb-8 leading-relaxed">
          This page doesn&apos;t exist or has been moved. Check the URL or navigate back to a known page.
        </p>

        <div className="flex flex-col sm:flex-row flex-wrap gap-3 justify-center">
          <Link href="/" className="btn btn-primary">
            Go home
          </Link>
          <Link href="/tools/all" className="btn btn-secondary">
            Browse Tools
          </Link>
          <Link href="/dashboard" className="btn btn-secondary">
            My Dashboard
          </Link>
        </div>
      </div>
    </div>
  )
}
