'use client'

/**
 * Skeleton handoff (skeleton screen 13 + labor illusion 10): keeps the content
 * mounted underneath the skeleton so its layout height is reserved from the
 * first paint, measures that height and retains the largest value seen, and
 * crossfades the skeleton out when `loading` clears. The outer region reports
 * `aria-busy`, the loading label is announced once (the skeleton layer is
 * hidden from assistive tech), and prefers-reduced-motion swaps instantly with
 * no fade and no lingering skeleton.
 */

import { loadingText } from '@/lib/i18n/loadingText'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { MOTION_MEDIUM_MS } from '@/lib/motion/principles'
import { SkeletonRows, usePrefersReducedMotion } from '../motion-primitives'

export interface SkeletonHandoffProps {
  /** Whether the skeleton is still showing. */
  loading: boolean
  /** Final content; mounted throughout so its height is reserved. */
  children: ReactNode
  /** Skeleton row count when no custom `skeleton` is supplied. */
  rows?: number
  /** Announced while loading and passed to the default skeleton. */
  label?: string
  /** Known height to reserve before the first measurement. */
  reservedHeight?: number
  /** Custom skeleton; defaults to SkeletonRows. */
  skeleton?: ReactNode
  className?: string
}

export function SkeletonHandoff({
  loading,
  children,
  rows = 3,
  label = loadingText(),
  reservedHeight,
  skeleton,
  className,
}: SkeletonHandoffProps) {
  const reducedMotion = usePrefersReducedMotion()
  const contentRef = useRef<HTMLDivElement>(null)
  const [measuredHeight, setMeasuredHeight] = useState<number | undefined>(reservedHeight)
  const [showSkeleton, setShowSkeleton] = useState(loading)

  useEffect(() => {
    if (loading) {
      setShowSkeleton(true)
      return
    }
    if (reducedMotion) {
      setShowSkeleton(false)
      return
    }
    const timer = setTimeout(() => setShowSkeleton(false), MOTION_MEDIUM_MS)
    return () => clearTimeout(timer)
  }, [loading, reducedMotion])

  // Retain the largest content height ever measured so a later load or a
  // shorter result never collapses the reserved space mid-transition.
  useEffect(() => {
    const node = contentRef.current
    if (!node) return
    const height = node.getBoundingClientRect().height
    if (!Number.isFinite(height) || height <= 0) return
    setMeasuredHeight((previous) =>
      previous !== undefined && previous >= height ? previous : height,
    )
  }, [children, loading])

  const reserved = measuredHeight ?? reservedHeight

  return (
    <div
      aria-busy={loading}
      className={cn('relative', className)}
      style={reserved !== undefined ? { minHeight: reserved } : undefined}
    >
      {showSkeleton && (
        <div
          data-handoff-skeleton="true"
          aria-hidden="true"
          className={cn(
            'absolute inset-0',
            !reducedMotion &&
              'transition-opacity duration-[var(--motion-medium)] ease-[var(--ease-standard)]',
            loading ? 'opacity-100' : 'opacity-0',
          )}
        >
          {skeleton ?? <SkeletonRows rows={rows} label={label} />}
        </div>
      )}
      <div
        ref={contentRef}
        data-handoff-content="true"
        aria-hidden={loading || undefined}
        className={cn(
          !reducedMotion &&
            'transition-opacity duration-[var(--motion-medium)] ease-[var(--ease-standard)]',
          loading ? 'invisible opacity-0' : 'visible opacity-100',
        )}
      >
        {children}
      </div>
      {loading && (
        <span data-handoff-label="true" className="sr-only">
          {label}
        </span>
      )}
    </div>
  )
}
