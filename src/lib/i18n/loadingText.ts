import { createTranslator, isLanguage } from './shared'
import type { Language } from './messages'

let cachedLanguage: Language | null = null
// Active UI language mirrored from LanguageProvider. Null until the provider
// mounts so server render and the first client render both use English and
// hydration stays consistent; the provider then switches it to the saved
// preference and notifies subscribers.
let activeLanguage: Language | null = null

/**
 * Resolve the language to use before LanguageProvider has mounted.
 * Reads the saved preference, then the browser language, then English.
 */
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
    // localStorage unavailable; fall through to cookie/browser detection
  }
  try {
    const match = document.cookie.match(/(?:^|;\s*)metardu_language=([^;]+)/)
    const fromCookie = match ? decodeURIComponent(match[1]) : null
    if (isLanguage(fromCookie)) {
      cachedLanguage = fromCookie
      return cachedLanguage
    }
  } catch {
    // cookie unavailable; fall through to browser detection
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

export function getActiveLanguage(): Language {
  return activeLanguage ?? 'en'
}

export function setActiveLanguage(lang: Language): Language {
  cachedLanguage = lang
  const previous = activeLanguage
  activeLanguage = lang
  return previous ?? 'en'
}

/**
 * Translated "Loading..." status text (messages key `common.loading`).
 * Used by inline loading labels so they follow the active language instead
 * of being frozen in English.
 */
export function loadingText(): string {
  return createTranslator(getActiveLanguage())('common.loading')
}
