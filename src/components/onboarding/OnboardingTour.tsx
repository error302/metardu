'use client'

/**
 * OnboardingTour — Interactive guided walkthrough for new users
 *
 * Features:
 * - Step-by-step walkthrough card
 * - Progress indicator (step X of Y)
 * - Skip / Next / Back navigation
 * - Persists completion in localStorage
 * - Auto-starts on first visit to dashboard
 *
 * Tour steps:
 * 1. Welcome to METARDU
 * 2. Dashboard — your projects
 * 3. Map — survey workflow
 * 4. Field Book — capture observations
 * 5. Tools — COGO, traverse, leveling
 * 6. Documents — generate deed plans
 * 7. Community — connect with surveyors
 * 8. Search (Cmd+K) — quick navigation
 * 9. Notifications — stay updated
 */

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import {
  X, ChevronLeft, ChevronRight, Check,
  LayoutDashboard, Map, FileText, Wrench, Users, Search, Bell,
} from 'lucide-react'

interface TourStep {
  title: string
  description: string
  icon: typeof LayoutDashboard
  href?: string
}

const TOUR_STEPS: TourStep[] = [
  {
    title: 'Welcome to METARDU',
    description: 'East Africa\'s professional surveying platform. This quick tour will show you the key features. You can skip this anytime and come back later.',
    icon: LayoutDashboard,
  },
  {
    title: 'Your Dashboard',
    description: 'This is your home base. Create new projects, view recent activity, and track your survey work. Each project contains its own map, field book, and documents.',
    icon: LayoutDashboard,
    href: '/dashboard',
  },
  {
    title: 'The Survey Map',
    description: 'Draw parcels, measure distances, and inspect survey geometry on the map. Use the tool bar at the bottom; panels open from the right so the working area stays visible. Drag to pan and pinch or use the controls to zoom.',
    icon: Map,
  },
  {
    title: 'Field Capture',
    description: 'Open Collect, choose the project, set up the station, pick a feature code, and capture. The field book remains available for traverse, leveling, and control observations, including offline work.',
    icon: FileText,
  },
  {
    title: 'Survey Tools',
    description: 'Calculation tools for COGO, traverse adjustment, leveling, coordinate transformation, curves, areas, volumes, and more.',
    icon: Wrench,
    href: '/tools',
  },
  {
    title: 'Document Generation',
    description: 'Open a project\u2019s Deliver stage to prepare draft deed plans, Form C-22, computation sheets, and a client-ready package. A licensed surveyor must review and sign before filing; METARDU does not submit to a registry. Paid plans with an uploaded logo can brand the cover sheet.',
    icon: FileText,
    href: '/reports',
  },
  {
    title: 'Surveyor Community',
    description: 'Connect with peers, submit plans for review, browse the equipment market, and track your CPD progress.',
    icon: Users,
    href: '/community',
  },
  {
    title: 'Quick Search',
    description: 'Press Cmd+K (Mac) or Ctrl+K (Windows) anywhere to open the command palette. Search across projects, parcels, tools, and pages instantly.',
    icon: Search,
  },
  {
    title: 'Notifications',
    description: 'Click the bell icon to see peer review requests, payment confirmations, and system updates. You\'re all set — welcome aboard!',
    icon: Bell,
  },
]

const STORAGE_KEY = 'metardu:onboarding-completed'

