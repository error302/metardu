/**
 * UX & animation principles registry (from the 19-principle motion canon).
 *
 * Every principle METARDU ships maps to a concrete token, utility class,
 * primitive (components/ui/motion-primitives.tsx) or documented rule here.
 * Budgets are enforced by tests: interactive motion stays within the
 * Doherty threshold (≤400 ms perceived response), stagger totals stay
 * inside the same budget, and every animation is interruptible and
 * disabled under prefers-reduced-motion (global CSS kill-switch).
 */

export interface MotionPrinciple {
  id: number
  slug: string
  name: string
  /** How METARDU applies it — concrete, not aspirational. */
  application: string
}

/** Doherty threshold: feedback perceived as instant under 400 ms. */
export const MOTION_DOHTERY_BUDGET_MS = 400
/** Fast micro-interactions (press, toggle). */
export const MOTION_FAST_MS = 120
/** Standard component transitions. */
export const MOTION_MEDIUM_MS = 220
/** Slowest decorative entrance; still inside the Doherty budget. */
export const MOTION_SLOW_MS = 380
/** Per-item stagger step; total stagger is capped by MOTION_DOHTERY_BUDGET_MS via index clamping in primitives. */
export const MOTION_STAGGER_STEP_MS = 45

export const MOTION_PRINCIPLES: readonly MotionPrinciple[] = [
  { id: 1, slug: 'rolling-numbers', name: 'Rolling numbers', application: 'RollingNumber animates KPI/percentage values from the currently displayed number (interruptible mid-flight), capped at the Doherty budget.' },
  { id: 2, slug: 'staggering', name: 'Staggering', application: 'StaggerGroup/StaggerItem reveal lists in 45 ms steps; total cascade stays under 400 ms so motion never delays comprehension.' },
  { id: 3, slug: 'exaggeration', name: 'Exaggeration', application: 'Spring easing with slight overshoot (cubic-bezier(0.34, 1.56, 0.64, 1)) on entrances and success pops — noticeable but professional.' },
  { id: 4, slug: 'shared-element-transition', name: 'Shared element transition', application: 'navigateWithViewTransition + viewTransitionName styles morph a card into its detail view where the browser supports View Transitions; instant navigation elsewhere.' },
  { id: 5, slug: 'origin-awareness', name: 'Origin awareness', application: 'Popovers/menus scale from their trigger corner (OriginScale, --motion-origin), never from screen centre.' },
  { id: 6, slug: 'morph', name: 'Morph', application: 'MorphBadge animates shape/radius between states instead of swapping abruptly; toggles and active pills morph in place.' },
  { id: 7, slug: 'scroll-snap', name: 'Scroll snap', application: '.scroll-snap-row settles horizontal rails (e.g. mobile workflow stepper) predictably at item boundaries.' },
  { id: 8, slug: 'squash-and-stretch', name: 'Squash and stretch', application: 'Press squash (scale 0.96) and success pop keyframes give controls physical weight without obscuring state.' },
  { id: 9, slug: 'rubber-banding', name: 'Rubber banding', application: 'Spring press release overshoots slightly (Pressable whileTap + spring transition) like a physical button returning to rest.' },
  { id: 10, slug: 'labor-illusion', name: 'Labor illusion', application: 'Skeleton screens mirror the real layout and staged progress is shown honestly (determinate % or labelled pending) — never fake busywork timers.' },
  { id: 11, slug: 'doherty-threshold', name: 'Doherty threshold', application: 'All interactive motion ≤400 ms (tokens MOTION_*_MS); rolling numbers and staggers are capped to the same budget.' },
  { id: 12, slug: 'anticipation', name: 'Anticipation', application: 'Hover anticipation (quick 1.03 scale) precedes press squash so the coming tap is telegraphed.' },
  { id: 13, slug: 'skeleton-screen', name: 'Skeleton screen', application: 'SkeletonRows mirror incoming layout during loads (workspace evidence, cards) with an sr-only status line.' },
  { id: 14, slug: 'fitts-law', name: 'Fitts\u2019s law', application: 'Primary controls meet 44 px touch targets on small screens (button max-sm:min-h-11); high-value actions sit closest to the thumb zone.' },
  { id: 15, slug: 'von-restorff-effect', name: 'Von Restorff effect', application: 'The single active/primary element is visually isolated (accent fill, distinct badge) so it is the one thing remembered.' },
  { id: 16, slug: 'change-blindness', name: 'Change blindness', application: 'Changed values flash briefly (.motion-change-flash) and rolling numbers draw the eye to updates instead of letting them slip past.' },
  { id: 17, slug: 'interruptible-motion', name: 'Interruptible motion', application: 'Every animation can be reversed mid-flight: rolling numbers restart from the displayed value, presses release instantly, CSS transitions retarget from current state.' },
  { id: 18, slug: 'peak-end-rule', name: 'Peak-end rule', application: 'Completion moments (saved, merged, split, exported) get a brief celebratory pop (.motion-pop) — the end of a flow is designed, not abrupt.' },
  { id: 19, slug: 'fling', name: 'Fling', application: 'Horizontal rails use native momentum scrolling with snap (.scroll-snap-row); throws settle predictably instead of stopping dead.' },
] as const

/** Ease-out expo: fast start, gentle settle (numbers, entrances). */
export function easeOutExpo(t: number): number {
  const clamped = Math.min(1, Math.max(0, t))
  return clamped >= 1 ? 1 : 1 - Math.pow(2, -10 * clamped)
}

/** Interpolated rolling value at progress t∈[0,1], eased. Pure/testable. */
export function interpolateRollingValue(from: number, to: number, t: number): number {
  return from + (to - from) * easeOutExpo(t)
}

/** Clamp any requested duration into the Doherty budget. */
export function withinDohertyBudget(requestedMs: number): number {
  if (!Number.isFinite(requestedMs) || requestedMs <= 0) return MOTION_MEDIUM_MS
  return Math.min(requestedMs, MOTION_DOHTERY_BUDGET_MS)
}

/** Stagger delay for item i, capped so the whole cascade stays ≤400 ms. */
export function staggerDelayMs(index: number, stepMs: number = MOTION_STAGGER_STEP_MS): number {
  const safeIndex = Math.max(0, Math.floor(index))
  return Math.min(safeIndex * stepMs, MOTION_DOHTERY_BUDGET_MS)
}
