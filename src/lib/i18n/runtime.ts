import { createTranslator } from './shared'
import { detectLanguage } from './loadingText'
import type { Language } from './messages'

// Language override set by LanguageProvider so tr() follows the active
// language even before the provider commits the language state.
let currentLanguage: Language | null = null

export function setCurrentLanguage(lang: Language) {
  currentLanguage = lang
}

/**
 * Translate a message key with the active language. Works in server and
 * client components without a React hook.
 */
export function tr(key: string, values?: Record<string, string | number>): string {
  const lang = currentLanguage ?? detectLanguage()
  return createTranslator(lang)(key, values)
}
