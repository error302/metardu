'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  Search, BookOpen, Map, FileText, Calculator, CreditCard,
  ChevronDown, ChevronRight, MessageSquare, Mail,
  Compass, ShieldCheck,
} from 'lucide-react'
import { useTr } from '@/lib/i18n/client'

interface FAQItem {
  category: string
  question: string
  answer: string
}

const FAQ_COUNT = 15

// Questions/answers live in `ui.help.qN`/`aN`; categories in `ui.help.cat<Id>`.
const FAQ_CATEGORIES = [
  { id: 'All', icon: BookOpen },
  { id: 'GettingStarted', icon: BookOpen },
  { id: 'Map', icon: Map },
  { id: 'Fieldbook', icon: FileText },
  { id: 'Documents', icon: FileText },
  { id: 'Tools', icon: Calculator },
  { id: 'Subscription', icon: CreditCard },
  { id: 'Compliance', icon: ShieldCheck },
] as const

// Canonical category id per FAQ entry, in display order.
const FAQ_CATEGORY_IDS = [
  'GettingStarted', 'GettingStarted',
  'Map', 'Map', 'Map',
  'Fieldbook', 'Fieldbook', 'Fieldbook',
  'Documents', 'Documents', 'Documents',
  'Tools',
  'Subscription', 'Subscription',
  'Compliance',
] as const

function buildFaqs(tr: (key: string, values?: Record<string, string | number>) => string): FAQItem[] {
  return Array.from({ length: FAQ_COUNT }, (_, i) => ({
    category: FAQ_CATEGORY_IDS[i],
    question: tr(`ui.help.q${i + 1}`),
    answer: tr(`ui.help.a${i + 1}`),
  }))
}

