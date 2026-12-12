'use client';

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { BoltIcon, XIcon, ChevronRightIcon } from '@/components/map/PremiumIcons'

const TOOLS = [
  {
    category: 'Documents & Certificates',
    items: [
      { label: 'Statutory Fee Quotation', href: '/tools/fee-quotation' },
      { label: 'Legal Description Writer', href: '/tools/legal-description' },
      { label: 'Beacon Certificate', href: '/tools/beacon-certificate' },
      { label: 'Billable Documents', href: '/tools/billable-documents' },
      { label: 'GNSS Observation Log', href: '/tools/gnss-observation-log' },
      { label: 'Statutory Workbook', href: '/tools/statutory-workbook' },
      { label: 'Survey Report', href: '/tools/survey-report-builder' },
      { label: 'Mobilisation Report', href: '/tools/mobilisation-report' },
      { label: 'Detail Tolerances', href: '/tools/detail-tolerances' },
    ]
  },
  {
    category: 'Field Layout',
    items: [
      { label: 'Setting Out', href: '/tools/setting-out' },
      { label: 'Stakeout Cut Sheet', href: '/tools/stakeout-report' },
      { label: 'Missing Line', href: '/tools/missing-line' },
      { label: 'Control Marks Register', href: '/tools/control-marks-register' },
      { label: 'Pile / Column Grid', href: '/tools/pile-grid' },
    ]
  },
  {
    category: 'Leveling',
    items: [
      { label: 'Leveling', href: '/tools/leveling' },
      { label: 'Level Book', href: '/tools/level-book' },
      { label: 'Two Peg Test', href: '/tools/two-peg-test' },
      { label: 'Height of Object', href: '/tools/height-of-object' },
    ]
  },
  {
    category: 'Calculations',
    items: [
      { label: '3-Way Coordinate Converter', href: '/tools/cassini-utm' },
      { label: 'Distance & Bearing', href: '/tools/distance' },
      { label: 'Bearing', href: '/tools/bearing' },
      { label: 'Area', href: '/tools/area' },
      { label: 'Gradient', href: '/tools/grade' },
    ]
  },
  {
    category: 'Traverse & Adjustment',
    items: [
      { label: 'Traverse', href: '/tools/traverse' },
      { label: 'Traverse Field Book', href: '/tools/traverse-field-book' },
      { label: 'Coordinates', href: '/tools/coordinates' },
      { label: 'COGO Calculator', href: '/tools/cogo' },
      { label: 'Field COGO & Recovery', href: '/tools/cogo' },
      { label: 'Pin Cushion Recovery Analysis', href: '/tools/pin-cushion' },
      { label: 'GNSS', href: '/tools/gnss' },
      { label: 'Multi-CORS Networks', href: '/tools/cors-networks' },
    ]
  },
  {
    category: 'Road Design',
    items: [
      { label: 'Road Design', href: '/tools/road-design' },
      { label: 'Chainage', href: '/tools/chainage' },
      { label: 'Earthworks', href: '/tools/earthworks' },
      { label: 'Horizontal Curves', href: '/tools/curves' },
      { label: 'Tacheometry', href: '/tools/tacheometry' },
      { label: 'Superelevation', href: '/tools/superelevation' },
      { label: 'Sight Distance', href: '/tools/sight-distance' },
      { label: 'Pipe Gradient', href: '/tools/pipe-gradient' },
      { label: 'Pipe Network / Storm Drainage', href: '/tools/pipe-network' },
    ]
  },
  {
    category: 'Earthworks & Volumes',
    items: [
      { label: 'Cross Sections', href: '/tools/cross-sections' },
    ]
  },
  {
    category: 'Specialized Surveys',
    items: [
      { label: 'Drone / UAV', href: '/tools/drone' },
      { label: 'Drone Flight Planner', href: '/tools/drone-flight-plan' },
      { label: 'Site Geofence Alerts', href: '/tools/geofence' },
      { label: 'Topo Drawing Composer', href: '/tools/topo-drawing' },
      { label: 'Slope & Area Analysis', href: '/tools/slope-analysis' },
      { label: 'GNSS Baseline', href: '/tools/gnss-baseline' },
      { label: 'Survey Plan Viewer', href: '/tools/survey-plan-demo' },
    ]
  },
  {
    category: 'Engineering',
    items: [
      { label: 'Machine Control Export', href: '/tools/machine-control' },
      { label: 'Progress Monitor', href: '/tools/progress-monitor' },
      { label: 'Pipe Network / Drainage', href: '/tools/pipe-network' },
    ]
  },
  {
    category: 'Data Export',
    items: [
      { label: 'Civil Engineering Export', href: '/tools/civil-export' },
      { label: 'GIS Export', href: '/tools/gis-export' },
      { label: 'GCP Export', href: '/tools/gcp-export' },
    ]
  },
  {
    category: 'Reference',
    items: [
      { label: 'Beacon Reference', href: '/tools/beacon-reference' },
      { label: 'Kenya Survey Standards', href: '/tools/survey-regulations' },
      { label: 'US Survey Standards', href: '/tools/us-survey-reference' },
    ]
  },
  {
    category: 'Utilities',
    items: [
      { label: 'Online Services', href: '/online' },
    ]
  },
]

export function QuickCompute() {
  const [open, setOpen] = useState(false)
  const fabRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  // Escape closes; focus moves into the panel and returns to the trigger.
  useEffect(() => {
    if (!open) return
    const trigger = fabRef.current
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
      <button
        ref={fabRef}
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
      </button>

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
