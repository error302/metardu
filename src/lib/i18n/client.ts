'use client'

import { useSyncExternalStore } from 'react'
import { getLanguageSnapshot, subscribeLanguage, tr } from './runtime'
import type { Language } from './messages'

function getServerSnapshot(): Language {
  return 'en'
}

/**
 * Reactive translator for client components. Subscribes to language changes
 * so the whole page updates at once when the user picks a new language.
 *
 * Usage inside a component:
 *   const tr = useTr()
 */
export function useTr() {
  useSyncExternalStore(subscribeLanguage, getLanguageSnapshot, getServerSnapshot)
  return tr
}
