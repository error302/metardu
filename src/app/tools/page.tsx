'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import Link from 'next/link'
import { PageHeader } from '@/components/shared/PageHeader'
import { useSubscription } from '@/lib/subscription/subscriptionContext'
import { trackToolUsed } from '@/lib/analytics/events'
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb'
import { Clock, FileCog, Lock, Search, Star, X } from 'lucide-react'
import { GlideCard } from '@/components/ui/interactions/GlideCard'
import { LiquidHeart } from '@/components/ui/interactions/LiquidHeart'
import { SquashToggle } from '@/components/ui/interactions/SquashToggle'
import {
  getCatalogTools,
  getToolByHref,
  TOOL_SECTION_ORDER,
  type ToolDefinition,
  type ToolGateInfo,
} from '@/lib/tools/registry'

const TOOL_DEFS = getCatalogTools()
const SECTION_ORDER = TOOL_SECTION_ORDER

const STORAGE_KEY = 'metardu-recent-tools'
const MAX_RECENT = 6

/** Pill styling shared by every catalog filter chip. */
function filterChipClass(isActive: boolean): string {
  // shrink-0 keeps every label fully inside its pill: the toggle's 44 px
  // min-width otherwise lets the flex row shrink a chip below its text.
  return `shrink-0 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
    isActive
      ? 'bg-[var(--accent)] text-black'
      : 'bg-[var(--bg-card)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-white hover:border-[color-mix(in_srgb,var(--accent)_30%,transparent)]'
  }`
}

function getRecentTools(): string[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as string[]
  } catch {
    return []
  }
}

function addRecentTool(href: string) {
  try {
    const recent = getRecentTools().filter(h => h !== href)
    recent.unshift(href)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(recent.slice(0, MAX_RECENT)))
  } catch { /* ignore */ }
}

/* ══════════════════════════════════════════════════════════════════════
 *  FAVORITE TOOLS (localStorage)
 * ══════════════════════════════════════════════════════════════════════ */
const FAV_STORAGE_KEY = 'metardu-fav-tools'

function getFavTools(): string[] {
  try {
    return JSON.parse(localStorage.getItem(FAV_STORAGE_KEY) || '[]') as string[]
  } catch {
    return []
  }
}

function toggleFavTool(href: string): boolean {
  try {
    const favs = getFavTools()
    const isFav = favs.includes(href)
    const updated = isFav ? favs.filter(h => h !== href) : [href, ...favs]
    localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(updated))
    return !isFav
  } catch {
    return false
  }
}

/* ══════════════════════════════════════════════════════════════════════
 *  TOOL DEFINITIONS (structured data for search/filter)
 * ══════════════════════════════════════════════════════════════════════ */
const NEW_BADGE_EXPIRY_DAYS = 30
function isActiveNewBadge(tool: ToolDefinition): boolean {
  if (!tool.newSince) return false
  const startDate = new Date(tool.newSince)
  const now = new Date()
  const diffDays = (now.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)
  return diffDays >= 0 && diffDays <= NEW_BADGE_EXPIRY_DAYS
}

function getEffectiveBadge(tool: ToolDefinition): string | undefined {
  if (!tool.badge) return undefined
  if (tool.badge === 'NEW' && !isActiveNewBadge(tool)) return undefined
  return tool.badge
}

/* ══════════════════════════════════════════════════════════════════════
 *  MAIN COMPONENT
 * ══════════════════════════════════════════════════════════════════════ */
