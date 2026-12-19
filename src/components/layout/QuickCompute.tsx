'use client';

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { BoltIcon, XIcon, ChevronRightIcon } from '@/components/map/PremiumIcons'
import { MagneticButton } from '@/components/ui/interactions/MagneticButton'
import { getQuickComputeGroups } from '@/lib/tools/registry'

// Single source of truth: the canonical tool registry. The old handwritten
// panel list duplicated hrefs (COGO, pipe-network) and linked a retired
// redirect stub (/tools/gnss-baseline) — both fixed by deriving from the
// registry's quickCompute groups.
const TOOLS = getQuickComputeGroups().map(group => ({
  category: group.section,
  items: group.items.map(tool => ({ label: tool.title, href: tool.href })),
}))

export function QuickCompute() {
  const [open, setOpen] = useState(false)
  // MagneticButton is not a forwardRef component, so the launcher ref anchors
  // the immediate wrapper and the native button is resolved from it. Focus
  // return behaves exactly as when the ref sat on the button itself.
  const fabRef = useRef<HTMLSpanElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  // Escape closes; focus moves into the panel and returns to the trigger.
  useEffect(() => {
    if (!open) return
    const trigger = fabRef.current?.querySelector<HTMLButtonElement>('button') ?? null
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      trigger?.focus()
    }
  }, [open])

  return (
    <>
      {/* ── FAB Button ────────────────────────────────────────── */}
      <span ref={fabRef} className="contents">
        <MagneticButton
          onClick={() => setOpen(true)}
          aria-label="Quick Compute tools"
          aria-expanded={open}
          aria-haspopup="dialog"
          className="fixed right-4 z-[51] flex items-center gap-2.5
                     bg-gradient-to-r from-[#FFB84D] to-[#D17B47] text-white
                     px-5 py-3 rounded-2xl font-semibold text-sm
                     shadow-[0_0_20px_rgba(209, 123, 71,0.3)]
                     hover:shadow-[0_0_30px_rgba(209, 123, 71,0.45)]
                     transition-all duration-300 hover:scale-[1.02]
                     active:scale-[1.02]
                     bottom-[calc(env(safe-area-inset-bottom,0px)+5.75rem)] md:bottom-6"
        >
          <BoltIcon className="w-4 h-4" active />
          <span className="hidden sm:inline">Quick Compute</span>
        </MagneticButton>
      </span>

      {/* ── Slide-in Panel ────────────────────────────────────── */}
      <div
        className={`fixed inset-0 z-[60] flex transition-all duration-300 ease-out ${
          open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none invisible'
        }`}
      >
        {/* Backdrop */}
        <div
          className="flex-1 bg-black/60 backdrop-blur-sm transition-opacity duration-300"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />

        {/* Panel */}
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick Compute"
          aria-hidden={!open}
          className={`w-full sm:w-80 bg-[color-mix(in_srgb,var(--bg-secondary)_98%,transparent)] backdrop-blur-xl border-l border-[var(--border-color)]/[0.06]
                      overflow-y-auto overscroll-contain custom-scrollbar-quick
                      transition-transform duration-300 ease-out
                      ${open ? 'translate-x-0' : 'translate-x-full'}`}
        >
          {/* Panel header */}
          <div className="sticky top-0 z-10 p-4 pt-[calc(env(safe-area-inset-top,0px)+1rem)] bg-[color-mix(in_srgb,var(--bg-secondary)_95%,transparent)] backdrop-blur-xl border-b border-[var(--border-color)]/[0.06]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] flex items-center justify-center">
                  <BoltIcon className="w-4 h-4" active />
                </div>
                <h2 className="font-semibold text-white text-base tracking-wide">Quick Compute</h2>
              </div>
              <button
                ref={closeRef}
                onClick={() => setOpen(false)}
                aria-label="Close Quick Compute panel"
                className="grid h-11 w-11 place-items-center rounded-lg text-gray-500 hover:text-white hover:bg-white/[0.06] transition-colors"
              >
                <XIcon className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-gray-500 leading-snug">
              Fast access to all computation tools. Visit <a href="/tools" className="text-[var(--accent)] hover:underline">Tools page</a> for full details &amp; favorites.
            </p>
          </div>

          {/* Tools list */}
          <div className="p-4 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] space-y-6">
            {TOOLS.map(group => (
              <div key={group.category}>
                <p className="text-[10px] font-semibold text-gray-500 uppercase tracking-[0.15em] mb-2 px-1">
                  {group.category}
                </p>
                <div className="space-y-0.5">
                  {group.items.map(item => (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setOpen(false)}
                      className="flex items-center justify-between group px-3 py-2 rounded-lg text-sm text-gray-400 hover:text-white hover:bg-white/[0.04] transition-all duration-200"
                    >
                      <span className="font-medium">{item.label}</span>
                      <ChevronRightIcon className="w-3.5 h-3.5 text-gray-600 group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition-all duration-200" />
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <style jsx global>{`
        .custom-scrollbar-quick::-webkit-scrollbar {
          width: 3px;
        }
        .custom-scrollbar-quick::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar-quick::-webkit-scrollbar-thumb {
          background: rgba(255,255,255,0.08);
          border-radius: 3px;
        }
      `}</style>
    </>
  )
}
