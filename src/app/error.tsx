'use client';

import { useEffect } from 'react'
import Link from 'next/link'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import { logger } from '@/lib/logger'

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const { t } = useLanguage()
  useEffect(() => {
    // Report to error tracking service
    try {
      // Dynamic import to avoid bundling Sentry in client if not configured
      import('@/lib/monitoring/sentry').then(({ captureError }) => {
        captureError(error)
      }).catch(() => {
        // Sentry not available — fall back to console
        logger.error('[error-boundary]', { error: error.message, digest: error.digest })
      })
    } catch {
      logger.error('[error-boundary]', { error: error.message })
    }
  }, [error])

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4">
      <div className="text-center max-w-md">
        <div className="w-14 h-14 rounded-xl bg-red-900/30 border border-red-700/40 flex items-center justify-center mx-auto mb-5">
          <svg className="w-7 h-7 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
          </svg>
        </div>
        <h2 className="text-xl font-semibold text-[var(--text-primary)] mb-2">{t('common.error')}</h2>
        <p className="text-sm text-[var(--text-muted)] mb-6">
          {t('error.pageLoadFailed')}
        </p>
        <div className="flex gap-3 justify-center">
          <button
            onClick={reset}
            className="btn btn-primary"
          >
            {t('common.tryAgain')}
          </button>
          <Link href="/dashboard" className="btn btn-secondary">
            {t('nav.dashboard')}
          </Link>
        </div>
        {error.digest && (
          <p className="text-xs text-[var(--text-muted)] mt-4 font-mono">Error ref: {error.digest}</p>
        )}
      </div>
    </div>
  )
}