export function OnboardingTour() {
  const router = useRouter()
  const [active, setActive] = useState(false)
  const [step, setStep] = useState(0)

  // Check if tour should auto-start
  // UI-12 (2026-07-24): Also check the checklist's dismissed state so
  // the tour doesn't fire before the user has seen the checklist.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const desktop = window.matchMedia('(min-width: 768px)')
    if (!desktop.matches) return
    const completed = localStorage.getItem(STORAGE_KEY)
    const skipped = localStorage.getItem('metardu:onboarding-skipped')
    const checklistDismissed = localStorage.getItem('metardu_onboarding_dismissed')
    if (completed || skipped || !checklistDismissed) return

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const startTour = () => {
      // Only start the tour AFTER the checklist has been dismissed —
      // otherwise the user gets two onboarding overlays at once.
      timer = setTimeout(() => {
        if (desktop.matches) setActive(true)
      }, 1500)
    }

    // The POST side already records completion server-side. Honour that record
    // on a new device instead of showing the tour again.
    fetch('/api/user/onboarding', { credentials: 'include' })
      .then(response => response.ok ? response.json() as Promise<{ completed?: boolean; skipped?: boolean }> : null)
      .then(status => {
        if (cancelled) return
        if (status?.completed || status?.skipped) {
          try {
            localStorage.setItem(STORAGE_KEY, new Date().toISOString())
            if (status.skipped) localStorage.setItem('metardu:onboarding-skipped', 'true')
          } catch { /* local state is only a cache of the server record */ }
          return
        }
        startTour()
      })
      .catch(() => { if (!cancelled) startTour() })

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [])

  const handleSkip = useCallback(() => {
    localStorage.setItem(STORAGE_KEY, new Date().toISOString())
    localStorage.setItem('metardu:onboarding-skipped', 'true')
    // AUDIT FIX (M18, 2026-07-02): Persist to server so cross-device users
    // don't see the tour again. Fire-and-forget — localStorage is the
    // immediate source of truth; the server record prevents the tour from
    // reappearing on a new device.
    fetch('/api/user/onboarding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'skip' }),
      credentials: 'include',
    }).catch(() => { /* silent fail — localStorage is enough */ })
    setActive(false)
  }, [])

  const handleComplete = useCallback(() => {
    localStorage.setItem(STORAGE_KEY, new Date().toISOString())
    // AUDIT FIX (M18, 2026-07-02): Persist completion to server.
    fetch('/api/user/onboarding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'complete' }),
      credentials: 'include',
    }).catch(() => { /* silent fail — localStorage is enough */ })
    setActive(false)
    router.push('/dashboard')
  }, [router])

  const handleNext = useCallback(() => {
    const currentStep = TOUR_STEPS[step]
    if (step < TOUR_STEPS.length - 1) {
      // Navigate to the step's href if provided
      if (currentStep.href) {
        router.push(currentStep.href)
      }
      setStep(prev => prev + 1)
    } else {
      handleComplete()
    }
  }, [step, router, handleComplete])

  const handleBack = useCallback(() => {
    if (step > 0) {
      const prevStep = TOUR_STEPS[step - 1]
      if (prevStep.href) {
        router.push(prevStep.href)
      }
      setStep(prev => prev - 1)
    }
  }, [step, router])

  // Close the tour with Escape regardless of focus location
  // (handled at document level — the dialog element itself is not
  // focusable, so a local onKeyDown would only fire from child buttons)
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleSkip()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [active, handleSkip])

  if (!active) return null

  const currentStep = TOUR_STEPS[step]
  const Icon = currentStep.icon
  const isLast = step === TOUR_STEPS.length - 1
  const isFirst = step === 0

  return (
    <>
      {/* AUDIT FIX (M16, 2026-07-02): Added ARIA attributes for accessibility.
          - role="dialog" + aria-modal on the tour card (screen readers announce it as a dialog)
          - aria-labelledby pointing to the step title
          - aria-label on the close button
          - The backdrop no longer dismisses on click (prevents accidental dismissal)
            — users must click Skip or press Escape. */}

      {/* Backdrop overlay — no onClick (prevents accidental dismissal) */}
      <div
        className="fixed inset-0 z-[9990] bg-black/70 backdrop-blur-sm"
        aria-hidden="true"
      />

      {/* Tour card */}
      <div
        className="fixed left-1/2 -translate-x-1/2 z-[9991] w-[440px] max-w-[calc(100vw-2rem)] bottom-[max(2rem,calc(env(safe-area-inset-bottom,0px)+5.5rem))] md:bottom-8"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
      >
        <div className="bg-[color-mix(in_srgb,var(--bg-card)_95%,transparent)] backdrop-blur-2xl border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] rounded-2xl shadow-2xl overflow-y-auto overscroll-contain max-h-[calc(100dvh-2rem)] animate-in fade-in slide-in-from-bottom-4 duration-300">
          {/* Progress bar */}
          <div className="h-1 bg-white/[0.06]">
            <div
              className="h-full bg-[var(--accent)] transition-all duration-300"
              style={{ width: `${((step + 1) / TOUR_STEPS.length) * 100}%` }}
            />
          </div>

          {/* Header */}
          <div className="flex items-center justify-between px-5 pt-4 pb-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-[var(--text-muted)] uppercase tracking-wider font-semibold">
                Step {step + 1} of {TOUR_STEPS.length}
              </span>
            </div>
            <button
              onClick={handleSkip}
              className="grid h-11 w-11 place-items-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--border-color)] transition-colors"
              title="Skip tour"
              aria-label="Skip onboarding tour"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Content */}
          <div className="px-5 pb-5 space-y-3">
            <div className="flex items-start gap-3">
              <div className="shrink-0 w-12 h-12 rounded-xl bg-[var(--accent-subtle)] border border-[color-mix(in_srgb,var(--accent)_20%,transparent)] flex items-center justify-center">
                <Icon className="w-6 h-6 text-[var(--accent)]" />
              </div>
              <div className="flex-1 pt-1">
                <h3 id="tour-title" className="text-base font-bold text-[var(--text-primary)]">{currentStep.title}</h3>
                <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">{currentStep.description}</p>
              </div>
            </div>

            {/* Step dots */}
            <div className="flex items-center justify-center gap-1.5 pt-2">
              {TOUR_STEPS.map((_, i) => (
                <div
                  key={i}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    i === step ? 'w-6 bg-[var(--accent)]' : i < step ? 'w-1.5 bg-[color-mix(in_srgb,var(--accent)_50%,transparent)]' : 'w-1.5 bg-[var(--border-color)]'
                  }`}
                />
              ))}
            </div>

            {/* Actions */}
            <div className="flex items-center justify-between pt-2">
              <button
                onClick={handleSkip}
                className="inline-flex min-h-11 items-center px-2 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors"
              >
                Skip tour
              </button>
              <div className="flex items-center gap-2">
                {!isFirst && (
                  <button
                    onClick={handleBack}
                    className="flex min-h-11 items-center gap-1 px-3 rounded-lg bg-[var(--bg-tertiary)] border border-[var(--border-color)] text-xs text-[var(--text-secondary)] hover:bg-[var(--border-color)] transition-colors"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Back
                  </button>
                )}
                <button
                  onClick={handleNext}
                  className="flex min-h-11 items-center gap-1 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-dim)] text-[var(--bg-primary)] text-xs font-semibold transition-colors"
                >
                  {isLast ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Get Started
                    </>
                  ) : (
                    <>
                      Next
                      <ChevronRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

/**
 * Hook to check if onboarding has been completed
 */
export function useOnboardingStatus() {
  const [completed, setCompleted] = useState(false)

  useEffect(() => {
    setCompleted(!!localStorage.getItem(STORAGE_KEY))
  }, [])

  return completed
}

/**
 * Reset onboarding (for testing or re-triggering)
 */
export function resetOnboarding() {
  localStorage.removeItem(STORAGE_KEY)
  localStorage.removeItem('metardu:onboarding-skipped')
}
