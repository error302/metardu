import en from '../../../messages/en.json'
import type { SimpleTranslations } from './types'

// English (the fallback language) is bundled statically — every route needs
// it. The other supported locales (Arabic, German, French) are code-split:
// their JSON only downloads when a user actually selects that language.
// Previously all locales were statically imported here, which pulled the
// whole set into the shared client chunk graph on every route.

const enMessages = en as unknown as SimpleTranslations

const lazyLoaders: Record<Exclude<Language, 'en'>, () => Promise<{ default: unknown }>> = {
  ar: () => import('../../../messages/ar.json'),
  de: () => import('../../../messages/de.json'),
  fr: () => import('../../../messages/fr.json'),
}

export type Language = 'en' | 'ar' | 'de' | 'fr'

// Registry of loaded translations. Populated with `en` at module init and
// extended as lazy locales arrive. `createTranslator` reads this snapshot,
// so an in-flight load falls back to English until it lands.
export const messagesByLanguage: Record<Language, SimpleTranslations> = {
  en: enMessages,
} as unknown as Record<Language, SimpleTranslations>

const inFlight = new Map<Language, Promise<void>>()

/**
 * Ensure a language's translations are loaded. Resolves immediately for
 * already-loaded languages. Safe to call repeatedly.
 */
export function ensureLanguage(lang: Language): Promise<void> {
  if (messagesByLanguage[lang]) return Promise.resolve()
  if (lang === 'en') return Promise.resolve() // statically bundled
  const loader = lazyLoaders[lang]
  if (!loader) return Promise.resolve()
  let p = inFlight.get(lang)
  if (!p) {
    p = loader()
      .then((m) => {
        messagesByLanguage[lang] = (m as { default: unknown }).default as SimpleTranslations
      })
      .catch(() => {
        // Load failure: leave the locale absent; translator falls back to en.
      })
      .finally(() => {
        inFlight.delete(lang)
      })
    inFlight.set(lang, p)
  }
  return p
}

// Re-exported for typing convenience
export type { SimpleTranslations }
