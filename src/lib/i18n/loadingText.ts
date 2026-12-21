import { createTranslator, isLanguage } from './shared'
import type { Language } from './messages'

let cachedLanguage: Language | null = null

export function detectLanguage(): Language {
  if (cachedLanguage) return cachedLanguage
  if (typeof window === 'undefined') {
    cachedLanguage = 'en'
    return cachedLanguage
  }
  try {
    const saved = window.localStorage.getItem('metardu_language')
    if (isLanguage(saved)) {
      cachedLanguage = saved
      return cachedLanguage
    }
  } catch {
    // localStorage unavailable; fall through to browser detection
  }
  try {
    const browser = navigator.language?.split('-')[0]?.toLowerCase()
    if (isLanguage(browser)) {
      cachedLanguage = browser as Language
      return cachedLanguage
    }
  } catch {
    // ignore
  }
  cachedLanguage = 'en'
  return cachedLanguage
}

/**
 * Translated "Loading..." status text (messages key `common.loading`).
 * Used by inline loading labels so they follow the active language instead
 * of being frozen in English.
 */
export function loadingText(): string {
  return createTranslator(detectLanguage())('common.loading')
}
