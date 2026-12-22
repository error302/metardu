import { cookies } from 'next/headers'
import { createTranslator, defaultLanguage, isLanguage } from './shared'
import { ensureLanguage, type Language } from './messages'

export async function getRequestLanguage(): Promise<Language> {
  try {
    const cookieStore = await cookies()
    const cookieLang = cookieStore.get('metardu_language')?.value
    if (isLanguage(cookieLang)) return cookieLang
  } catch {
    // Outside a request scope (unit tests, static rendering) use the default.
  }
  return defaultLanguage
}

export async function getServerTranslator(language?: Language): Promise<(key: string, values?: Record<string, string | number>) => string> {
  const lang = language ?? await getRequestLanguage()
  await ensureLanguage(lang)
  return createTranslator(lang)
}
