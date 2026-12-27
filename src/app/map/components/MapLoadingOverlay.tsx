'use client'
/**
 * MapLoadingOverlay — Loading and error states for the map
 *
 * Shows a spinner while the map initializes, or an error message
 * with retry/reload options if initialization fails.
 * Memoized for performance.
 *
 * Now consumes state from MapReactContext via useMapContext().
 */

import React, { memo } from 'react'
import { useMapContext } from '@/app/map/MapReactContext'
import { LoadingState } from '@/components/shared/LoadingState'
import { useLanguage } from '@/lib/i18n/LanguageContext'

export const MapLoadingOverlay = memo(function MapLoadingOverlay() {
  const { mapReady, initError, retryInit } = useMapContext()
  const { t } = useLanguage()

  if (mapReady && !initError) return null

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="text-center max-w-md px-6">
        {initError ? (
          <>
            <div className="text-[var(--error)] text-lg mb-2">{t('common.mapLoadError')}</div>
            <p className="text-sm text-[var(--text-secondary)] mb-4">{initError}</p>
            <div className="flex gap-3 justify-center">
              <button
                onClick={retryInit}
                className="px-4 py-2 bg-[color-mix(in_srgb,var(--bg-card)_10%,transparent)] text-[var(--text-primary)] rounded-lg text-sm hover:bg-[color-mix(in_srgb,var(--bg-card)_20%,transparent)] transition-colors"
              >
                {t('common.tryAgain')}
              </button>
              <button
                onClick={() => window.location.reload()}
                className="px-4 py-2 bg-[var(--accent)] text-[var(--contrast-on-accent)] rounded-lg text-sm hover:bg-[color-mix(in_srgb,var(--accent)_80%,transparent)] transition-colors"
              >
                {t('common.reload')}
              </button>
            </div>
          </>
        ) : (
          <LoadingState />
        )}
      </div>
    </div>
  )
})
