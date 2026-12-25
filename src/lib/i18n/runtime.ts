import { createTranslator } from './shared'
import { getActiveLanguage, setActiveLanguage } from './loadingText'
import type { Language } from './messages'

const listeners = new Set<() => void>()

/** Subscribe to language changes (used by the client `useTr` hook). */
export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Current active language for reactive subscriptions. */
export function getLanguageSnapshot(): Language {
  return getActiveLanguage()
}

/**
 * Set the active language and notify every mounted component that renders
 * translated text through `useTr()`. Called by LanguageProvider after the
 * locale chunk has loaded.
 */
export function setCurrentLanguage(lang: Language) {
  const previous = setActiveLanguage(lang)
  if (previous === lang) return
  for (const listener of listeners) listener()
}

/**
 * Translate a message key with the active language. Works in server and
 * client code without a React hook. Client components that must re-render
 * immediately when the user switches language should call `useTr()` from
 * `@/lib/i18n/client` instead.
 */
export function tr(key: string, values?: Record<string, string | number>): string {
  return createTranslator(getActiveLanguage())(key, values)
}
