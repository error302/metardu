import type { Metadata } from 'next'
import { tr } from '@/lib/i18n/runtime'

export const metadata: Metadata = {
  title: tr('ui.helpAndSupport') + ' — METARDU',
  description: 'Find answers about field collection, document generation, GNSS connection, NTRIP corrections, NLIMS export, and more.',
  alternates: { canonical: '/help' },
}

export default function HelpLayout({ children }: { children: React.ReactNode }) {
  return children
}