export default function ToolsPage() {
  const { hasFeature } = useSubscription()
  const [searchQuery, setSearchQuery] = useState('')
  const [recentTools, setRecentTools] = useState<string[]>([])
  const [favTools, setFavTools] = useState<string[]>([])
  const [mounted, setMounted] = useState(false)
  const [activeSection, setActiveSection] = useState<string>('all')

  // Hydration-safe: only read localStorage after mount
  useEffect(() => {
    setRecentTools(getRecentTools())
    setFavTools(getFavTools())
    setMounted(true)
  }, [])

  const handleToggleFav = useCallback((href: string) => {
    toggleFavTool(href)
    setFavTools(getFavTools())
  }, [])

  // Filter tools by section and search query
  const filteredTools = useMemo(() => {
    let tools = TOOL_DEFS
    if (activeSection !== 'all') {
      tools = tools.filter(t => t.section === activeSection)
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim()
      tools = tools.filter(t =>
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.keywords.toLowerCase().includes(q) ||
        t.section.toLowerCase().includes(q) ||
        t.aliases?.join(' ').toLowerCase().includes(q)
      )
    }
    return tools
  }, [searchQuery, activeSection])

  // Group filtered tools by section
  const groupedTools = useMemo(() => {
    const groups: Record<string, ToolDefinition[]> = {}
    for (const tool of filteredTools) {
      if (!groups[tool.section]) groups[tool.section] = []
      groups[tool.section].push(tool)
    }
    // Return in defined section order
    return SECTION_ORDER
      .filter(s => groups[s]?.length)
      .map(s => ({ section: s, tools: groups[s] }))
  }, [filteredTools])

  // Recent tools (only show tools that exist in TOOL_DEFS)
  const recentToolDefs = useMemo(() => {
    if (!mounted) return []
    return recentTools
      .map(href => TOOL_DEFS.find(t => t.href === href))
      .filter((t): t is ToolDefinition => !!t)
  }, [recentTools, mounted])

  // Favorite tools
  const favToolDefs = useMemo(() => {
    if (!mounted) return []
    return favTools
      .map(href => TOOL_DEFS.find(t => t.href === href))
      .filter((t): t is ToolDefinition => !!t)
  }, [favTools, mounted])


  return (
    <div className="max-w-7xl mx-auto px-4 py-8 md:py-24 lg:pb-32">
      <Breadcrumb className="mb-4">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/dashboard">Dashboard</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Quick Tools</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <PageHeader
        title="Quick Tools"
        subtitle="No project required — enter values and get instant results"
      />

      {/* ── CATEGORY FILTER TABS ── */}
      <div className="flex gap-2 mb-4 overflow-x-auto pb-2 scrollbar-none">
        <SquashToggle
          pressed={activeSection === 'all'}
          onPressedChange={() => setActiveSection('all')}
          className={filterChipClass(activeSection === 'all')}
        >
          All Tools
        </SquashToggle>
        {SECTION_ORDER.map(s => (
          <SquashToggle
            key={s}
            pressed={activeSection === s}
            onPressedChange={() => setActiveSection(s)}
            className={filterChipClass(activeSection === s)}
          >
            {s}
          </SquashToggle>
        ))}
      </div>

      {/* ── SEARCH BAR ────────────────────────────────────────────── */}
      <div className="relative mb-6">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          aria-label="Search tools" placeholder="Search tools by name, category, or keyword..."
          className="w-full h-10 pl-10 pr-10 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] text-sm placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] transition-colors"
        />
        {searchQuery && (
          <button
            onClick={() => setSearchQuery('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="space-y-8">

        {/* ── RECENTLY USED ─────────────────────────────────────────── */}
        {mounted && recentToolDefs.length > 0 && !searchQuery && (
          <section>
            <h2 className="text-sm font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3 flex items-center gap-2">
              <Clock className="h-3.5 w-3.5" />
              Recently Used
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {recentToolDefs.map(tool => (
                <ToolLink
                  key={tool.href}
                  href={tool.href}
                  title={tool.title}
                  description={tool.description}
                  badge={getEffectiveBadge(tool)}
                  gate={tool.gate}
                  hasFeature={hasFeature}
                  isFav={favTools.includes(tool.href)}
                  onToggleFav={handleToggleFav}
                  onNavigate={addRecentTool}
                />
              ))}
            </div>
          </section>
        )}

        {/* ── FAVORITES ─────────────────────────────────────────────── */}
        {mounted && favToolDefs.length > 0 && !searchQuery && (
          <section>
            <h2 className="text-sm font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3 flex items-center gap-2">
              <Star className="h-3.5 w-3.5" />
              Favorites
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {favToolDefs.map(tool => (
                <ToolLink
                  key={tool.href}
                  href={tool.href}
                  title={tool.title}
                  description={tool.description}
                  badge={getEffectiveBadge(tool)}
                  gate={tool.gate}
                  hasFeature={hasFeature}
                  isFav={true}
                  onToggleFav={handleToggleFav}
                  onNavigate={addRecentTool}
                />
              ))}
            </div>
          </section>
        )}

        {/* ── SEARCH RESULTS / ALL TOOLS BY SECTION ─────────────────── */}
        {searchQuery && filteredTools.length === 0 && (
          <div className="text-center py-12">
            <p className="text-[var(--text-muted)] text-sm">No tools found matching &quot;{searchQuery}&quot;</p>
            <button onClick={() => setSearchQuery('')} className="mt-2 text-[var(--accent)] text-sm hover:underline">
              Clear search
            </button>
          </div>
        )}

        {groupedTools.map(({ section, tools }) => (
          <section key={section}>
            <h2 className="text-sm font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">
              {section}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {tools.map(tool => (
                <ToolLink
                  key={tool.href}
                  href={tool.href}
                  title={tool.title}
                  description={tool.description}
                  badge={getEffectiveBadge(tool)}
                  gate={tool.gate}
                  hasFeature={hasFeature}
                  isFav={favTools.includes(tool.href)}
                  onToggleFav={handleToggleFav}
                  onNavigate={addRecentTool}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

/* ══════════════════════════════════════════════════════════════════════
 *  TOOL LINK COMPONENT (with feature gating + favorites)
 * ══════════════════════════════════════════════════════════════════════ */
function ToolLink({
  href,
  title,
  description,
  badge,
  gate,
  hasFeature,
  isFav,
  onToggleFav,
  onNavigate,
}: {
  href: string
  title: string
  description?: string
  badge?: string
  gate?: ToolGateInfo
  hasFeature: (feature: string) => boolean
  isFav: boolean
  onToggleFav: (href: string) => void
  onNavigate: (href: string) => void
}) {
  const Icon = getToolByHref(href)?.icon ?? FileCog

  const isLocked = gate ? !hasFeature(gate.feature) : false

  const handleClick = () => {
    if (!isLocked) {
      onNavigate(href)
      trackToolUsed(href)
    }
  }

  return (
    <div className="relative group">
      <GlideCard
        href={isLocked ? '/pricing' : href}
        linkComponent={Link}
        onClick={handleClick}
        className={`card-interactive p-4 transition-colors block relative rounded-xl border bg-[var(--bg-card)] ${
          isLocked
            ? 'border-[var(--border-color)] cursor-pointer hover:border-amber-500/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400'
            : 'border-[var(--border-color)] hover:border-[var(--accent)]'
        }`}
      >
        {/* Top-right badges */}
        <div className="absolute top-2 right-2 flex items-center gap-1">
          {badge && !isLocked && (
            <span className="text-[9px] font-bold font-mono px-1.5 py-0.5 rounded bg-[var(--accent)] text-black leading-none">
              {badge}
            </span>
          )}
          {isLocked && gate && (
            <span className="flex items-center gap-1 text-[9px] font-bold font-mono px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 leading-none">
              <Lock className="h-2.5 w-2.5" />
              {gate.minPlan.toUpperCase()}
            </span>
          )}
        </div>

        <div className="mb-3 ml-7 flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-tertiary)] text-[var(--accent)]">
          <Icon className="h-5 w-5" />
        </div>
        <p className={`font-semibold text-sm pr-8 ${isLocked ? 'text-[var(--text-muted)]' : ''}`}>{title}</p>
        {description && <p className="text-xs text-[var(--text-muted)] mt-1">{description}</p>}

        {/* Upgrade prompt for locked tools */}
        {isLocked && gate && (
          <p className="text-[10px] text-amber-300 mt-2 flex items-center gap-1">
            <Lock className="h-3 w-3" />
            Requires {gate.minPlan.charAt(0).toUpperCase() + gate.minPlan.slice(1)} plan — {gate.label}. View plans
          </p>
        )}
      </GlideCard>

      {/* Favorite heart: a sibling of the card link, never a nested control */}
      <div
        className={`absolute top-2 left-2 z-10 transition-opacity focus-within:opacity-100 ${
          isFav
            ? 'opacity-100 text-amber-400'
            : 'opacity-0 group-hover:opacity-60 group-focus-within:opacity-60 text-[var(--text-muted)] hover:!opacity-100 hover:text-amber-400'
        }`}
      >
        <LiquidHeart
          pressed={isFav}
          onPressedChange={() => onToggleFav(href)}
          label={title}
        />
      </div>
    </div>
  )
}
