'use client';
import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { createTranslator, defaultLanguage } from './shared'
import { ensureLanguage } from './messages'
import { detectLanguage } from './loadingText'
import { setCurrentLanguage } from './runtime'
import type { Language } from './messages'

interface LanguageContextType {
  language: Language
  t: (key: string, values?: Record<string, string | number>) => string
  setLanguage: (lang: Language) => void
  isRTL: boolean
  hydrated: boolean
}

const LanguageContext = createContext<LanguageContextType>({
  language: defaultLanguage,
  t: (key) => key,
  setLanguage: () => {},
  isRTL: false,
  hydrated: false
})

function applyDocumentLanguage(lang: Language) {
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
  document.documentElement.lang = lang
}

function setLanguageCookie(lang: Language) {
  const maxAgeSeconds = 60 * 60 * 24 * 365
  document.cookie = `metardu_language=${encodeURIComponent(lang)}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax`
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const router = useRouter()
  const [language, setLanguageState] = useState<Language>(defaultLanguage)
  const [isRTL, setIsRTL] = useState(false)
  const [hydrated, setHydrated] = useState(false)
  const languageRequest = useRef(0)

  useEffect(() => {
    const initial = detectLanguage()
    const request = ++languageRequest.current

    applyDocumentLanguage(initial)
    setLanguageCookie(initial)
    // Non-English locales are code-split: fetch the translations first, then
    // commit. Until then the translator falls back to English, so the UI
    // renders correct English text instead of raw keys.
    ensureLanguage(initial).finally(() => {
      if (request !== languageRequest.current) return
      setCurrentLanguage(initial)
      setLanguageState(initial)
      setIsRTL(initial === 'ar')
      setHydrated(true)
    })
  }, [])

  const setLanguage = useCallback((lang: Language) => {
    const request = ++languageRequest.current
    try {
      localStorage.setItem('metardu_language', lang)
    } catch {
      // Storage restrictions must not block switching the language.
    }
    setLanguageCookie(lang)
    // Load the locale chunk before committing so the picker never shows keys.
    ensureLanguage(lang).finally(() => {
      if (request !== languageRequest.current) return
      applyDocumentLanguage(lang)
      // Notify every subscribed component so the whole page updates together.
      setCurrentLanguage(lang)
      setLanguageState(lang)
      setIsRTL(lang === 'ar')
      setHydrated(true)
      // Re-render server components with the new language cookie.
      try { router.refresh() } catch { /* router may be unavailable in tests */ }
    })
  }, [router])

  const t = createTranslator(language)

  return (
    <LanguageContext.Provider value={{ language, t, setLanguage, isRTL, hydrated }}>
      {children}
    </LanguageContext.Provider>
  )
}

export const useLanguage = () => useContext(LanguageContext)

export const languages = [
  { code: 'en' as Language, flag: 'UK', name: 'English' },
  { code: 'fr' as Language, flag: 'FR', name: 'Français' },
  { code: 'ar' as Language, flag: 'SA', name: 'العربية' },
  { code: 'de' as Language, flag: 'DE', name: 'Deutsch' },
]
