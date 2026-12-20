'use client'

/**
 * Motion primitives implementing the 19-principle registry in
 * lib/motion/principles.ts. All animation is interruptible, capped at the
 * Doherty budget (≤400 ms), and disabled under prefers-reduced-motion.
 */

import { loadingText } from '@/lib/i18n/loadingText'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/Skeleton'
import {
  interpolateRollingValue,
  staggerDelayMs,
  withinDohertyBudget,
  MOTION_MEDIUM_MS,
  MOTION_SLOW_MS,
} from '@/lib/motion/principles'

export function usePrefersReducedMotion(): boolean {
  // Lazy init so reduced-motion users never see even one animated frame.
  const [reduced, setReduced] = useState<boolean>(() =>
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReduced(query.matches)
    const listener = (event: MediaQueryListEvent) => setReduced(event.matches)
    query.addEventListener('change', listener)
    return () => query.removeEventListener('change', listener)
  }, [])
  return reduced
}

/**
 * Rolling number (principle 1): counts from the currently displayed value
 * to the target, so a mid-flight change retargets smoothly instead of
 * restarting or jumping (interruptible motion, principle 17). Duration is
 * clamped to the Doherty budget (principle 11).
 */
export function RollingNumber({
  value,
  prefix = '',
  suffix = '',
  decimals = 0,
  durationMs = MOTION_SLOW_MS,
  className,
}: {
  value: number
  prefix?: string
  suffix?: string
  decimals?: number
  durationMs?: number
  className?: string
}) {
  const reducedMotion = usePrefersReducedMotion()
  // Mount counts up from 0; subsequent value changes continue from the
  // currently displayed number (interruptible retargeting).
  const [displayed, setDisplayed] = useState(0)
  const displayedRef = useRef(0)
  const frameRef = useRef<number | null>(null)

  useEffect(() => {
    const duration = withinDohertyBudget(durationMs)
    if (reducedMotion || duration <= 0 || !Number.isFinite(value)) {
      displayedRef.current = value
      setDisplayed(value)
      return
    }

    const from = displayedRef.current
    if (from === value) return
    const start = performance.now()

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const current = interpolateRollingValue(from, value, t)
      displayedRef.current = current
      setDisplayed(current)
      if (t < 1) {
        frameRef.current = requestAnimationFrame(tick)
      } else {
        displayedRef.current = value
        setDisplayed(value)
        frameRef.current = null
      }
    }

    frameRef.current = requestAnimationFrame(tick)
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
      frameRef.current = null
    }
  }, [value, durationMs, reducedMotion])

  const formatted = new Intl.NumberFormat(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number.isFinite(displayed) ? displayed : value)

  return (
    <span className={cn('tabular-nums', className)}>
      {/* Keyed flash wrapper: a value change briefly highlights (change blindness, principle 16). */}
      <span key={value} className="motion-change-flash rounded-sm">
        {prefix}{formatted}{suffix}
      </span>
    </span>
  )
}

/** StaggerGroup/StaggerItem (principle 2): cascade entrances capped at 400 ms total. */
export function StaggerGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('motion-stagger', className)}>{children}</div>
}

export function StaggerItem({
  index,
  children,
  className,
}: {
  index: number
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn('motion-stagger-item', className)}
      style={{ '--motion-delay': `${staggerDelayMs(index)}ms` } as CSSProperties}
    >
      {children}
    </div>
  )
}

/**
 * Pressable (anticipation 12 + squash-and-stretch 8 + rubber banding 9):
 * hover telegraphs the press, tap squashes, release springs back with a
 * slight overshoot. Fully interruptible by pointer leave/up.
 */
export function Pressable({
  className,
  children,
  disabled,
  type = 'button',
  ...props
}: Omit<
  React.ComponentProps<'button'>,
  'children' | 'onDrag' | 'onDragStart' | 'onDragEnd' | 'onAnimationStart' | 'onAnimationComplete'
> & { children: ReactNode }) {
  const reducedMotion = usePrefersReducedMotion()
  return (
    <motion.button
      type={type}
      className={className}
      disabled={disabled}
      whileHover={reducedMotion || disabled ? undefined : { scale: 1.03 }}
      whileTap={reducedMotion || disabled ? undefined : { scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 420, damping: 17, mass: 0.6 }}
      {...props}
    >
      {children}
    </motion.button>
  )
}

/**
 * OriginScale (origin awareness, principle 5): enters scaling from the
 * trigger corner named by `origin` instead of the element centre.
 */
export function OriginScale({
  origin = 'top right',
  className,
  children,
}: {
  origin?: string
  className?: string
  children: ReactNode
}) {
  const reducedMotion = usePrefersReducedMotion()
  return (
    <motion.div
      className={className}
      style={{ transformOrigin: origin }}
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95 }}
      animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
      transition={{ duration: MOTION_MEDIUM_MS / 1000, ease: 'easeOut' }}
    >
      {children}
    </motion.div>
  )
}

/**
 * MorphBadge (morph, principle 6 + von Restorff, 15): shape animates
 * between docked and pill states; the active state is visually isolated.
 */
export function MorphBadge({
  active,
  className,
  children,
}: {
  active: boolean
  className?: string
  children: ReactNode
}) {
  const reducedMotion = usePrefersReducedMotion()
  return (
    <motion.span
      className={cn(
        'inline-flex items-center justify-center px-2.5 py-1 text-xs font-medium',
        active ? 'bg-[var(--accent)] text-black' : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)]',
        className,
      )}
      animate={{ borderRadius: active ? 999 : 8 }}
      transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 26 }}
    >
      {children}
    </motion.span>
  )
}

/**
 * SkeletonRows (skeleton screen 13 + labor illusion 10): layout-mirroring
 * placeholders with a screen-reader status line. Shimmer is disabled by the
 * global reduced-motion CSS.
 */
export function SkeletonRows({
  rows = 3,
  label = loadingText(),
  className,
}: {
  rows?: number
  label?: string
  className?: string
}) {
  return (
    <div role="status" className={cn('space-y-2', className)} aria-label={label}>
      <StaggerGroup>
        {Array.from({ length: rows }, (_, i) => (
          <StaggerItem key={i} index={i}>
            <Skeleton className="h-4 w-full" />
          </StaggerItem>
        ))}
      </StaggerGroup>
      <span className="sr-only">{label}</span>
    </div>
  )
}

/** Shared element transition (principle 4) helpers. */
export function sharedElementStyle(name: string): CSSProperties {
  const safeName = name.replace(/[^a-zA-Z0-9_-]/g, '-')
  return { viewTransitionName: safeName } as unknown as CSSProperties
}

export function navigateWithViewTransition(navigate: () => void): void {
  if (typeof document === 'undefined') {
    navigate()
    return
  }
  const doc = document as Document & { startViewTransition?: (callback: () => void) => unknown }
  const reduced = typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced || typeof doc.startViewTransition !== 'function') {
    navigate()
    return
  }
  doc.startViewTransition(() => navigate())
}
