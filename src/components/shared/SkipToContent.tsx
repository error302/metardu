'use client'

import { useTr } from '@/lib/i18n/client'

/**
 * Skip-to-content link for keyboard accessibility.
 *
 * Visually hidden by default, becomes visible on Tab focus.
 * Links to #main-content which is the ID used by AppShell's main element.
 * Styled with the accent color for consistency.
 */
export default function SkipToContent() {
  // Rendered outside LanguageProvider in AppShell, so it must not depend on
  // that context. useTr() follows the active language via the runtime store.
  const t = useTr()
  return (
    <a
      href="#main-content"
      onClick={(event) => {
        const target = document.getElementById('main-content')
        if (!target) return
        // Keep capability fragments and other in-page URL state intact.
        event.preventDefault()
        if (!target.hasAttribute('tabindex')) target.tabIndex = -1
        target.focus()
        target.scrollIntoView({ block: 'start' })
      }}
      className="
        sr-only focus:not-sr-only
        focus:fixed focus:top-4 focus:start-4 focus:z-[9999]
        focus:px-4 focus:py-2 focus:rounded-lg
        focus:text-sm focus:font-semibold
        focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:ring-offset-2 focus:ring-offset-[var(--bg-primary)]
      "
      style={{
        background: 'var(--accent)',
        color: 'var(--contrast-on-accent)',
      }}
    >
      {t('common.skipToContent')}
    </a>
  )
}