export default function HelpPage() {
  const tr = useTr()
  const [query, setQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState('All')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  // Rebuilt on every render: `tr` is a stable function identity, so memoizing
  // on it would freeze the initial SSR/English questions after a language switch.
  const faqs = buildFaqs(tr)

  let filteredFaqs = faqs
  if (activeCategory !== 'All') {
    filteredFaqs = filteredFaqs.filter(f => f.category === activeCategory)
  }
  if (query.trim()) {
    const q = query.toLowerCase()
    filteredFaqs = filteredFaqs.filter(f =>
      f.question.toLowerCase().includes(q) ||
      f.answer.toLowerCase().includes(q)
    )
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      {/* Header */}
      <div className="text-center mb-8">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] mb-4">
          <BookOpen className="w-7 h-7 text-[var(--accent)]" />
        </div>
        <h1 className="text-3xl font-bold text-[var(--text-primary)]">{tr('ui.helpAndSupport')}</h1>
        <p className="text-sm text-[var(--text-muted)] mt-2">
          {tr('ui.help.subtitle')}
        </p>
      </div>

      {/* Search */}
      <div className="relative mb-6">
        <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" />
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          aria-label={tr('ui.help.searchPlaceholder')}
          placeholder={tr('ui.help.searchPlaceholder')}
          className="w-full h-12 ps-10 pe-4 bg-[var(--bg-tertiary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)] placeholder-gray-600 focus:border-[color-mix(in_srgb,var(--accent)_30%,transparent)] focus:outline-none"
        />
      </div>

      {/* Category filter */}
      <div className="flex flex-wrap gap-2 mb-6">
        {FAQ_CATEGORIES.map(({ id, icon: Icon }) => {
          return (
            <button
              key={id}
              aria-pressed={activeCategory === id}
              onClick={() => setActiveCategory(id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                activeCategory === id
                  ? 'bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] text-[var(--accent)]'
                  : 'bg-[color-mix(in_srgb,var(--bg-tertiary)_50%,transparent)] border border-[var(--border-color)] text-gray-400 hover:text-gray-300'
              }`}
            >
              {Icon && <Icon className="w-3.5 h-3.5" />}
              {tr(`ui.help.cat${id}`)}
            </button>
          )
        })}
      </div>

      {/* FAQ list */}
      <div className="space-y-2">
        {filteredFaqs.length === 0 ? (
          <div className="text-center py-12">
            <Search className="w-8 h-8 text-gray-600 mx-auto mb-2" />
            <p className="text-sm text-gray-500">{tr('ui.help.noResults')}</p>
            <p className="text-xs text-gray-600 mt-1">{tr('ui.help.noResultsHint')}</p>
          </div>
        ) : (
          filteredFaqs.map(faq => {
            const id = `faq-${faqs.indexOf(faq)}`
            const isExpanded = expandedId === id
            const Icon = FAQ_CATEGORIES.find(c => c.id === faq.category)?.icon || BookOpen
            return (
              <div
                key={id}
                className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] overflow-hidden"
              >
                <button
                  aria-expanded={isExpanded}
                  aria-controls={`${id}-answer`}
                  onClick={() => setExpandedId(isExpanded ? null : id)}
                  className="w-full flex items-center gap-3 px-4 py-3 hover:bg-[color-mix(in_srgb,var(--bg-tertiary)_50%,transparent)] transition-colors text-start"
                >
                  <Icon className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  <span className="flex-1 text-sm font-medium text-[var(--text-primary)]">{faq.question}</span>
                  {isExpanded ? <ChevronDown className="w-4 h-4 text-gray-500" /> : <ChevronRight className="w-4 h-4 text-gray-500" />}
                </button>
                {isExpanded && (
                  <div id={`${id}-answer`} className="px-4 pb-4 pt-1">
                    <div className="flex gap-3">
                      <div className="w-4 shrink-0" />
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{faq.answer}</p>
                    </div>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Quick links */}
      <div className="mt-12 grid grid-cols-2 md:grid-cols-4 gap-3">
        <QuickLink href="/docs" icon={BookOpen} label={tr('ui.help.quickDocumentation')} />
        <QuickLink href="/docs/quick-start" icon={Compass} label={tr('ui.help.quickQuickStart')} />
        <QuickLink href="/api-docs" icon={FileText} label={tr('ui.help.quickApiReference')} />
        <QuickLink href="/community" icon={MessageSquare} label={tr('ui.help.quickCommunity')} />
      </div>

      {/* Contact support */}
      <div className="mt-8 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] p-5">
        <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-3">{tr('ui.help.stillNeedHelp')}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Link href="/support" className="flex items-center gap-2 p-3 rounded-lg bg-[color-mix(in_srgb,var(--bg-tertiary)_50%,transparent)] border border-[var(--border-color)] hover:border-[color-mix(in_srgb,var(--accent)_30%,transparent)] transition-colors">
            <Mail className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <div>
              <p className="text-xs font-medium text-[var(--text-primary)]">{tr('ui.help.emailSupport')}</p>
              <p className="text-xs text-[var(--text-secondary)]">{tr('ui.help.emailSupportDetail')}</p>
            </div>
          </Link>
          <a href="/community" className="flex items-center gap-2 p-3 rounded-lg bg-[color-mix(in_srgb,var(--bg-tertiary)_50%,transparent)] border border-[var(--border-color)] hover:border-[color-mix(in_srgb,var(--accent)_30%,transparent)] transition-colors">
            <MessageSquare className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <div>
              <p className="text-xs font-medium text-[var(--text-primary)]">{tr('ui.help.communityForum')}</p>
              <p className="text-[10px] text-gray-500">{tr('ui.help.communityForumDetail')}</p>
            </div>
          </a>
        </div>
      </div>
    </div>
  )
}

function QuickLink({ href, icon: Icon, label }: { href: string; icon: typeof BookOpen; label: string }) {
  return (
    <Link
      href={href}
      className="flex items-center gap-2 p-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] hover:border-[color-mix(in_srgb,var(--accent)_30%,transparent)] hover:bg-[color-mix(in_srgb,var(--bg-tertiary)_30%,transparent)] transition-colors"
    >
      <Icon className="w-4 h-4 text-[var(--accent)]" />
      <span className="text-xs font-medium text-[var(--text-primary)]">{label}</span>
    </Link>
  )
}
