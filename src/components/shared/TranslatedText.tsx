'use client'

import { useTr } from '@/lib/i18n/client'

/**
 * Renders one translated string inside a class component or a module-level
 * fallback where hooks cannot be called directly. Subscribes to language
 * changes so the text updates with the rest of the page.
 */
export function TranslatedText({
  messageKey,
  values,
}: {
  messageKey: string
  values?: Record<string, string | number>
}) {
  const tr = useTr()
  return <>{tr(messageKey, values)}</>
}
