'use client';

import MetarduLogo from '@/components/MetarduLogo'
import { useLanguage } from '@/lib/i18n/LanguageContext'

/** A single, brand-led loading view shared by app and route boundaries. */
export function LoadingState({
  message,
  subMessage,
  progress,
}: {
  message?: string
  subMessage?: string
  progress?: number | null
}) {
  const { t } = useLanguage()
  // Default to the translated common loading key so the screen is consistent
  // and changes language together with the rest of the page instead of
  // staying frozen in English.
  const resolvedMessage = message ?? t('common.loading')

  const value = typeof progress === 'number' && Number.isFinite(progress)
    ? Math.min(100, Math.max(0, progress))
    : null
  const statusText = [resolvedMessage, subMessage].filter(Boolean).join('. ')

  // RTL: right-align the brand lockup so the loading identity mirrors the
  // rest of the Arabic interface instead of sitting left-of-centre.
  const brandDir = typeof document !== 'undefined' && document.documentElement.dir === 'rtl'
    ? 'flex-row-reverse' : 'flex-row'

  return (
    <div className="metardu-loading-screen" aria-busy="true">
      <div className={`metardu-loading-brand ${brandDir}`} role="status" aria-live="polite" aria-label={statusText}>
        <MetarduLogo size={64} showWordmark={false} color="var(--text-primary)" />
      </div>
      <span className="sr-only">{statusText}</span>
      {value !== null && (
        <span
          className="sr-only"
          role="progressbar"
          aria-label={resolvedMessage}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={value}
        >
          {Math.round(value)}%
        </span>
      )}
    </div>
  )
}

/**
 * Route-level loading: fills the viewport below the app bar so the brand
 * screen never renders as a small floating box. Route boundaries should
 * use this instead of a bare <LoadingState />.
 */
export function FullPageLoading({ message }: { message?: string }) {
  return (
    <div className="h-[calc(100dvh-4rem)] min-h-[24rem] w-full">
      <LoadingState message={message} />
    </div>
  )
}
